package com.hangoutplanner.android

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedCard
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import java.time.LocalDate
import java.time.LocalDateTime
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.launch

private data class EditingEvent(val id: String?, val input: EventInput, val dirty: Boolean = false)

private val editingEventSaver = listSaver<EditingEvent?, String>(
    save = { editor ->
        editor?.let { (id, input, dirty) ->
            listOf(
                id.orEmpty(), input.title, input.date.toString(), input.start.toString(),
                input.end?.toString().orEmpty(), input.location, input.mapLink.orEmpty(),
                input.notes, dirty.toString(),
            )
        }.orEmpty()
    },
    restore = { values ->
        EditingEvent(
            values[0].ifEmpty { null },
            EventInput(
                values[1], LocalDate.parse(values[2]), values[3].toInt(), values[4].toIntOrNull(),
                values[5], values[6].ifEmpty { null }, values[7],
            ),
            values[8].toBoolean(),
        )
    },
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun EventsScreen(
    data: GroupData,
    member: Member?,
    lang: Lang,
    busy: Boolean,
    linkedEventId: String?,
    onShowAgenda: () -> Unit,
    onJoin: () -> Unit,
    draft: EventInput?,
    onConsumeDraft: () -> Unit,
    onSave: suspend (EventInput, String?) -> Unit,
    onDelete: suspend (String) -> Unit,
    onRsvp: suspend (String, Response) -> Unit,
) {
    val canEdit = member != null && data.group.archivedAt == null
    val scope = rememberCoroutineScope()
    var editor by rememberSaveable(data.group.id, stateSaver = editingEventSaver) {
        mutableStateOf<EditingEvent?>(null)
    }
    var showPast by rememberSaveable(data.group.id) { mutableStateOf(false) }
    var shareId by rememberSaveable(data.group.id) { mutableStateOf<String?>(null) }
    var deleteId by rememberSaveable(data.group.id) { mutableStateOf<String?>(null) }
    var pending by remember(data.group.id) { mutableStateOf(false) }
    var editorError by remember(data.group.id) { mutableStateOf<Exception?>(null) }
    var cardError by remember(data.group.id) { mutableStateOf<Pair<String, Exception>?>(null) }
    val working = busy || pending

    LaunchedEffect(draft, canEdit) {
        if (!canEdit) {
            editor = null
            deleteId = null
        }
        if (draft != null) {
            if (canEdit) {
                editor = EditingEvent(null, draft)
                editorError = null
            }
            onConsumeDraft()
        }
    }

    val now = LocalDateTime.now().withSecond(0).withNano(0)
    val today = now.toLocalDate()
    val (shared, upcoming, past) = remember(data.events, linkedEventId, now) {
        eventAgenda(data.events, linkedEventId, now)
    }
    val listState = rememberLazyListState()
    LaunchedEffect(linkedEventId) { if (linkedEventId != null) listState.scrollToItem(0) }
    val responses = remember(data.rsvps) { data.rsvps.groupBy { it.eventId } }

    fun newEvent(date: LocalDate, start: Int) {
        editorError = null
        editor = EditingEvent(null, EventInput("", date, start, null, "", null, ""))
    }

    fun action(eventId: String, block: suspend () -> Unit) {
        if (pending || busy || !canEdit) return
        pending = true
        cardError = null
        scope.launch {
            try {
                block()
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                cardError = eventId to error
            } finally {
                pending = false
            }
        }
    }

    val renderEvent: @Composable (HangoutEvent) -> Unit = { event ->
        val error = cardError?.takeIf { it.first == event.id }?.second
        EventCard(
            event, data.members, responses[event.id].orEmpty(), member?.id, lang,
            canEdit = canEdit, working = working, message = error?.let { errorText(it, lang) },
            onShare = { shareId = event.id },
            onEdit = {
                editorError = null
                editor = EditingEvent(event.id, event.input)
            },
            onDelete = { deleteId = event.id },
            onRsvp = { value -> action(event.id) { onRsvp(event.id, value) } },
        )
    }

    LazyColumn(
        state = listState,
        modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (linkedEventId != null && shared == null) {
            item {
                Text(
                    lang.text("Không tìm thấy cuộc hẹn được chia sẻ.", "The shared event is unavailable."),
                    Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        item {
            FlowRow(
                modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                itemVerticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    if (shared == null) lang.text("Lịch hẹn", "Agenda")
                    else lang.text("Cuộc hẹn được chia sẻ", "Shared event"),
                    modifier = Modifier.semantics { heading() },
                    style = MaterialTheme.typography.titleLarge,
                )
                if (shared == null && canEdit) {
                    Button(enabled = !working, onClick = { newEvent(today, 18 * 60) }) {
                        PlannerActionLabel(R.drawable.ic_add, lang.text("Tạo cuộc hẹn", "Create event"))
                    }
                }
            }
        }
        if (shared != null) {
            item { AgendaDate(shared.input.date, lang) }
            item(key = shared.id) { renderEvent(shared) }
            if (member == null && data.group.archivedAt == null) {
                item {
                    Button(enabled = !working, onClick = onJoin) {
                        PlannerActionLabel(R.drawable.ic_people, lang.text("Tham gia nhóm để phản hồi", "Join group to RSVP"))
                    }
                }
            }
            item {
                TextButton(enabled = !working, onClick = onShowAgenda) {
                    PlannerActionLabel(R.drawable.ic_calendar, lang.text("Xem tất cả cuộc hẹn", "Show all events"))
                }
            }
            return@LazyColumn
        }
        if (upcoming.isEmpty()) {
            item { Text(lang.text("Chưa có cuộc hẹn sắp tới.", "No upcoming events.")) }
        }
        for ((date, day) in upcoming) {
            item(key = "day-$date") { AgendaDate(date, lang) }
            items(day, key = { it.id }) { renderEvent(it) }
            val next = nextStopStart(day)
            if (canEdit && next != null) {
                item(key = "add-$date") {
                    TextButton(enabled = !working, onClick = { newEvent(date, next) }) {
                        PlannerActionLabel(R.drawable.ic_add, lang.text("Thêm điểm hẹn", "Add next stop") + " · " + formatTime(next))
                    }
                }
            }
        }
        if (past.isNotEmpty()) {
            val count = past.values.sumOf { it.size }
            item {
                TextButton(onClick = { showPast = !showPast }) {
                    Text(
                        if (showPast) lang.text("Ẩn cuộc hẹn đã qua", "Hide past events")
                        else lang.text("Cuộc hẹn đã qua ($count)", "Past events ($count)"),
                    )
                }
            }
            if (showPast) for ((date, day) in past) {
                item(key = "past-$date") { AgendaDate(date, lang) }
                items(day, key = { it.id }) { renderEvent(it) }
            }
        }
    }

    data.events.firstOrNull { it.id == shareId }?.let { sharedEvent ->
        EventShareDialog(data.group.id, sharedEvent, lang) { shareId = null }
    }

    val target = data.events.firstOrNull { it.id == deleteId }
    if (canEdit && target != null) {
        AlertDialog(
            onDismissRequest = { if (!working) deleteId = null },
            title = { Text(lang.text("Xóa cuộc hẹn?", "Delete event?")) },
            text = { Text(target.input.title) },
            confirmButton = {
                TextButton(enabled = !working, onClick = {
                    action(target.id) {
                        try {
                            onDelete(target.id)
                        } finally {
                            deleteId = null
                        }
                    }
                }) { Text(lang.text("Xóa", "Delete"), color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = {
                TextButton(enabled = !working, onClick = { deleteId = null }) {
                    Text(lang.text("Hủy", "Cancel"))
                }
            },
        )
    }

    editor?.takeIf { canEdit }?.let { current ->
        EventEditorDialog(
            current, lang, working,
            places = remember(data.events, current.id, now) { groupPlaces(data.events, current.id, now) },
            message = editorError?.let { errorText(it, lang) },
            onChange = { input ->
                if (!working && input != current.input) {
                    editor = current.copy(input = input, dirty = true)
                    editorError = null
                }
            },
            onClose = { editor = null },
            onSubmit = { input ->
                if (!pending && !busy) {
                    pending = true
                    editorError = null
                    scope.launch {
                        try {
                            onSave(input, current.id)
                            editor = null
                        } catch (error: CancellationException) {
                            throw error
                        } catch (error: Exception) {
                            editorError = error
                        } finally {
                            pending = false
                        }
                    }
                }
            },
        )
    }
}

@Composable
private fun AgendaDate(date: LocalDate, lang: Lang) {
    Row(
        modifier = Modifier.fillMaxWidth().semantics { heading() },
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val accent = MaterialTheme.colorScheme.primary
        PlannerIcon(R.drawable.ic_calendar, modifier = Modifier.size(18.dp), tint = accent)
        Text(formatDate(date, lang), color = accent, style = MaterialTheme.typography.titleSmall)
        HorizontalDivider(Modifier.weight(1f))
    }
}

@Composable
private fun EventCard(
    event: HangoutEvent,
    members: List<Member>,
    rsvps: List<Rsvp>,
    myId: String?,
    lang: Lang,
    canEdit: Boolean,
    working: Boolean,
    message: String?,
    onShare: () -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
    onRsvp: (Response) -> Unit,
) {
    val context = LocalContext.current
    val input = event.input
    val mapUri = remember(input.mapLink) { input.mapLink?.let(::eventMapUri) }
    var mapError by remember(mapUri) { mutableStateOf(false) }
    var actionsOpen by remember { mutableStateOf(false) }
    val byMember = remember(rsvps) { rsvps.associate { it.memberId to it.response } }
    OutlinedCard(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    EventDetail(R.drawable.ic_clock, input.timeLabel())
                    Text(input.title, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium)
                }
                IconButton(onClick = onShare) {
                    PlannerIcon(R.drawable.ic_share, lang.text("Chia sẻ ${input.title}", "Share ${input.title}"))
                }
                if (canEdit) {
                    Box {
                        IconButton(onClick = { actionsOpen = true }, enabled = !working) {
                            PlannerIcon(R.drawable.ic_more, lang.text("Tùy chọn cho ${input.title}", "Options for ${input.title}"))
                        }
                        DropdownMenu(expanded = actionsOpen, onDismissRequest = { actionsOpen = false }) {
                            DropdownMenuItem(
                                text = { Text(lang.text("Chỉnh sửa", "Edit")) },
                                leadingIcon = { PlannerIcon(R.drawable.ic_edit) },
                                onClick = { actionsOpen = false; onEdit() },
                            )
                            DropdownMenuItem(
                                text = { Text(lang.text("Xóa", "Delete"), color = MaterialTheme.colorScheme.error) },
                                leadingIcon = { PlannerIcon(R.drawable.ic_delete, tint = MaterialTheme.colorScheme.error) },
                                onClick = { actionsOpen = false; onDelete() },
                            )
                        }
                    }
                }
            }
            if (mapUri == null && input.location.isNotBlank()) EventDetail(R.drawable.ic_pin, input.location)
            if (mapUri != null) {
                val openMap = lang.text("Mở bản đồ", "Open map")
                TextButton(
                    modifier = Modifier.semantics { contentDescription = "$openMap ${input.location}" },
                    contentPadding = PaddingValues(0.dp),
                    onClick = {
                        try {
                            context.startActivity(Intent(Intent.ACTION_VIEW, mapUri))
                            mapError = false
                        } catch (_: ActivityNotFoundException) {
                            mapError = true
                        } catch (_: SecurityException) {
                            mapError = true
                        }
                    },
                ) {
                    PlannerActionLabel(R.drawable.ic_pin, input.location.ifBlank { openMap })
                }
            }
            if (mapError) EventError(lang.text("Không thể mở bản đồ trên thiết bị này.", "This device could not open the map."))
            if (input.notes.isNotBlank()) Text(input.notes, style = MaterialTheme.typography.bodyMedium)
            HorizontalDivider()
            Text(lang.text("Phản hồi tham gia", "RSVPs"), style = MaterialTheme.typography.titleSmall)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (response in Response.entries) {
                    val count = members.count { byMember[it.id] == response }
                    val label = "${response.label(lang)} ($count)"
                    if (canEdit) {
                        val selected = byMember[myId] == response
                        val (icon, status) = when (response) {
                            Response.Going -> R.drawable.ic_check to Status.Free
                            Response.Maybe -> R.drawable.ic_help to Status.Unsure
                            Response.Cant -> R.drawable.ic_close to Status.Busy
                        }
                        val colors = MaterialTheme.colorScheme
                        val accent = plannerStatusColor(status)
                        Surface(
                            selected = selected, enabled = !working, onClick = { onRsvp(response) },
                            modifier = Modifier.weight(1f),
                            shape = MaterialTheme.shapes.medium,
                            color = if (selected) accent.copy(alpha = 0.12f) else colors.surface,
                            contentColor = if (selected) accent else colors.onSurfaceVariant,
                            border = BorderStroke(1.dp, if (selected) accent else colors.outlineVariant),
                        ) {
                            Column(
                                Modifier.heightIn(min = 48.dp).padding(horizontal = 3.dp, vertical = 6.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterVertically),
                            ) {
                                PlannerIcon(icon, modifier = Modifier.size(16.dp))
                                Text(label, style = MaterialTheme.typography.labelMedium, textAlign = TextAlign.Center)
                            }
                        }
                    } else {
                        Text(label, modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }
            for (response in Response.entries) {
                val respondents = members.filter { byMember[it.id] == response }
                if (respondents.isNotEmpty()) {
                    Text(
                        "${response.label(lang)} · " + respondents.joinToString(", ") {
                            it.name + (it.username?.let { username -> " (@$username)" } ?: "")
                        },
                        style = MaterialTheme.typography.bodyMedium,
                    )
                }
            }
            message?.let { EventError(it) }
        }
    }
}

@Composable
private fun EventShareDialog(groupId: String, event: HangoutEvent, lang: Lang, onClose: () -> Unit) {
    val context = LocalContext.current
    var copied by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf(false) }
    val title = lang.text("Chia sẻ cuộc hẹn", "Share event")
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(title) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(event.input.title, style = MaterialTheme.typography.titleMedium)
                Text(lang.text(
                    "Ai có liên kết này cũng có thể xem cả nhóm và tham gia khi nhóm đang hoạt động.",
                    "Anyone with this link can see the whole group and join while it’s active.",
                ))
                if (error) EventError(lang.text("Không thể chia sẻ. Hãy thử sao chép liên kết.", "Could not share. Try copying the link."))
            }
        },
        confirmButton = {
            Button(onClick = {
                val send = Intent(Intent.ACTION_SEND).setType("text/plain")
                    .putExtra(Intent.EXTRA_TEXT, eventInviteText(groupId, event, lang))
                try {
                    context.startActivity(Intent.createChooser(send, title))
                    onClose()
                } catch (_: ActivityNotFoundException) {
                    error = true
                } catch (_: SecurityException) {
                    error = true
                }
            }) { PlannerActionLabel(R.drawable.ic_share, lang.text("Chia sẻ", "Share")) }
        },
        dismissButton = {
            TextButton(onClick = {
                val link = ClipData.newPlainText(title, inviteLink(groupId, event.id))
                context.getSystemService(ClipboardManager::class.java).setPrimaryClip(link)
                copied = true
                error = false
            }) {
                Text(
                    if (copied) lang.text("Đã sao chép", "Link copied") else lang.text("Sao chép liên kết", "Copy link"),
                    Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                )
            }
        },
    )
}

@Composable
private fun EventDetail(icon: Int, label: String) {
    CompositionLocalProvider(LocalContentColor provides MaterialTheme.colorScheme.onSurfaceVariant) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            PlannerIcon(icon, modifier = Modifier.size(16.dp))
            Text(label, style = MaterialTheme.typography.bodyMedium)
        }
    }
}

@Composable
private fun EventEditorDialog(
    current: EditingEvent,
    lang: Lang,
    working: Boolean,
    places: List<GroupPlace>,
    message: String?,
    onChange: (EventInput) -> Unit,
    onClose: () -> Unit,
    onSubmit: (EventInput) -> Unit,
) {
    val input = current.input
    var submitted by rememberSaveable { mutableStateOf(false) }
    var discard by rememberSaveable { mutableStateOf(false) }
    val mapLink = input.mapLink.orEmpty().trim()
    val mapUri = remember(mapLink) { eventMapUri(mapLink) }
    val invalidTitle = input.title.isBlank()
    val invalidDate = input.date.year !in 1..9999
    val invalidStart = input.start !in 0 until 1440
    val end = input.end
    val invalidEnd = end != null && (end !in 1..1440 || end <= input.start)
    val invalidMap = mapLink.isNotEmpty() && mapUri == null
    val invalid = invalidTitle || invalidDate || invalidStart || invalidEnd || invalidMap

    fun dismiss() {
        if (!working) {
            if (current.dirty) discard = true else onClose()
        }
    }

    Dialog(
        onDismissRequest = ::dismiss,
        properties = DialogProperties(dismissOnClickOutside = false, usePlatformDefaultWidth = false),
    ) {
        Surface(Modifier.fillMaxSize()) {
            Box(Modifier.fillMaxSize().imePadding(), contentAlignment = Alignment.TopCenter) {
                Column(Modifier.widthIn(max = 600.dp).fillMaxSize()) {
                    Row(
                        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            if (current.id == null) lang.text("Cuộc hẹn mới", "New event")
                            else lang.text("Chỉnh sửa cuộc hẹn", "Edit event"),
                            Modifier.weight(1f).semantics { heading() },
                            style = MaterialTheme.typography.titleLarge,
                        )
                        TextButton(enabled = !working, onClick = ::dismiss) { Text(lang.text("Hủy", "Cancel")) }
                    }
                    Column(
                        modifier = Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        OutlinedTextField(
                            value = input.title, onValueChange = { onChange(input.copy(title = it)) },
                            modifier = Modifier.fillMaxWidth(), label = { Text(lang.text("Tên cuộc hẹn", "Event name")) },
                            singleLine = true, enabled = !working, isError = submitted && invalidTitle,
                        )
                        if (submitted && invalidTitle) EventError(lang.text("Nhập tên cuộc hẹn.", "Enter an event name."))
                        DateField(input.date, lang.text("Ngày", "Date"), lang) { onChange(input.copy(date = it)) }
                        if (submitted && invalidDate) EventError(lang.text("Chọn ngày hợp lệ.", "Choose a valid date."))
                        TimePicker(input.start, lang.text("Giờ bắt đầu", "Start time"), { time ->
                            if (time != null) onChange(input.copy(start = time))
                        }, quarterHours = false)
                        if (submitted && invalidStart) EventError(lang.text("Chọn giờ bắt đầu.", "Choose a start time."))
                        TimePicker(
                            input.end, lang.text("Giờ kết thúc (không bắt buộc)", "End time (optional)"),
                            { onChange(input.copy(end = it)) }, allowEmpty = true, allowEndOfDay = true,
                            quarterHours = false,
                        )
                        if (submitted && invalidEnd) EventError(lang.text("Giờ kết thúc phải sau giờ bắt đầu.", "The end time must be after the start time."))
                        if (places.isNotEmpty()) {
                            var expanded by remember { mutableStateOf(false) }
                            Box {
                                TextButton(onClick = { expanded = true }, enabled = !working) {
                                    PlannerActionLabel(R.drawable.ic_pin, lang.text("Địa điểm của nhóm", "Places from this group"))
                                }
                                DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
                                    places.forEach { place ->
                                        DropdownMenuItem(
                                            text = { Text(place.name) },
                                            trailingIcon = if (place.mapLink != null) {
                                                { PlannerIcon(R.drawable.ic_link, lang.text("Có bản đồ", "Includes map")) }
                                            } else null,
                                            onClick = {
                                                expanded = false
                                                onChange(input.copy(location = place.name, mapLink = place.mapLink))
                                            },
                                        )
                                    }
                                }
                            }
                        }
                        OutlinedTextField(
                            value = input.location, onValueChange = { onChange(input.copy(location = it)) },
                            modifier = Modifier.fillMaxWidth(), label = { Text(lang.text("Địa điểm", "Location")) },
                            singleLine = true, enabled = !working,
                        )
                        OutlinedTextField(
                            value = input.mapLink.orEmpty(), onValueChange = { onChange(input.copy(mapLink = it)) },
                            modifier = Modifier.fillMaxWidth(), label = { Text(lang.text("Liên kết bản đồ", "Map link")) },
                            singleLine = true, enabled = !working, isError = submitted && invalidMap,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                        )
                        if (submitted && invalidMap) EventError(lang.text("Nhập liên kết bản đồ http:// hoặc https:// hợp lệ.", "Enter a valid http:// or https:// map link."))
                        OutlinedTextField(
                            value = input.notes, onValueChange = { onChange(input.copy(notes = it)) },
                            modifier = Modifier.fillMaxWidth(), label = { Text(lang.text("Ghi chú", "Notes")) },
                            minLines = 2, maxLines = 6, enabled = !working,
                        )
                    }
                    HorizontalDivider()
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (submitted && invalid) {
                            EventError(lang.text("Kiểm tra thông tin cuộc hẹn.", "Check the event details."))
                        }
                        message?.let { EventError(it) }
                        Button(
                            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                            enabled = !working,
                            onClick = {
                                submitted = true
                                if (!invalid) {
                                    onSubmit(input.copy(
                                        title = input.title.trim(), location = input.location.trim(),
                                        mapLink = mapUri?.toString(), notes = input.notes.trim(),
                                    ))
                                }
                            },
                        ) { Text(if (working) lang.text("Đang lưu…", "Saving…") else lang.text("Lưu cuộc hẹn", "Save event")) }
                    }
                }
            }
        }
    }
    if (discard) {
        AlertDialog(
            onDismissRequest = { discard = false },
            title = { Text(lang.text("Bỏ thay đổi?", "Discard changes?")) },
            confirmButton = { TextButton(onClick = onClose) { Text(lang.text("Bỏ thay đổi", "Discard")) } },
            dismissButton = { TextButton(onClick = { discard = false }) { Text(lang.text("Tiếp tục chỉnh sửa", "Keep editing")) } },
        )
    }
}

@Composable
private fun EventError(message: String) {
    Text(
        message, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium,
    )
}

private fun Response.label(lang: Lang): String = when (this) {
    Response.Going -> lang.text("Sẽ đến", "Going")
    Response.Maybe -> lang.text("Có thể", "Maybe")
    Response.Cant -> lang.text("Không thể", "Can't go")
}

private fun eventMapUri(value: String): Uri? = safeMapLink(value)?.let { Uri.parse(it).normalizeScheme() }
