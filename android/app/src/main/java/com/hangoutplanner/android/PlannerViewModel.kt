package com.hangoutplanner.android

import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import java.net.URI
import java.time.LocalDate
import java.util.Locale
import org.json.JSONObject

private val uuidPattern = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
private const val webHost = "hangout-planner-sand.vercel.app"
private val webHosts = setOf(webHost, "hangout-planner-pilot-nhat2407.john-bibibi.chatgpt.site")

data class Invite(val groupId: String, val eventId: String? = null)

fun inviteLink(id: String, eventId: String? = null): String =
    "https://$webHost/g/$id" + (eventId?.let { "?event=$it" } ?: "")

// Pasted share messages can be longer than the text field. Extract the link first.
fun inviteLine(input: String) = input.trimEnd().substringAfterLast('\n')

fun parseInvite(input: String): Invite? {
    val text = input.trim()
    val lower = text.lowercase(Locale.ROOT)
    if (uuidPattern.matches(lower)) return Invite(lower)
    val uri = runCatching { URI(text) }.getOrNull() ?: return null
    if (uri.userInfo != null || uri.port != -1) return null
    val id = when {
        uri.scheme.equals("https", true) && uri.host?.lowercase(Locale.ROOT) in webHosts ->
            uri.path.removeSuffix("/").takeIf { it.startsWith("/g/") }?.removePrefix("/g/")
        uri.scheme.equals("hangoutplanner", true) && uri.host.equals("g", true) ->
            uri.path.removeSuffix("/").removePrefix("/")
        else -> null
    }
    val groupId = id?.lowercase(Locale.ROOT)?.takeIf(uuidPattern::matches) ?: return null
    val eventId = uri.rawQuery?.split('&')?.filter { it.substringBefore('=') == "event" }
        ?.singleOrNull()?.substringAfter('=')?.lowercase(Locale.ROOT)?.takeIf(uuidPattern::matches)
    return Invite(groupId, eventId)
}

enum class GroupTab { Calendar, Overview, Events }

class PlannerViewModel(application: Application) : AndroidViewModel(application) {
    private val repository = PlannerRepository(application)
    private val preferences = application.getSharedPreferences("planner_ui", 0)
    private val initialProfile = runCatching { repository.getProfile() }
    private var homeJob: Job? = null
    private var groupJob: Job? = null
    private var boardJob: Job? = null

    var lang by mutableStateOf(if (preferences.getString("locale", null) == "En") Lang.En else Lang.Vi)
        private set
    var theme by mutableStateOf(ThemeMode.entries.firstOrNull { it.name == preferences.getString("theme", null) } ?: ThemeMode.System)
        private set
    var profile by mutableStateOf(initialProfile.getOrNull())
        private set
    var groups by mutableStateOf<List<PlannerGroup>>(emptyList())
        private set
    var homeLoading by mutableStateOf(false)
        private set
    var homeError by mutableStateOf(initialProfile.exceptionOrNull())
        private set
    var activeId by mutableStateOf<String?>(null)
        private set
    var data by mutableStateOf<GroupData?>(null)
        private set
    var groupLoading by mutableStateOf(false)
        private set
    var groupError by mutableStateOf<Throwable?>(null)
        private set
    var board by mutableStateOf<GroupBoard?>(null)
        private set
    var boardError by mutableStateOf<Throwable?>(null)
        private set
    var writing by mutableStateOf(false)
        private set
    var tab by mutableStateOf(GroupTab.Calendar)
        private set
    var eventDraft by mutableStateOf<EventInput?>(null)
        private set
    var linkedEventId by mutableStateOf<String?>(null)
        private set

    init {
        refreshHome()
    }

    fun changeLanguage(value: Lang) {
        lang = value
        preferences.edit().putString("locale", value.name).apply()
    }

    fun changeTheme(value: ThemeMode) {
        theme = value
        preferences.edit().putString("theme", value.name).apply()
    }

    fun openGroup(id: String, eventId: String? = null) {
        if (activeId != id) {
            groupJob?.cancel()
            clearBoard()
            data = null
            activeId = id
        }
        eventDraft = null
        linkedEventId = eventId
        tab = if (eventId == null) GroupTab.Calendar else GroupTab.Events
        refreshGroup()
    }

    fun goHome() {
        groupJob?.cancel()
        clearBoard()
        activeId = null
        data = null
        groupError = null
        groupLoading = false
        eventDraft = null
        linkedEventId = null
        refreshHome()
    }

    fun selectTab(value: GroupTab) {
        linkedEventId = null
        tab = value
        if (value == GroupTab.Overview && !writing) refreshBoard()
    }

    fun draftEvent(input: EventInput) {
        eventDraft = input
        selectTab(GroupTab.Events)
    }

    fun planEvent(date: LocalDate, window: TimeRange) {
        val start = if (window == TimeRange(0, 1440)) 1080 else window.start
        val end = window.end.takeUnless { window == TimeRange(0, 1440) }
        draftEvent(EventInput("", date, start, end, "", null, ""))
    }

    fun consumeDraft() {
        eventDraft = null
    }

    fun refresh() {
        if (writing) return
        if (activeId == null) refreshHome() else refreshGroup()
    }

    fun refreshHome() {
        homeJob?.cancel()
        if (profile == null) return
        homeError = null
        homeLoading = true
        homeJob = viewModelScope.launch {
            try {
                groups = repository.getMyGroups()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                homeError = error
            } finally {
                homeLoading = false
            }
        }
    }

    fun refreshGroup() {
        val id = activeId ?: return
        groupJob?.cancel()
        groupError = null
        groupLoading = true
        groupJob = viewModelScope.launch {
            try {
                val group = repository.getGroup(id)
                if (id != activeId) return@launch
                data = group
                refreshBoard()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                groupError = error
            } finally {
                groupLoading = false
            }
        }
    }

    fun getProfileCode(): String? = repository.getProfileCode()

    private fun clearBoard() {
        boardJob?.cancel()
        board = null
        boardError = null
    }

    fun refreshBoard() {
        val id = activeId ?: return
        val user = profile?.id
        if (user == null || data?.members?.none { it.profileId == user } != false) {
            clearBoard()
            return
        }
        boardJob?.cancel()
        boardJob = viewModelScope.launch {
            try {
                val result = repository.getBoard(id)
                if (id == activeId && user == profile?.id) {
                    board = result
                    boardError = null
                }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                boardError = error
            }
        }
    }

    suspend fun updateBoard(id: String, action: String, payload: JSONObject): String? = write {
        if (id != activeId) throw PlannerException(PlannerError.NotFound)
        boardJob?.cancel()
        val (result, link) = repository.updateBoard(id, action, payload)
        if (id == activeId) {
            board = result
            boardError = null
            if (payload.has("events")) refreshGroup()
        }
        link
    }

    suspend fun photo(groupId: String, itemId: String) = repository.photo(groupId, itemId)

    suspend fun forgetProfile(delete: Boolean, username: String) = write {
        repository.forgetProfile(delete, username)
        homeJob?.cancel()
        profile = null
        groups = emptyList()
        homeLoading = false
        homeError = null
        goHome()
    }

    suspend fun register(username: String) = write {
        val registered = repository.registerProfile(username)
        updateProfile(registered)
    }

    suspend fun recover(code: String) = write {
        val recovered = repository.recoverProfile(code)
        updateProfile(recovered)
    }

    private fun updateProfile(value: Profile) {
        clearBoard()
        data = null
        profile = value
        groups = emptyList()
        homeError = null
        refreshHome()
        refreshGroup()
    }

    suspend fun createGroup(name: String) = write {
        val group = repository.createGroup(name)
        openGroup(group.id)
    }

    suspend fun joinGroup(groupId: String, name: String, legacyId: String?) = write {
        val joined = repository.addMember(groupId, name, legacyId)
        editGroup(groupId) { group ->
            group.copy(members = group.members.filterNot { it.id == joined.id } + joined)
        }
        refreshGroup()
    }

    suspend fun setArchived(id: String, archived: Boolean) = write {
        val group = repository.setGroupArchived(id, archived)
        editGroup(id) { it.copy(group = group) }
        if (id == activeId) refreshBoard()
    }

    suspend fun saveAvailability(
        groupId: String,
        memberId: String,
        dates: List<LocalDate>,
        ranges: List<RangeStatus>,
    ) = write {
        repository.replaceAvailability(groupId, memberId, dates, ranges)
        editGroup(groupId) { group ->
            val dateSet = dates.toSet()
            val other = group.availability.filterNot { it.memberId == memberId && it.date in dateSet }
            group.copy(availability = other + dateSet.flatMap { date ->
                ranges.map { Availability(memberId, date, it.range, it.status) }
            })
        }
    }

    suspend fun saveEvent(groupId: String, input: EventInput, eventId: String?) = write {
        val event = repository.saveEvent(groupId, input, eventId)
        editGroup(groupId) { it.copy(events = it.events.filterNot { existing -> existing.id == event.id } + event) }
    }

    suspend fun deleteEvent(groupId: String, eventId: String) = write {
        repository.deleteEvent(groupId, eventId)
        editGroup(groupId) {
            it.copy(events = it.events.filterNot { event -> event.id == eventId }, rsvps = it.rsvps.filterNot { rsvp -> rsvp.eventId == eventId })
        }
    }

    suspend fun respond(groupId: String, eventId: String, memberId: String, response: Response) = write {
        val rsvp = repository.setRsvp(groupId, eventId, memberId, response)
        editGroup(groupId) { group ->
            group.copy(rsvps = group.rsvps.filterNot { it.eventId == eventId && it.memberId == memberId } + rsvp)
        }
    }

    private fun editGroup(id: String, transform: (GroupData) -> GroupData) {
        val current = data ?: return
        if (current.group.id == id) data = transform(current)
    }

    private suspend fun <T> write(operation: suspend () -> T): T = viewModelScope.async {
        if (writing) throw PlannerException(PlannerError.InvalidInput)
        if (groupLoading) {
            groupJob?.cancel()
            groupLoading = false
        }
        writing = true
        try {
            operation()
        } catch (error: PlannerException) {
            if (error.kind in setOf(PlannerError.GroupArchived, PlannerError.NotFound, PlannerError.PermissionDenied)) {
                refreshGroup()
            }
            throw error
        } finally {
            writing = false
        }
    }.await()
}
