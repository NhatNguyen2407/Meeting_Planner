package com.hangoutplanner.android

import java.net.URI
import java.text.Normalizer
import java.time.LocalDate
import java.time.LocalDateTime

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
    day.maxOfOrNull { it.input.end ?: it.input.start + 60 }?.takeIf { it < 1440 }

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
