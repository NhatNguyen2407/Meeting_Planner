package com.hangoutplanner.android

import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Test

class AvailabilityLogicTest {
    private val date = LocalDate.of(2026, 12, 12)
    private val members = setOf("an", "binh")

    @Test
    fun groupTimestampsAcceptPostgresOffsetsAndUtc() {
        val utc = java.time.Instant.parse("2026-12-13T06:37:37.326783Z")
        assertEquals(utc, boardTime("2026-12-13T06:37:37.326783+00:00"))
        assertEquals(utc, boardTime("2026-12-13T13:37:37.326783+07:00"))
        assertEquals(utc, boardTime(utc.toString()))
    }

    @Test
    fun suggestionsMatchIndependentSearchWithBusyOverrides() {
        val random = kotlin.random.Random(42)
        val now = date.atTime(14, 15)
        val event = HangoutEvent("booked", EventInput("Dinner", date, 1080, 1200, "", null, ""))
        repeat(30) {
            val rows = List(60) {
                val start = random.nextInt(0, 96)
                row("p" + random.nextInt(6), start * 15, random.nextInt(start + 1, 97) * 15,
                    listOf(Status.Free, Status.Free, Status.Busy, Status.Unsure).random(random),
                    date.plusDays(random.nextLong(5)))
            }
            val duration = listOf(15, 60, 90, 120, 150).random(random)
            val expected = rows.groupBy { it.date }.mapNotNull { (day, spans) ->
                val people = spans.groupBy { it.memberId }
                (0..(1440 - duration) step 15).filter { t ->
                    day != date || (t > 855 && (t >= 1200 || t + duration <= 1080))
                }.mapNotNull { t ->
                    val range = TimeRange(t, t + duration)
                    val count = people.values.count { resolveAvailability(it, range) == Status.Free }
                    if (count > 0) Slot(day, range, count) else null
                }.minWithOrNull(compareBy({ -it.count }, { kotlin.math.abs(it.range.start - 1080) }))
            }.sortedWith(compareBy({ -it.count }, { it.date })).take(3)
            assertEquals(expected, suggestSlots(rows, duration, now, listOf(event)))
        }
    }

    @Test
    fun suggestionsSkipPastAndFarFutureAndPermitMidnightFinish() {
        val rows = listOf(-1L, 0L, 30L, 31L).map { row("an", 1380, 1440, Status.Free, date.plusDays(it)) }
        val now = date.atTime(23, 0)
        assertEquals(listOf(Slot(date.plusDays(30), TimeRange(1380, 1440), 1)), suggestSlots(rows, 60, now))
        assertEquals(emptyList<Slot>(), suggestSlots(rows, 61, now))
        assertEquals(emptyList<Slot>(), suggestSlots(rows, -1, now))
    }

    @Test
    fun assumedHourCanOverlapTheFollowingDay() {
        val late = EventInput("Walk", date.minusDays(1), 1425, null, "", null, "")
        val rows = listOf(row("an", 0, 75, Status.Free))
        val booked = listOf(HangoutEvent("late", late))
        val now = date.atStartOfDay()
        assertEquals(listOf(Slot(date, TimeRange(45, 75), 1)), suggestSlots(rows, 30, now, booked, 0))
        assertEquals(emptyList<Slot>(), suggestSlots(rows, 31, now, booked))
        val early = late.copy(date = date, start = 30, end = 60)
        assertEquals(true, late.conflictsWith(early))
        assertEquals(true, early.conflictsWith(late))
        assertEquals(false, early.copy(start = 45).conflictsWith(late))
        assertEquals(false, early.conflictsWith(late.copy(end = 1440)))
    }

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
