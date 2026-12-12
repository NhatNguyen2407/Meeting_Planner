package com.hangoutplanner.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class InviteLinkTest {
    private val id = "cc986576-c489-4f39-9a29-60e1dd28f929"

    @Test
    fun acceptsSharedWebLinkAndAppLink() {
        assertEquals(id, inviteGroupId(inviteLink(id)))
        assertEquals(id, inviteGroupId("  hangoutplanner://g/$id  "))
        assertEquals(id, inviteGroupId(id.uppercase()))
        assertEquals(id, inviteGroupId(inviteLink(id) + "/?source=share"))
    }

    @Test
    fun rejectsUntrustedHostsAndInvalidPaths() {
        assertNull(inviteGroupId("https://hangout-planner-sand.vercel.app.example/g/$id"))
        assertNull(inviteGroupId("https://someone@hangout-planner-sand.vercel.app/g/$id"))
        assertNull(inviteGroupId("https://hangout-planner-sand.vercel.app/g/$id/extra"))
        assertNull(inviteGroupId("hangoutplanner://wrong/$id"))
        assertNull(inviteGroupId("hangoutplanner://g/invalid"))
        assertNull(inviteGroupId(""))
    }
}
