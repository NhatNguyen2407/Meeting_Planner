package com.hangoutplanner.android

import java.time.LocalDate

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
