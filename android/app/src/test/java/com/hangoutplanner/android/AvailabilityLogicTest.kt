package com.hangoutplanner.android

import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Test

class AvailabilityLogicTest {
    private val date = LocalDate.of(2026, 12, 12)
    private val members = setOf("an", "binh")

    private fun row(
        member: String,
        start: Int,
        end: Int,
        status: Status,
        day: LocalDate = date,
    ) = Availability(member, day, TimeRange(start, end), status)

    @Test
    fun busyWindowRejectsMemberWhileEveningKeepsMember() {
        val rows = listOf(
            row("an", 0, 1440, Status.Free),
            row("an", 14 * 60, 16 * 60 + 30, Status.Busy),
        )
        assertEquals(0, countFreeMembers(rows, members, TimeRange(900, 960)))
        assertEquals(1, countFreeMembers(rows, members, TimeRange(1080, 1200)))
    }

    @Test
    fun coverageHasToBeContinuousAndIncludeTheWholeWindow() {
        val rows = listOf(
            row("an", 720, 840, Status.Free),
            row("an", 840, 960, Status.Free),
            row("binh", 720, 839, Status.Free),
            row("binh", 840, 960, Status.Free),
        )
        assertEquals(1, countFreeMembers(rows, members, TimeRange(780, 900)))
        assertEquals(0, countFreeMembers(rows, members, TimeRange(780, 961)))
    }

    @Test
    fun unmarkedAndUnsureCannotRaiseFreeCount() {
        val rows = listOf(row("an", 0, 1440, Status.Unsure), row("unknown member", 0, 1440, Status.Free))
        assertEquals(Status.Unknown, resolveAvailability(emptyList(), fullDayWindow))
        assertEquals(0, countFreeMembers(rows, members, fullDayWindow))
    }

    @Test
    fun timelineClipsAndMergesSegmentsWithBusyPrecedence() {
        val rows = listOf(
            row("an", 0, 600, Status.Free),
            row("an", 600, 780, Status.Free),
            row("an", 660, 720, Status.Busy),
        )
        assertEquals(
            listOf(
                RangeStatus(TimeRange(360, 660), Status.Free),
                RangeStatus(TimeRange(660, 720), Status.Busy),
                RangeStatus(TimeRange(720, 780), Status.Free),
                RangeStatus(TimeRange(780, 1440), Status.Unknown),
            ),
            availabilityTimeline(rows),
        )
    }

    @Test
    fun rankingUsesDateWindowThresholdAndBreaksTiesByDate() {
        val next = date.plusDays(1)
        val after = date.plusDays(2)
        val rows = listOf(
            row("an", 0, 1440, Status.Free, after),
            row("an", 0, 1440, Status.Free, next),
            row("binh", 0, 1440, Status.Free, next),
            row("an", 0, 1440, Status.Free, date),
            row("binh", 0, 1440, Status.Free, date),
        ).groupBy { it.date }
        assertEquals(
            listOf(RankedDay(date, 2), RankedDay(next, 2)),
            rankGroupDays(rows, members, fullDayWindow, date, after, 2),
        )
        assertEquals(
            listOf(RankedDay(next, 2)),
            rankGroupDays(rows, members, fullDayWindow, next, next, 1),
        )
    }
}
