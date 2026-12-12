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
