package com.hangoutplanner.android

import java.time.LocalDateTime
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class InviteLinkTest {
    private val id = "cc986576-c489-4f39-9a29-60e1dd28f929"
    private val eventId = "04824807-8bb3-454a-8352-c52d96c9d002"

    @Test
    fun monthEndAndTripConflicts() {
        val jan = java.time.LocalDate.of(2028, 1, 31)
        assertEquals(listOf(31, 29, 31, 30), recurrence(jan, Frequency.Monthly, 4).map { it.dayOfMonth })
        assertEquals(jan.plusDays(28), recurrence(jan, Frequency.Fortnightly, 3).last())
        assertTrue(recurrence(jan, Frequency.Weekly, 13).isEmpty())
        val e = EventInput("Dinner", jan, 1080, null, "", null, "")
        assertFalse(e.conflictsWith(e.copy(start = 1140)))
        assertTrue(e.conflictsWith(e.copy(start = 1139)))
        assertFalse(e.conflictsWith(e.copy(date = jan.plusDays(1))))
    }

    @Test
    fun splitsMinorUnitsConsistentlyAndKeepsCurrenciesSeparate() {
        assertEquals(121L, minorAmount("1,21", "USD"))
        assertEquals(990L, minorAmount("9.9", "USD"))
        assertNull(minorAmount(".1", "USD"))
        assertNull(minorAmount("99.99", "VND"))
        assertNull(minorAmount("9999999999999", "VND"))
        assertNull(minorAmount("0", "VND"))
        val expense = GroupItem("1", "expense", "Dinner", "b", currency = "VND", amount = 10001, people = listOf("c", "b", "a"))
        val items = listOf(expense, expense.copy(id = "2", currency = "USD", amount = 5, ownerId = "a"))
        assertEquals(listOf(Repayment("a","b",3334), Repayment("c","b",3333)), settle(items, "VND"))
        assertEquals(listOf(Repayment("b","a",2), Repayment("c","a",1)), settle(items, "USD"))
        assertTrue(settle(listOf(expense.copy(people = listOf("b"))), "VND").isEmpty())
    }

    @Test
    fun recapUsesOnlyPastEventsAndConsentingMembers() {
        val now = LocalDateTime.of(2026, 12, 12, 12, 0)
        val e = EventInput("Breakfast", now.toLocalDate(), 540, 615, "Coffee", null, "")
        val data = GroupData(PlannerGroup(id,"Test",null,null), listOf(Member("m","Linh","#333333",null,null)),
            emptyList(), listOf(HangoutEvent("a",e),HangoutEvent("b",e.copy(start = 780, end = 885))),
            listOf(Rsvp("a","m",Response.Going)))
        val board = GroupBoard("free","plum",false,false,emptyList(),emptyList())
        assertEquals(YearReview(1,75,1,0,"Coffee",0,null), yearReview(data,board,2026,now))
        val optIn = board.copy(members = listOf(BoardMember("m",null,true)))
        assertEquals("Linh", yearReview(data,optIn,2026,now).regular)
        assertNull(yearReview(data,optIn,2025,now).timeOfDay)
        assertTrue(yearReview(data,optIn,2025,now).milestones(Lang.En).isEmpty())
        assertEquals(listOf("first"), yearReview(data,optIn,2026,now).milestones(Lang.Vi).map { it.first })
        assertEquals(4, YearReview(12,0,5,3,null,null,null).milestones(Lang.En).size)
        assertFalse(board.travel)
        assertTrue(board.copy(level="trip").travel)
        assertFalse(board.copy(level="trip").full)
    }

    @Test
    fun noVotesHaveNoWinnerAndTiesKeepBoth() {
        val item = GroupItem("a","poll","Where?",id, options=listOf("Home","Cafe","Park"))
        assertTrue(item.copy(counts=listOf(0,0,0)).winners.isEmpty())
        assertEquals(listOf("Home","Park"),item.copy(counts=listOf(2,1,2)).winners)
    }

    @Test
    fun acceptsSharedWebLinkAndAppLink() {
        assertEquals(id, parseInvite(inviteLink(id))?.groupId)
        assertEquals(id, parseInvite("  hangoutplanner://g/$id  ")?.groupId)
        assertEquals(id, parseInvite(id.uppercase())?.groupId)
        assertEquals(id, parseInvite(inviteLink(id) + "/?source=share")?.groupId)
    }

    @Test
    fun rejectsUntrustedHostsAndInvalidPaths() {
        assertNull(parseInvite("https://hangout-planner-sand.vercel.app.example/g/$id")?.groupId)
        assertNull(parseInvite("https://someone@hangout-planner-sand.vercel.app/g/$id")?.groupId)
        assertNull(parseInvite("https://hangout-planner-sand.vercel.app/g/$id/extra")?.groupId)
        assertNull(parseInvite("hangoutplanner://wrong/$id")?.groupId)
        assertNull(parseInvite("hangoutplanner://g/invalid")?.groupId)
        assertNull(parseInvite("")?.groupId)
    }

    @Test
    fun focusesEventsOnlyOnTrustedGroupLinks() {
        assertEquals(Invite(id, eventId), parseInvite(inviteLink(id, eventId)))
        assertEquals(Invite(id, eventId), parseInvite("hangoutplanner://g/$id?ref=invite&event=${eventId.uppercase()}"))
        assertNull(parseInvite("https://example.com/g/$id?event=$eventId"))
        assertNull(parseInvite("https://hangout-planner-sand.vercel.app:123/g/$id?event=$eventId"))
        assertEquals(Invite(id), parseInvite(inviteLink(id) + "?event=bad"))
        assertEquals(Invite(id), parseInvite(inviteLink(id, eventId) + "&event=$eventId"))
        assertEquals(Invite(id), parseInvite(inviteLink(id) + "#event=$eventId"))
    }

    @Test
    fun sharesOnlyPublicSummaryAndTheInvite() {
        val input = EventInput("Coffee", LocalDateTime.parse("2026-12-12T09:00").toLocalDate(),
            540, 600, "The terrace", "https://maps.example/secret", "Do not share notes")
        for (lang in Lang.entries) {
            val message = eventInviteText(id, HangoutEvent(eventId, input), lang)
            assertTrue(message.contains("Coffee") && message.contains("09:00–10:00") && message.contains("The terrace"))
            assertFalse(message.contains("secret") || message.contains(input.notes))
            assertEquals(Invite(id, eventId), parseInvite(inviteLine(message)))
        }
    }

    @Test
    fun acceptsLongPastedSummariesButStillValidatesTheLink() {
        val prefix = "a".repeat(600) + "\r\n"
        assertEquals(Invite(id, eventId), parseInvite(inviteLine(prefix + inviteLink(id, eventId) + "\r\n")))
        assertNull(parseInvite(inviteLine(prefix + "https://example.com/g/$id?event=$eventId")))
    }
}

class EventAgendaTest {
    private val now = LocalDateTime.parse("2026-12-12T15:30")
    private val today = now.toLocalDate()
    private fun event(id: String, day: Long, start: Int, end: Int? = null, place: String = "", link: String? = null) =
        HangoutEvent(id, EventInput(id, today.plusDays(day), start, end, place, link, ""))

    @Test
    fun ordersByTimeWithinEachDayAndIncludesOngoingEvents() {
        val events = listOf(event("tomorrow", 1, 120), event("late", -1, 600), event("early", -1, 420),
            event("older", -2, 300), event("just ended", 0, 810, 929), event("ongoing", 0, 720, 930))
        val agenda = eventAgenda(events, null, now)
        assertEquals(listOf(today, today.plusDays(1)), agenda.upcoming.keys.toList())
        assertEquals("ongoing", agenda.upcoming[today]?.single()?.id)
        assertEquals(listOf(today, today.minusDays(1), today.minusDays(2)), agenda.past.keys.toList())
        assertEquals(listOf("early", "late"), agenda.past[today.minusDays(1)]?.map { it.id })
    }

    @Test
    fun sharedPastEventsAppearOnceAndMissingOnesKeepTheAgenda() {
        val events = listOf(event("old", -1, 600), event("new", 1, 720))
        val agenda = eventAgenda(events, "old", now)
        assertEquals("old", agenda.shared?.id)
        assertTrue(agenda.past.isEmpty())
        assertEquals(eventAgenda(events, null, now), eventAgenda(events, "missing", now))
    }

    @Test
    fun nextStopAccountsForOverlapsUnknownEndsAndMidnight() {
        assertEquals(1200, nextStopStart(listOf(event("long", 1, 700, 1200), event("short", 1, 900, 980))))
        assertEquals(1020, nextStopStart(listOf(event("open", 1, 960))))
        assertNull(nextStopStart(listOf(event("midnight", 1, 1380, 1440))))
        assertNull(nextStopStart(listOf(event("late", 1, 1395))))
    }

    @Test
    fun placesUseMostRecentVisitThenNearestPlansAndSkipTheCurrentDraft() {
        val events = listOf(
            event("old", -2, 540, place = " CÀ   PHÊ ", link = "https://old.example/"),
            event("current", 0, 800, place = "Editing"),
            event("last", -1, 600, place = "Cà phê", link = "https://maps.example/cafe"),
            event("future", 1, 480, place = "Park", link = "javascript:alert(1)"),
            event("blank", -1, 720, place = "  "),
        )
        assertEquals(listOf(GroupPlace("Cà phê", "https://maps.example/cafe"), GroupPlace("Park", null)),
            groupPlaces(events, "current", now))
        assertEquals(5, groupPlaces((1L..8L).map { event("$it", it, 800, place = "Place $it") }, null, now).size)
        assertNull(safeMapLink("https://name:pw@maps.example/private"))
        assertNull(safeMapLink("http://example.com:80000/"))
        assertNull(safeMapLink("https:///map"))
    }
}
