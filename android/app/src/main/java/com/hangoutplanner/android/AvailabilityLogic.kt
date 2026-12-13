package com.hangoutplanner.android

import java.time.LocalDate
import java.time.LocalDateTime
import kotlin.math.abs

internal val fullDayWindow = TimeRange(0, 1440)
internal val timelineWindow = TimeRange(360, 1440)

internal data class RankedDay(val date: LocalDate, val count: Int)

private fun TimeRange.isValid(): Boolean = start >= 0 && start < end && end <= 1440

private fun TimeRange.overlaps(other: TimeRange): Boolean =
    isValid() && other.isValid() && start < other.end && other.start < end

// Input rows describe one member and date. Touching free ranges form continuous coverage.
internal fun resolveAvailability(rows: List<Availability>, window: TimeRange): Status {
    if (!window.isValid()) return Status.Unknown
    val overlapping = rows.filter { it.range.overlaps(window) }
    if (overlapping.any { it.status == Status.Busy }) return Status.Busy

    var coveredThrough = window.start
    val free = overlapping.filter { it.status == Status.Free }.sortedBy { it.range.start }
    for (row in free) {
        if (row.range.start > coveredThrough) break
        coveredThrough = maxOf(coveredThrough, row.range.end)
        if (coveredThrough >= window.end) return Status.Free
    }

    return if (overlapping.any { it.status == Status.Unsure }) Status.Unsure else Status.Unknown
}

internal fun countFreeMembers(
    dayRows: List<Availability>,
    members: Set<String>,
    window: TimeRange,
): Int = dayRows.groupBy { it.memberId }.count { (id, rows) ->
    id in members && resolveAvailability(rows, window) == Status.Free
}

internal fun rankGroupDays(
    rowsByDay: Map<LocalDate, List<Availability>>,
    members: Set<String>,
    window: TimeRange,
    startDate: LocalDate,
    endDate: LocalDate,
    minimum: Int,
): List<RankedDay> = rowsByDay.entries.asSequence()
    .filter { (date, _) -> date in startDate..endDate }
    .map { (date, rows) -> RankedDay(date, countFreeMembers(rows, members, window)) }
    .filter { it.count >= minimum }
    .sortedWith(compareByDescending<RankedDay> { it.count }.thenBy { it.date })
    .toList()

internal fun availabilityTimeline(
    rows: List<Availability>,
    window: TimeRange = timelineWindow,
): List<RangeStatus> {
    if (!window.isValid()) return emptyList()
    val boundaries = sortedSetOf(window.start, window.end)
    for (row in rows) {
        if (!row.range.overlaps(window)) continue
        boundaries += maxOf(window.start, row.range.start)
        boundaries += minOf(window.end, row.range.end)
    }

    val segments = mutableListOf<RangeStatus>()
    for ((start, end) in boundaries.zipWithNext()) {
        val status = resolveAvailability(rows, TimeRange(start, end))
        val previous = segments.lastOrNull()
        if (previous?.status == status) {
            segments[segments.lastIndex] = previous.copy(range = TimeRange(previous.range.start, end))
        } else {
            segments += RangeStatus(TimeRange(start, end), status)
        }
    }
    return segments
}

internal data class Slot(val date: LocalDate, val range: TimeRange, val count: Int)

// Count each member once per valid start via two boundaries, then scan the day once.
internal fun suggestSlots(
    rows: List<Availability>,
    duration: Int,
    now: LocalDateTime,
    events: List<HangoutEvent> = emptyList(),
    preferred: Int = 1080,
): List<Slot> {
    if (duration !in 1..1440) return emptyList()
    val today = now.toLocalDate()
    val horizon = today..today.plusDays(30)
    val booked = events.groupBy { it.input.date }
    val days = rows.filter { it.date in horizon }.groupBy { it.date }
    return days.mapNotNull { (date, day) ->
        val delta = IntArray(97)
        for (member in day.groupBy { it.memberId }.values) {
            for ((range, status) in availabilityTimeline(member, fullDayWindow)) {
                if (status != Status.Free || range.end - range.start < duration) continue
                val first = (range.start + 14) / 15
                val last = (range.end - duration) / 15
                if (first <= last) { delta[first]++; delta[last + 1]-- }
            }
        }
        var count = 0
        var best = 0
        var minute = 0
        val previousEnd = booked[date.minusDays(1)]?.maxOfOrNull { it.input.plannedEnd } ?: 0
        val earliest = maxOf(previousEnd - 1440, if (date == today) now.hour * 60 + now.minute + 1 else 0)
        for (i in 0..(1440 - duration) / 15) {
            count += delta[i]
            val time = i * 15
            if (count == 0 || time < earliest || booked[date].orEmpty().any { (_, e) ->
                time < e.plannedEnd && time + duration > e.start
            }) continue
            if (count > best || count == best && abs(time - preferred) < abs(minute - preferred)) {
                best = count
                minute = time
            }
        }
        if (best > 0) Slot(date, TimeRange(minute, minute + duration), best) else null
    }.sortedWith(compareByDescending<Slot> { it.count }.thenBy { it.date }).take(3)
}
