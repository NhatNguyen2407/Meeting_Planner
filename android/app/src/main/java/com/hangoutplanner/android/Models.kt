package com.hangoutplanner.android

import java.net.URI
import java.text.Normalizer
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneId

data class Profile(val id: String, val username: String)

data class PlannerGroup(
    val id: String,
    val name: String,
    val creatorProfileId: String?,
    val archivedAt: String?,
)

data class Member(
    val id: String,
    val name: String,
    val color: String,
    val profileId: String?,
    val username: String?,
)

data class TimeRange(val start: Int, val end: Int)

enum class Status { Free, Busy, Unsure, Unknown }

data class RangeStatus(val range: TimeRange, val status: Status)

data class Availability(
    val memberId: String,
    val date: LocalDate,
    val range: TimeRange,
    val status: Status,
)

enum class Response { Going, Maybe, Cant }

data class Rsvp(val eventId: String, val memberId: String, val response: Response)

data class EventInput(
    val title: String,
    val date: LocalDate,
    val start: Int,
    val end: Int?,
    val location: String,
    val mapLink: String?,
    val notes: String,
)

data class HangoutEvent(val id: String, val input: EventInput)

data class EventAgenda(
    val shared: HangoutEvent?,
    val upcoming: Map<LocalDate, List<HangoutEvent>>,
    val past: Map<LocalDate, List<HangoutEvent>>,
)

private val eventOrder = compareBy<HangoutEvent>({ it.input.date }, { it.input.start }, { it.id })

fun eventAgenda(events: List<HangoutEvent>, linkedId: String?, now: LocalDateTime): EventAgenda {
    val today = now.toLocalDate()
    val minute = now.hour * 60 + now.minute
    val (upcoming, past) = events.filterNot { it.id == linkedId }.sortedWith(eventOrder).partition { (_, input) ->
        input.date > today || (input.date == today && (input.end ?: input.start) >= minute)
    }
    return EventAgenda(
        events.firstOrNull { it.id == linkedId },
        upcoming.groupBy { it.input.date },
        past.groupBy { it.input.date }.toSortedMap(reverseOrder()),
    )
}

// For events without an end, suggest one hour. Never silently move a stop to tomorrow.
fun nextStopStart(day: List<HangoutEvent>): Int? =
    day.maxOfOrNull { it.input.plannedEnd }?.takeIf { it < 1440 }

fun safeMapLink(value: String?): String? {
    if (value.isNullOrBlank()) return null
    val uri = runCatching { URI(value.trim()) }.getOrNull() ?: return null
    if (!uri.scheme.equals("http", true) && !uri.scheme.equals("https", true)) return null
    if (uri.host.isNullOrBlank() || uri.rawUserInfo != null || uri.port > 65535) return null
    return uri.toASCIIString()
}

data class GroupPlace(val name: String, val mapLink: String?)

fun groupPlaces(events: List<HangoutEvent>, editingId: String?, now: LocalDateTime): List<GroupPlace> {
    // Prefer the most recently visited locations, then the nearest planned ones.
    val pastStart = now.hour * 60 + now.minute
    val (visited, planned) = events.sortedWith(eventOrder).partition { (_, input) ->
        input.date < now.toLocalDate() || (input.date == now.toLocalDate() && input.start <= pastStart)
    }
    val spaces = Regex("\\s+")
    return (visited.asReversed().asSequence() + planned.asSequence())
        .filter { it.id != editingId && it.input.location.isNotBlank() }
        .map { GroupPlace(it.input.location.trim(), safeMapLink(it.input.mapLink)) }
        .distinctBy { Normalizer.normalize(it.name, Normalizer.Form.NFC).lowercase().replace(spaces, " ") }
        .take(5)
        .toList()
}

fun EventInput.timeLabel() = formatTime(start) + (end?.let { "–${formatTime(it)}" } ?: "")

fun eventInviteText(groupId: String, event: HangoutEvent, lang: Lang): String = with(event.input) {
    listOf(title, "${formatDate(date, lang)} · ${timeLabel()}", location, inviteLink(groupId, event.id))
        .filter { it.isNotBlank() }.joinToString("\n")
}

data class GroupData(
    val group: PlannerGroup,
    val members: List<Member>,
    val availability: List<Availability>,
    val events: List<HangoutEvent>,
    val rsvps: List<Rsvp>,
)

// PostgreSQL returns numeric offsets. Android 8's Instant.parse expects a trailing Z.
internal fun boardTime(value: String): Instant = OffsetDateTime.parse(value).toInstant()

data class BoardMember(val id: String, val freeUntil: Instant?, val recap: Boolean)

// The API only sends the current member's selections and the allowed aggregate.
data class GroupItem(
    val id: String,
    val kind: String,
    val title: String,
    val ownerId: String,
    val doneAt: Instant? = null,
    val options: List<String> = emptyList(),
    val voters: Int = 0,
    val mine: List<Int>? = null,
    val counts: List<Int> = emptyList(),
    val cost: Int = 1,
    val mapLink: String? = null,
    val photo: Boolean = false,
    val eventId: String? = null,
    val eventIds: List<String> = emptyList(),
    val currency: String? = null,
    val amount: Long = 0,
    val people: List<String> = emptyList(),
) {
    val winners: List<String> get() {
        val best = counts.maxOrNull()?.takeIf { it > 0 } ?: return emptyList()
        return options.filterIndexed { index, _ -> counts.getOrNull(index) == best }
    }
}

data class GroupBoard(
    val level: String,
    val theme: String,
    val feed: Boolean,
    val privateSchedule: Boolean,
    val members: List<BoardMember>,
    val items: List<GroupItem>,
) {
    val full get() = level == "pilot" || level == "plus"
    val travel get() = full || level == "trip"
    val wishlist get() = items.filter { it.kind == "place" && it.doneAt == null }
}

enum class Frequency { Weekly, Fortnightly, Monthly }

internal fun recurrence(date: LocalDate, frequency: Frequency, count: Int): List<LocalDate> {
    if (count !in 2..12) return emptyList()
    // Always offset from the original date, so Jan 31 → Feb 28 → Mar 31.
    return List(count) { i ->
        when (frequency) {
            Frequency.Weekly -> date.plusWeeks(i.toLong())
            Frequency.Fortnightly -> date.plusWeeks(2L * i)
            Frequency.Monthly -> date.plusMonths(i.toLong())
        }
    }.takeIf { it.last().year <= 9999 } ?: emptyList()
}

internal val EventInput.plannedEnd: Int get() = end ?: (start + 60)

internal fun EventInput.conflictsWith(other: EventInput): Boolean {
    // Compare wall-clock minutes, including an assumed hour that crosses midnight.
    val offset = (other.date.toEpochDay() - date.toEpochDay()) * 1440
    return start < offset + other.plannedEnd && plannedEnd > offset + other.start
}

internal fun minorAmount(value: String, currency: String): Long? {
    val raw = value.trim().replace(',', '.')
    if (currency !in listOf("USD", "VND") || !Regex("[0-9]+([.][0-9]{1,2})?").matches(raw)) return null
    if (currency == "VND" && '.' in raw) return null
    val whole = raw.substringBefore('.').toLongOrNull()?.takeIf { it < 1_000_000_000_000L } ?: return null
    val amount = if (currency == "VND") whole else whole * 100 + raw.substringAfter('.', "").padEnd(2, '0').toInt()
    return amount.takeIf { it in 1L until 1_000_000_000_000L }
}

internal data class Repayment(val from: String, val to: String, val amount: Long)

internal fun settle(items: List<GroupItem>, currency: String): List<Repayment> {
    val balances = mutableMapOf<String, Long>()
    fun adjust(id: String, delta: Long) { balances[id] = balances.getOrDefault(id, 0L) + delta }
    for (item in items) {
        if (item.kind != "expense" || item.currency != currency || item.amount <= 0 || item.people.isEmpty()) continue
        adjust(item.ownerId, item.amount)
        val share = item.amount / item.people.size
        val remainder = item.amount % item.people.size
        item.people.sorted().forEachIndexed { i, id -> adjust(id, -share - if (i < remainder) 1 else 0) }
    }
    val payers = balances.keys.filter { balances.getValue(it) < 0 }.sortedWith(compareBy({ balances[it] }, { it }))
    val receivers = balances.keys.filter { balances.getValue(it) > 0 }.sortedWith(compareBy({ -balances.getValue(it) }, { it }))
    val payments = mutableListOf<Repayment>()
    var next = 0
    for (from in payers) {
        var due = -balances.getValue(from)
        while (due > 0) {
            val to = receivers[next]
            val credit = balances.getValue(to)
            val amount = minOf(due, credit)
            payments += Repayment(from, to, amount)
            adjust(to, -amount)
            due -= amount
            if (amount == credit) next++
        }
    }
    return payments
}

internal data class YearReview(
    val total: Int, val minutes: Int, val places: Int, val goals: Int,
    val favorite: String?, val timeOfDay: Int?, val regular: String?,
) {
    fun milestones(lang: Lang) = buildList {
        if (total >= 1) add("first" to lang.text("Cuộc hẹn đầu tiên", "First hangout planned"))
        if (places >= 5) add("explore" to lang.text("5 địa điểm khác nhau", "5 different places"))
        if (total >= 12) add("regular" to lang.text("12 cuộc hẹn", "12 hangouts planned"))
        if (goals >= 3) add("goals" to lang.text("3 mục tiêu đã hoàn thành", "3 goals completed"))
    }
}

internal fun yearReview(group: GroupData, board: GroupBoard, year: Int, now: LocalDateTime): YearReview {
    val past = eventAgenda(group.events, null, now).past.filterKeys { it.year == year }.values.flatten()
    val ids = past.mapTo(mutableSetOf()) { it.id }
    val places = past.map { it.input.location.trim() }.filter { it.isNotEmpty() }
        .groupBy { Normalizer.normalize(it, Normalizer.Form.NFC).lowercase().replace(Regex("\\s+"), " ") }
    val favorite = places.keys.minWithOrNull(compareBy({ -places.getValue(it).size }, { it }))
    val goals = board.items.count { it.kind == "goal" && it.doneAt?.atZone(ZoneId.systemDefault())?.year == year }
    val minutes = past.sumOf { (_, e) -> (e.end ?: e.start) - e.start }
    val times = past.groupingBy { (_, e) -> when {
        e.start < 720 -> 0
        e.start < 1020 -> 1
        e.start < 1260 -> 2
        else -> 3
    } }.eachCount()
    val consent = board.members.filter { it.recap }.mapTo(mutableSetOf()) { it.id }
    val counts = group.rsvps.filter { it.eventId in ids && it.response == Response.Going && it.memberId in consent }
        .groupingBy { it.memberId }.eachCount()
    val top = counts.keys.minWithOrNull(compareBy({ -counts.getValue(it) }, { it }))
    return YearReview(past.size, minutes, places.size, goals, places[favorite]?.firstOrNull(),
        times.keys.minWithOrNull(compareBy({ -times.getValue(it) }, { it })), group.members.find { it.id == top }?.name)
}

enum class PlannerError {
    Configuration,
    Offline,
    PermissionDenied,
    NotFound,
    GroupArchived,
    UsernameTaken,
    InvalidUsername,
    InvalidProfileCode,
    InvalidInput,
    Storage,
    Server,
}

class PlannerException(val kind: PlannerError, cause: Throwable? = null) : Exception(kind.name, cause)
