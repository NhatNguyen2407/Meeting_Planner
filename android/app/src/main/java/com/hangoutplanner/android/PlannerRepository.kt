package com.hangoutplanner.android

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.io.IOException
import java.net.URI
import java.security.KeyStore
import java.security.SecureRandom
import java.time.LocalDate
import java.time.format.DateTimeParseException
import java.util.Locale
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.net.ssl.HttpsURLConnection
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import org.json.JSONTokener

class PlannerRepository(context: Context) {
    private data class Credentials(val id: String, val username: String, val key: String) {
        val profile get() = Profile(id, username)
    }

    private data class PendingGroup(val profileId: String, val name: String, val id: String)
    private data class PendingEvent(val profileId: String, val groupId: String, val input: EventInput, val id: String)

    private val preferences = context.applicationContext.getSharedPreferences("planner_profiles", Context.MODE_PRIVATE)
    private val mutations = Mutex()
    private val random = SecureRandom()
    @Volatile private var active = readCredentials(ACTIVE_PROFILE)
    private var pendingGroup: PendingGroup? = null
    private var pendingEvent: PendingEvent? = null
    private var pendingItem: Pair<String, String>? = null

    fun getProfile(): Profile? = active?.profile

    fun getProfileCode(): String? = active?.let { "${it.id}.${it.key}" }

    fun clearProfile() {
        if (!preferences.edit().remove(ACTIVE_PROFILE).remove(PENDING_PROFILE).commit()) {
            throw PlannerException(PlannerError.Storage)
        }
        active = null
        pendingGroup = null
        pendingEvent = null
        pendingItem = null
    }

    suspend fun forgetProfile(delete: Boolean, typedUsername: String) = mutate {
        val profile = requireProfile()
        if (delete) {
            if (typedUsername.trim() != "@" + profile.username) throw PlannerException(PlannerError.InvalidInput)
            if (request("POST", "rpc/delete_profile", profile = profile, body = json("p_username" to profile.username)) != true)
                throw PlannerException(PlannerError.Server)
        }
        clearProfile()
    }

    suspend fun registerProfile(username: String): Profile = mutate {
        val normalized = username.trim().removePrefix("@").lowercase(Locale.ROOT)
        if (!USERNAME.matches(normalized)) throw PlannerException(PlannerError.InvalidUsername)
        active?.profile?.takeIf { it.username == normalized }?.let { return@mutate it }
        val draft = readCredentials(PENDING_PROFILE)?.takeIf { it.username == normalized }
            ?: Credentials(UUID.randomUUID().toString(), normalized, randomKey()).also {
                writeCredentials(PENDING_PROFILE, it)
            }

        val result = request(
            method = "POST",
            route = "rpc/register_profile",
            profile = draft,
            body = json("p_profile_id" to draft.id, "p_username" to normalized),
        ).asObject().toProfile()
        if (result != draft.profile) throw PlannerException(PlannerError.Server)
        remember(draft)
    }

    suspend fun recoverProfile(code: String): Profile = mutate {
        val parts = code.trim().lowercase(Locale.ROOT).split('.')
        if (parts.size != 2 || !UUID_PATTERN.matches(parts[0]) || !PROFILE_KEY.matches(parts[1])) {
            throw PlannerException(PlannerError.InvalidProfileCode)
        }
        val proof = Credentials(parts[0], "", parts[1])
        val profile = request("POST", "rpc/recover_profile", profile = proof, body = JSONObject())
            ?.asObject()?.toProfile() ?: throw PlannerException(PlannerError.InvalidProfileCode)
        if (profile.id != proof.id || !USERNAME.matches(profile.username)) {
            throw PlannerException(PlannerError.Server)
        }
        remember(proof.copy(username = profile.username))
    }

    suspend fun getMyGroups(): List<PlannerGroup> = io {
        val owner = active ?: return@io emptyList()
        val groups = mutableListOf<PlannerGroup>()
        var offset = 0
        while (true) {
            val page = request(
                "GET", "groups?select=*&order=name.asc,id.asc&limit=250&offset=$offset", profile = owner,
            ).asArray().records().map { it.toGroup() }
            groups += page
            if (page.size < 250) break
            offset += page.size
        }
        groups.distinctBy { it.id }
    }

    suspend fun getGroup(groupId: String): GroupData? = io {
        if (!UUID_PATTERN.matches(groupId)) return@io null
        loadGroup(groupId.lowercase(Locale.ROOT), active)
    }

    suspend fun createGroup(name: String): PlannerGroup = mutate {
        val profile = requireProfile()
        val trimmed = requireText(name)
        val draft = pendingGroup?.takeIf { it.profileId == profile.id && it.name == trimmed }
            ?: PendingGroup(profile.id, trimmed, UUID.randomUUID().toString()).also { pendingGroup = it }
        val inserted = request(
            "POST", "groups?on_conflict=id", draft.id, profile,
            json("id" to draft.id, "name" to trimmed, "creator_profile_id" to profile.id),
            prefer = "resolution=ignore-duplicates,return=representation",
        ).oneRecord()?.toGroup()
        val group = inserted ?: request("GET", "groups?id=eq.${draft.id}", draft.id, profile).oneRecord()?.toGroup()
            ?: throw PlannerException(PlannerError.NotFound)
        if (group.creatorProfileId != profile.id) throw PlannerException(PlannerError.NotFound)
        pendingGroup = null
        group
    }

    suspend fun addMember(groupId: String, name: String, legacyMemberId: String? = null): Member = mutate {
        val profile = requireProfile()
        val group = validId(groupId)
        val trimmed = requireText(name)
        val data = loadGroup(group, profile) ?: throw PlannerException(PlannerError.NotFound)
        data.members.find { it.profileId == profile.id }?.let { return@mutate it }
        if (data.group.archivedAt != null) throw PlannerException(PlannerError.GroupArchived)

        val identity = json("profile_id" to profile.id, "username" to profile.username)
        val joined = if (legacyMemberId != null) {
            val legacy = validId(legacyMemberId)
            request(
                "PATCH", "members?group_id=eq.$group&id=eq.$legacy&profile_id=is.null",
                group, profile, identity, prefer = "return=representation", ignoreDuplicate = true,
            )
        } else {
            val used = data.members.map { it.color.lowercase(Locale.ROOT) }.toSet()
            val color = COLORS.firstOrNull { it !in used } ?: COLORS[data.members.size % COLORS.size]
            identity.put("id", UUID.randomUUID().toString())
                .put("group_id", group).put("name", trimmed).put("color", color)
            request("POST", "members", group, profile, identity, prefer = "return=representation", ignoreDuplicate = true)
        }.oneRecord()?.toMember()

        joined ?: request(
            "GET", "members?group_id=eq.$group&profile_id=eq.${profile.id}", group, profile,
        ).oneRecord()?.toMember() ?: throw PlannerException(PlannerError.NotFound)
    }

    suspend fun setGroupArchived(groupId: String, archived: Boolean): PlannerGroup = mutate {
        val group = validId(groupId)
        request(
            "POST", "rpc/set_group_archived", group, requireProfile(),
            json("p_group_id" to group, "p_archived" to archived),
        ).asObject().toGroup()
    }

    suspend fun replaceAvailability(
        groupId: String,
        memberId: String,
        dates: List<LocalDate>,
        ranges: List<RangeStatus>,
    ) = mutate<Unit> {
        if (dates.isEmpty()) throw PlannerException(PlannerError.InvalidInput)
        val dayValues = JSONArray(dates.distinct().map { validDate(it).toString() })
        val rangeValues = JSONArray(ranges.distinct().map { (window, status) ->
            if (window.start !in 0..1439 || window.end !in (window.start + 1)..1440
                || window.start % 15 != 0 || window.end % 15 != 0 || status == Status.Unknown
            ) {
                throw PlannerException(PlannerError.InvalidInput)
            }
            json(
                "start_time" to formatTime(window.start),
                "end_time" to formatTime(window.end),
                "status" to status.name.lowercase(Locale.ROOT),
            )
        })
        request(
            "POST", "rpc/replace_availability", validId(groupId), requireProfile(),
            json("p_member_id" to validId(memberId), "p_dates" to dayValues, "p_ranges" to rangeValues),
        )
    }

    suspend fun saveEvent(groupId: String, input: EventInput, eventId: String? = null): HangoutEvent = mutate {
        val group = validId(groupId)
        val profile = requireProfile()
        val detail = validatedEvent(input)
        val body = json(
            "title" to detail.title,
            "date" to detail.date.toString(),
            "start_time" to formatTime(detail.start),
            "end_time" to detail.end?.let(::formatTime),
            "location" to detail.location,
            "map_link" to detail.mapLink,
            "notes" to detail.notes,
        )
        if (eventId != null) {
            val id = validId(eventId)
            return@mutate request(
                "PATCH", "events?id=eq.$id&group_id=eq.$group", group, profile, body, prefer = "return=representation",
            ).oneRecord()?.toEvent() ?: throw PlannerException(PlannerError.NotFound)
        }

        val draft = pendingEvent?.takeIf {
            it.groupId == group && it.profileId == profile.id && it.input == detail
        } ?: PendingEvent(profile.id, group, detail, UUID.randomUUID().toString()).also { pendingEvent = it }
        body.put("id", draft.id).put("group_id", group)
        val inserted = request(
            "POST", "events?on_conflict=id", group, profile, body,
            prefer = "resolution=ignore-duplicates,return=representation",
        ).oneRecord()?.toEvent()
        val event = inserted ?: request(
            "GET", "events?id=eq.${draft.id}&group_id=eq.$group", group, profile,
        ).oneRecord()?.toEvent() ?: throw PlannerException(PlannerError.NotFound)
        pendingEvent = null
        event
    }

    suspend fun deleteEvent(groupId: String, eventId: String) = mutate<Unit> {
        val group = validId(groupId)
        val id = validId(eventId)
        request("DELETE", "events?id=eq.$id&group_id=eq.$group&select=id", group, requireProfile(), prefer = "return=representation")
            .oneRecord() ?: throw PlannerException(PlannerError.NotFound)
    }

    suspend fun setRsvp(groupId: String, eventId: String, memberId: String, response: Response): Rsvp = mutate {
        val group = validId(groupId)
        val result = Rsvp(validId(eventId), validId(memberId), response)
        request(
            "POST", "rsvps?on_conflict=event_id,member_id", group, requireProfile(),
            json("event_id" to result.eventId, "member_id" to result.memberId, "response" to response.name.lowercase(Locale.ROOT)),
            prefer = "resolution=merge-duplicates",
        )
        result
    }

    private fun groupTool(group: String, action: String, payload: JSONObject) = request(
        "POST", "rpc/group_tools", validId(group), requireProfile(), json("p_action" to action, "p_data" to payload)
    ).asObject()

    suspend fun getBoard(group: String) = io { groupTool(group, "read", JSONObject()).toBoard() }

    suspend fun photo(group: String, id: String): ByteArray = io {
        val result = groupTool(group, "photo", json("id" to validId(id))).getString("jpeg")
        if (result.length > 200000) throw PlannerException(PlannerError.InvalidInput)
        Base64.decode(result, Base64.DEFAULT)
    }

    suspend fun updateBoard(group: String, action: String, payload: JSONObject): Pair<GroupBoard, String?> = mutate {
        // A retry after a lost response must keep the same bill or itinerary ID.
        if (action == "add" && !payload.has("id")) {
            val key = group + requireProfile().id + payload.toString()
            val id = pendingItem?.takeIf { it.first == key }?.second ?: UUID.randomUUID().toString()
            pendingItem = key to id
            payload.put("id", id)
        }
        val link = if (action == "feed") {
            val token = randomKey()
            payload.put("token", token)
            BuildConfig.SUPABASE_URL.trimEnd('/') + "/rest/v1/rpc/planner_calendar?access=" +
                token + "&apikey=" + BuildConfig.SUPABASE_PUBLISHABLE_KEY.trim()
        } else null
        val result = groupTool(group, action, payload).toBoard()
        if (action == "add") pendingItem = null
        result to link
    }

    private fun loadGroup(group: String, credentials: Credentials?): GroupData? {
        val value = request("POST", "rpc/load_group", group, credentials, json("p_group_id" to group)) ?: return null
        val data = value.asObject()
        return GroupData(
            data.getJSONObject("group").toGroup(),
            data.getJSONArray("members").records().map { it.toMember() },
            data.getJSONArray("availability").records().map { row ->
                Availability(
                    row.getString("member_id"),
                    LocalDate.parse(row.getString("date")),
                    TimeRange(readTime(row.getString("start_time")), readTime(row.getString("end_time"))),
                    Status.entries.firstOrNull { it.name.equals(row.getString("status"), ignoreCase = true) }
                        ?: throw PlannerException(PlannerError.Server),
                )
            },
            data.getJSONArray("events").records().map { it.toEvent() },
            data.getJSONArray("rsvps").records().map { row ->
                Rsvp(
                    row.getString("event_id"), row.getString("member_id"),
                    Response.entries.firstOrNull { it.name.equals(row.getString("response"), ignoreCase = true) }
                        ?: throw PlannerException(PlannerError.Server),
                )
            },
        )
    }

    private fun request(
        method: String,
        route: String,
        group: String? = null,
        profile: Credentials? = null,
        body: JSONObject? = null,
        prefer: String? = null,
        ignoreDuplicate: Boolean = false,
    ): Any? {
        val endpoint = runCatching { URI(BuildConfig.SUPABASE_URL.trim()) }.getOrNull()
        val key = BuildConfig.SUPABASE_PUBLISHABLE_KEY.trim()
        val legacy = key.split('.').takeIf { it.size == 3 }?.let { segments ->
            runCatching {
                JSONObject(String(Base64.decode(segments[1], Base64.URL_SAFE), Charsets.UTF_8)).optString("role") == "anon"
            }.getOrDefault(false)
        } == true
        if (endpoint?.scheme != "https" || endpoint.host == null || endpoint.userInfo != null ||
            endpoint.query != null || endpoint.fragment != null || endpoint.path !in listOf("", "/") ||
            (!PUBLISHABLE_KEY.matches(key) && !legacy)
        ) {
            throw PlannerException(PlannerError.Configuration)
        }

        val connection = URI.create(endpoint.toString().trimEnd('/') + "/rest/v1/" + route).toURL().openConnection() as HttpsURLConnection
        try {
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 12_000
            connection.readTimeout = 20_000
            connection.requestMethod = method
            connection.setRequestProperty("Accept", "application/json")
            connection.setRequestProperty("apikey", key)
            if (legacy) connection.setRequestProperty("Authorization", "Bearer $key")
            if (group != null) connection.setRequestProperty("x-hangout-group", group)
            if (profile != null) {
                connection.setRequestProperty("x-hangout-profile-id", profile.id)
                connection.setRequestProperty("x-hangout-profile-key", profile.key)
            }
            if (prefer != null) connection.setRequestProperty("Prefer", prefer)
            if (body != null) {
                connection.setRequestProperty("Content-Type", "application/json")
                connection.doOutput = true
                val bytes = body.toString().toByteArray(Charsets.UTF_8)
                connection.setFixedLengthStreamingMode(bytes.size)
                connection.outputStream.use { it.write(bytes) }
            }

            val status = connection.responseCode
            if (status !in 200..299) {
                val error = connection.errorStream?.bufferedReader(Charsets.UTF_8)?.use { reader ->
                    runCatching { JSONObject(reader.readText()) }.getOrNull()
                }
                val code = error?.optString("code")
                if (ignoreDuplicate && code == "23505") return null
                throw PlannerException(when {
                    code == "P0001" && error?.optString("message") == "group_archived" -> PlannerError.GroupArchived
                    route == "rpc/register_profile" && code == "23505" -> PlannerError.UsernameTaken
                    route == "rpc/register_profile" && code == "22023" -> PlannerError.InvalidUsername
                    status == 401 || status == 403 -> PlannerError.PermissionDenied
                    status == 400 || status == 422 -> PlannerError.InvalidInput
                    else -> PlannerError.Server
                })
            }
            if (status == 204) return null
            val payload = connection.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            if (payload.isBlank()) return null
            return JSONTokener(payload).nextValue().takeUnless { it === JSONObject.NULL }
        } finally {
            connection.disconnect()
        }
    }

    private suspend fun <T> io(action: () -> T): T = withContext(Dispatchers.IO) {
        try {
            action()
        } catch (e: IOException) {
            throw PlannerException(PlannerError.Offline, e)
        } catch (e: JSONException) {
            throw PlannerException(PlannerError.Server, e)
        } catch (e: DateTimeParseException) {
            throw PlannerException(PlannerError.Server, e)
        }
    }

    private suspend fun <T> mutate(action: () -> T): T = mutations.withLock { io(action) }

    private fun requireProfile() = active ?: throw PlannerException(PlannerError.PermissionDenied)

    private fun remember(credentials: Credentials): Profile {
        writeCredentials(ACTIVE_PROFILE, credentials, removePending = true)
        active = credentials
        return credentials.profile
    }

    private fun randomKey(): String = buildString {
        val bytes = ByteArray(32).also(random::nextBytes)
        for (byte in bytes) {
            append(HEX[(byte.toInt() and 255) shr 4])
            append(HEX[byte.toInt() and 15])
        }
    }

    private fun readCredentials(slot: String): Credentials? = runCatching {
        val record = preferences.getString(slot, null) ?: return@runCatching null
        val parts = record.split(':', limit = 2)
        val iv = Base64.decode(parts[0], Base64.NO_WRAP)
        val encrypted = Base64.decode(parts[1], Base64.NO_WRAP)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, encryptionKey(), GCMParameterSpec(128, iv))
        val value = JSONObject(String(cipher.doFinal(encrypted), Charsets.UTF_8))
        Credentials(value.getString("id"), value.getString("username"), value.getString("key"))
            .takeIf { UUID_PATTERN.matches(it.id) && USERNAME.matches(it.username) && PROFILE_KEY.matches(it.key) }
    }.getOrNull()

    private fun writeCredentials(slot: String, credentials: Credentials, removePending: Boolean = false) {
        try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, encryptionKey())
            val value = json("id" to credentials.id, "username" to credentials.username, "key" to credentials.key)
            val encrypted = cipher.doFinal(value.toString().toByteArray(Charsets.UTF_8))
            val record = Base64.encodeToString(cipher.iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(encrypted, Base64.NO_WRAP)
            val edit = preferences.edit().putString(slot, record)
            if (removePending) edit.remove(PENDING_PROFILE)
            if (!edit.commit()) throw IOException()
        } catch (e: Exception) {
            throw PlannerException(PlannerError.Storage, e)
        }
    }

    private fun encryptionKey(): SecretKey = synchronized(KEY_LOCK) {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = store.getKey(KEY_ALIAS, null) as? SecretKey
        existing ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(
                KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setKeySize(256)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .build(),
            )
            generateKey()
        }
    }

    private companion object {
        val UUID_PATTERN = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", RegexOption.IGNORE_CASE)
        val USERNAME = Regex("[a-z0-9_.]{3,24}")
        val PROFILE_KEY = Regex("[0-9a-f]{64}")
        val PUBLISHABLE_KEY = Regex("sb_publishable_[a-zA-Z0-9_-]+")
        val COLORS = listOf(
            "#157f67", "#aa5537", "#5546a5", "#1c72a1", "#a83b68", "#788228",
            "#a3641b", "#3457a6", "#9946a1", "#297c79", "#ad4544", "#5f7454",
        )
        val KEY_LOCK = Any()
        const val KEY_ALIAS = "planner_profile_keystore"
        const val ACTIVE_PROFILE = "active"
        const val PENDING_PROFILE = "pending"
        const val HEX = "0123456789abcdef"

        fun validId(value: String): String {
            if (!UUID_PATTERN.matches(value)) throw PlannerException(PlannerError.InvalidInput)
            return value.lowercase(Locale.ROOT)
        }

        fun validDate(date: LocalDate): LocalDate {
            if (date.year !in 1..9999) throw PlannerException(PlannerError.InvalidInput)
            return date
        }

        fun requireText(value: String) = value.trim().ifEmpty { throw PlannerException(PlannerError.InvalidInput) }

        fun validatedEvent(input: EventInput): EventInput {
            if (input.start !in 0..1439 || input.end?.let { it !in (input.start + 1)..1440 } == true) {
                throw PlannerException(PlannerError.InvalidInput)
            }
            val mapLink = safeMapLink(input.mapLink)
            if (!input.mapLink.isNullOrBlank() && mapLink == null) throw PlannerException(PlannerError.InvalidInput)
            return input.copy(
                title = requireText(input.title),
                date = validDate(input.date),
                location = input.location.trim(),
                mapLink = mapLink,
                notes = input.notes.trim(),
            )
        }

        fun json(vararg properties: Pair<String, Any?>) = JSONObject().apply {
            for ((key, value) in properties) put(key, value ?: JSONObject.NULL)
        }

        fun formatTime(minutes: Int) = (minutes / 60).toString().padStart(2, '0') + ":" + (minutes % 60).toString().padStart(2, '0')

        fun readTime(raw: String): Int {
            if (!Regex("(?:[01][0-9]|2[0-3]):[0-5][0-9]|24:00").matches(raw)) throw PlannerException(PlannerError.Server)
            return raw.substring(0, 2).toInt() * 60 + raw.substring(3).toInt()
        }

        fun Any?.asObject() = this as? JSONObject ?: throw PlannerException(PlannerError.Server)
        fun Any?.asArray() = this as? JSONArray ?: throw PlannerException(PlannerError.Server)
        fun Any?.oneRecord(): JSONObject? {
            if (this == null) return null
            val rows = asArray()
            return if (rows.length() == 0) null else rows.getJSONObject(0)
        }
        fun JSONArray.records() = List(length()) { getJSONObject(it) }
        fun JSONArray.strings() = List(length()) { getString(it) }
        fun JSONArray.numbers() = List(length()) { getInt(it) }
        fun JSONObject.toBoard() = GroupBoard(
            getString("level"), getString("theme"), getBoolean("feed"), getBoolean("private_schedule"),
            getJSONArray("members").records().map { member ->
                BoardMember(member.getString("id"), member.nullable("free_until")?.let(::boardTime), member.getBoolean("recap"))
            },
            getJSONArray("items").records().map { item ->
                val details = item.getJSONObject("details")
                GroupItem(
                    item.getString("id"), item.getString("kind"), item.getString("title"), item.getString("owner_id"),
                    doneAt = item.nullable("done_at")?.let(::boardTime),
                    options = details.optJSONArray("options")?.strings().orEmpty(), voters = item.getInt("voters"),
                    mine = item.optJSONArray("mine")?.numbers(), counts = item.getJSONArray("counts").numbers(),
                    cost = details.optInt("cost", 1), mapLink = safeMapLink(details.nullable("map")),
                    photo = item.getBoolean("photo"), eventId = item.nullable("event_id"),
                    eventIds = details.optJSONArray("event_ids")?.strings().orEmpty(),
                    currency = details.nullable("currency"), amount = details.optLong("amount"),
                    people = details.optJSONArray("people")?.strings().orEmpty(),
                )
            },
        )
        fun JSONObject.nullable(key: String): String? = if (isNull(key)) null else getString(key)
        fun JSONObject.toProfile() = Profile(getString("id"), getString("username"))
        fun JSONObject.toGroup() = PlannerGroup(getString("id"), getString("name"), nullable("creator_profile_id"), nullable("archived_at"))
        fun JSONObject.toMember() = Member(getString("id"), getString("name"), getString("color"), nullable("profile_id"), nullable("username"))
        fun JSONObject.toEvent() = HangoutEvent(
            getString("id"), EventInput(
                getString("title"), LocalDate.parse(getString("date")), readTime(getString("start_time")),
                nullable("end_time")?.let(::readTime), getString("location"), nullable("map_link"), getString("notes"),
            ),
        )
    }
}
