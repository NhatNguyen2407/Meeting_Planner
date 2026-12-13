package com.hangoutplanner.android

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.net.Uri
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Paint
import android.graphics.Typeface
import android.media.ExifInterface
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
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
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilledTonalButton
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
import androidx.compose.ui.graphics.asImageBitmap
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
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.text.NumberFormat
import java.util.Currency
import java.util.UUID
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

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
        val declined = responses[event.id].orEmpty().count { it.response == Response.Cant }
        val reschedule = canEdit && declined >= ((data.members.size + 1) / 2).coerceIn(1, 2) &&
            (event.input.date > today || event.input.date == today && event.input.start > now.hour * 60 + now.minute)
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
        if (reschedule) {
            val input = event.input
            val slots = remember(data.availability, data.events, input, now) {
                suggestSlots(data.availability, input.end?.minus(input.start) ?: 60, now, data.events, input.start)
            }
            Surface(color = MaterialTheme.colorScheme.surfaceContainerLow, shape = MaterialTheme.shapes.medium) {
                Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(lang.text("Thử đổi giờ?", "Rain check?"), style = MaterialTheme.typography.titleMedium)
                    ToolNote(if (slots.isEmpty()) lang.text("Chưa có giờ thay thế trong 30 ngày tới.", "No other available time in the next 30 days.")
                        else lang.text("Xem lại giờ trước khi lưu. Vẫn giữ phản hồi hiện tại.", "Review before saving. Existing RSVPs will be kept."))
                    slots.forEach { slot ->
                        FilledTonalButton(enabled = !working, onClick = {
                            editorError = null
                            editor = EditingEvent(event.id, input.copy(date = slot.date, start = slot.range.start, end = slot.range.end))
                        }) {
                            Text(formatDate(slot.date, lang) + " · " + formatTime(slot.range.start) + "–" + formatTime(slot.range.end) +
                                " · " + slot.count + lang.text(" rảnh", " free"))
                        }
                    }
                }
            }
        }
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

private val stopSaver = listSaver<List<HangoutEvent>, String>(
    save = { stops -> stops.flatMap { (id, e) ->
        listOf(id, e.title, e.date.toString(), e.start.toString(), e.end.toString(), e.location, e.mapLink.orEmpty())
    } },
    restore = { fields -> fields.chunked(7).map { s ->
        HangoutEvent(s[0], EventInput(s[1], LocalDate.parse(s[2]), s[3].toInt(), s[4].toInt(), s[5], s[6].ifEmpty { null }, ""))
    } },
)

private fun HangoutEvent.batchPayload(): JSONObject = JSONObject(mapOf(
    "id" to id, "title" to input.title.trim(), "date" to input.date.toString(), "start_time" to formatTime(input.start),
    "end_time" to input.end?.let(::formatTime), "location" to input.location.trim(), "map_link" to input.mapLink,
    "notes" to input.notes,
))

internal fun LazyListScope.plans(state: ToolState, trip: Boolean) {
    val kind = if (trip) "trip" else "series"
    val lang = state.lang
    val unlocked = if (trip) state.board.travel else state.board.full
    if (!unlocked) item {
        ToolNote(lang.text("Cần nâng cấp để tạo lịch mới. Bạn vẫn xem được lịch đã lưu.",
            "An upgrade is required for new plans. Saved plans remain available."))
    }
    if (state.active && unlocked) item(key = "planner") { PlanDraft(state, trip, kind) }
    val indexed = state.data.events.associateBy { it.id }
    items(state.board.items.filter { it.kind == kind }, key = { it.id }) { item ->
        val events = item.eventIds.mapNotNull { indexed[it] }.sortedWith(compareBy({ it.input.date }, { it.input.start }))
        var expanded by rememberSaveable { mutableStateOf(false) }
        ToolCard {
            TextButton(onClick = { expanded = !expanded }) {
                Text(item.title + " · " + events.size, style = MaterialTheme.typography.titleMedium)
            }
            if (expanded) {
                events.forEach { (_, e) -> Text(formatDate(e.date, lang) + " · " + e.timeLabel() + " · " + e.title) }
                FilledTonalButton(onClick = { state.model.selectTab(GroupTab.Events) }) {
                    Text(lang.text("Xem lịch hẹn", "Open agenda"))
                }
            }
        }
    }
}

@Composable
private fun PlanDraft(state: ToolState, trip: Boolean, kind: String) {
    val lang = state.lang
    val today = LocalDate.now()
    var title by rememberSaveable { mutableStateOf("") }
    var first by rememberSaveable { mutableStateOf(today.plusDays(1).toString()) }
    var count by rememberSaveable { mutableStateOf(if (trip) 2 else 4) }
    var perDay by rememberSaveable { mutableStateOf(2) }
    var frequency by rememberSaveable { mutableStateOf(Frequency.Weekly) }
    var start by rememberSaveable { mutableStateOf(1080) }
    var location by rememberSaveable { mutableStateOf("") }
    var confirm by rememberSaveable { mutableStateOf(false) }
    var batchId by rememberSaveable { mutableStateOf("") }
    var stops by rememberSaveable(stateSaver = stopSaver) { mutableStateOf(emptyList<HangoutEvent>()) }
    val date = LocalDate.parse(first)
    val label = if (trip) lang.text("Số ngày", "Days") else lang.text("Số lần", "Occurrences")
    if (stops.isEmpty()) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            ToolInput(if (trip) lang.text("Tên chuyến đi", "Trip name") else lang.text("Tên cuộc hẹn", "Event name"), title) { title = it }
            DateField(date, lang.text("Ngày bắt đầu", "First date"), lang) { first = it.toString() }
            if (date < today) ToolNote(lang.text("Chọn hôm nay hoặc ngày sau.", "Choose today or a later date."))
            OverviewMenu(count, (2..if (trip) 7 else 12).map { it to "$label · $it" }, label) { count = it }
            if (trip) {
                val stopsLabel = lang.text("Số điểm mỗi ngày", "Stops per day")
                OverviewMenu(perDay, (1..3).map { it to "$stopsLabel · $it" }, stopsLabel) { perDay = it }
                ToolNote(lang.text("Ưu tiên nơi chưa đến, sau đó thêm gợi ý. Bạn có thể sửa từng điểm trước khi lưu.",
                    "Unvisited places come first, then suggested activities. Edit each stop before saving."))
            } else {
                OverviewMenu(frequency, listOf(
                    Frequency.Weekly to lang.text("Hằng tuần", "Weekly"),
                    Frequency.Fortnightly to lang.text("Hai tuần một lần", "Every two weeks"),
                    Frequency.Monthly to lang.text("Hằng tháng", "Monthly")
                ), lang.text("Lặp lại", "Repeat")) { frequency = it }
                TimePicker(start, lang.text("Giờ bắt đầu", "Start time"), { if (it != null) start = it }, quarterHours = false)
                ToolInput(lang.text("Địa điểm", "Location"), location, 200) { location = it }
            }
            Button(enabled = !state.busy && title.isNotBlank() && date >= today, onClick = {
                val days = if (trip) List(count) { date.plusDays(it.toLong()) } else recurrence(date, frequency, count)
                val places = state.board.wishlist
                val ideas = listOf(lang.text("Khám phá khu phố", "Explore the neighborhood"),
                    lang.text("Nghỉ uống cà phê", "Coffee break"), lang.text("Ăn tối cùng nhau", "Dinner together"))
                val starts = listOf(600, 840, 1080)
                stops = days.flatMapIndexed { day, whenDay ->
                    List(if (trip) perDay else 1) { i ->
                        val place = if (trip) places.getOrNull(day * perDay + i) else null
                        val time = if (trip) starts[i] else start
                        HangoutEvent(UUID.randomUUID().toString(), EventInput(
                            if (trip) place?.title ?: ideas[i] else title.trim(), whenDay, time, minOf(time + 60, 1440),
                            if (trip) place?.title.orEmpty() else location.trim(), place?.mapLink, ""
                        ))
                    }
                }
                confirm = false
                batchId = UUID.randomUUID().toString()
            }) {
                Text(if (trip) lang.text("Tạo lịch trình nháp", "Generate itinerary") else lang.text("Xem các ngày", "Preview dates"))
            }
        }
        return
    }
    fun edit(stop: HangoutEvent, changed: EventInput) {
        confirm = false
        stops = stops.map { if (it.id == stop.id) stop.copy(input = changed) else it }
    }
    val invalid = stops.any { (_, e) -> e.title.isBlank() || e.start >= (e.end ?: 0) || e.date < today }
    val conflicts = remember(stops, state.data.events) {
        stops.any { a -> state.data.events.any { a.input.conflictsWith(it.input) } ||
            stops.any { b -> a.id != b.id && a.input.conflictsWith(b.input) } }
    }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(title.trim(), style = MaterialTheme.typography.titleMedium)
        stops.forEachIndexed { i, stop ->
            val e = stop.input
            androidx.compose.runtime.key(stop.id) {
                ToolCard {
                    Text(formatDate(e.date, lang), style = MaterialTheme.typography.titleMedium)
                    ToolInput(lang.text("Hoạt động ", "Activity ") + (i + 1), e.title) { edit(stop, e.copy(title = it)) }
                    TimePicker(e.start, lang.text("Bắt đầu", "Start"), { if (it != null) edit(stop, e.copy(start = it)) }, quarterHours = false)
                    TimePicker(e.end, lang.text("Kết thúc", "Finish"), { if (it != null) edit(stop, e.copy(end = it)) },
                        allowEndOfDay = true, quarterHours = false)
                    if (trip) ToolInput(lang.text("Địa điểm", "Location"), e.location, 200) { edit(stop, e.copy(location = it, mapLink = null)) }
                    if (stops.size > 2) TextButton(enabled = !state.busy, onClick = {
                        stops = stops.filterNot { it.id == stop.id }; confirm = false
                    }) { Text(lang.text("Bỏ lần này", "Skip this stop")) }
                }
            }
        }
        if (invalid) EventError(lang.text("Kiểm tra ngày, tên và giờ kết thúc.", "Check dates, names and end times."))
        if (conflicts) EventError(lang.text("Trùng lịch. Sửa giờ hoặc xác nhận để lưu.", "Times overlap. Adjust your stops or confirm to continue."))
        Button(enabled = !invalid && !state.busy, onClick = {
            if (conflicts && !confirm) confirm = true
            else state.send("add", "id" to batchId, "kind" to kind, "title" to title.trim(), "events" to stops.map { it.batchPayload() }) {
                state.model.selectTab(GroupTab.Events)
            }
        }) {
            Text(if (conflicts && confirm) lang.text("Vẫn lưu", "Save anyway") else lang.text("Lưu vào lịch nhóm", "Add to agenda"))
        }
        TextButton(enabled = !state.busy, onClick = { stops = emptyList() }) { Text(lang.text("Quay lại", "Back")) }
    }
}

internal fun LazyListScope.expenses(state: ToolState) {
    val lang = state.lang
    val bills = state.board.items.filter { it.kind == "expense" }
    val units = listOf("VND", "USD")
    fun money(amount: Long, unit: String): String {
        val fmt = NumberFormat.getCurrencyInstance(lang.locale)
        fmt.currency = Currency.getInstance(unit)
        fmt.minimumFractionDigits = if (unit == "USD") 2 else 0
        fmt.maximumFractionDigits = fmt.minimumFractionDigits
        return fmt.format(if (unit == "USD") amount.toBigDecimal().movePointLeft(2) else amount)
    }
    if (!state.board.travel) item { ToolNote(lang.text("Cần nâng cấp để ghi chi phí mới.", "An upgrade is required to add expenses.")) }
    else if (state.active) item(key = "bill") {
        var title by rememberSaveable { mutableStateOf("") }
        var value by rememberSaveable { mutableStateOf("") }
        var currency by rememberSaveable { mutableStateOf(if (lang == Lang.Vi) "VND" else "USD") }
        var excluded by rememberSaveable { mutableStateOf(listOf<String>()) }
        val people = state.data.members.map { it.id }.filterNot { it in excluded }
        val amount = minorAmount(value, currency)
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            ToolInput(lang.text("Khoản tôi đã trả", "What I paid for"), title) { title = it }
            OverviewMenu(currency, units.map { it to it }, lang.text("Tiền tệ", "Currency")) { currency = it; value = "" }
            OutlinedTextField(value, { if (it.length <= 16) value = it }, modifier = Modifier.fillMaxWidth(), singleLine = true,
                label = { Text(lang.text("Tổng tiền", "Total")) },
                keyboardOptions = KeyboardOptions(keyboardType = if (currency == "USD") KeyboardType.Decimal else KeyboardType.Number))
            if (value.isNotEmpty() && amount == null) ToolNote(lang.text("Nhập số tiền dương, không phân cách hàng nghìn.", "Use a positive amount without thousands separators."))
            Text(lang.text("Chia đều cho", "Split equally among"), style = MaterialTheme.typography.titleSmall)
            state.data.members.forEach { member ->
                ToggleChoice(member.name + (member.username?.let { " @$it" } ?: ""), member.id in people, !state.busy) { checked ->
                    excluded = if (checked) excluded - member.id else excluded + member.id
                }
            }
            Button(enabled = title.isNotBlank() && amount != null && people.size in 1..100 && !state.busy, onClick = {
                state.send("add", "kind" to "expense", "title" to title.trim(), "people" to people,
                    "currency" to currency, "amount" to amount) { title = ""; value = "" }
            }) { Text(lang.text("Ghi chi phí", "Add expense")) }
        }
    }
    if (bills.isNotEmpty()) item(key = "settle") {
        val payments = remember(bills) { units.flatMap { unit -> settle(bills, unit).map { it to unit } } }
        ToolCard {
            Text(lang.text("Gợi ý hoàn tiền", "Suggested repayments"), style = MaterialTheme.typography.titleMedium)
            if (payments.isEmpty()) Text(lang.text("Đã cân bằng", "All settled"))
            payments.forEach { (payment, unit) ->
                Text(state.name(payment.from) + lang.text(" trả ", " pays ") + state.name(payment.to) + " · " + money(payment.amount, unit))
            }
            ToolNote(lang.text("Chỉ tính toán, không chuyển tiền.", "These are suggestions. No money is transferred."))
        }
    }
    items(bills, key = { it.id }) { bill ->
        ToolCard {
            Text(bill.title + " · " + money(bill.amount, bill.currency ?: "VND"), style = MaterialTheme.typography.titleMedium)
            Text(state.name(bill.ownerId) + lang.text(" đã trả", " paid"))
            ToolNote(bill.people.joinToString(", ") { state.name(it) })
            RemoveItem(state, bill)
        }
    }
}

private fun decodePhoto(bytes: ByteArray): Bitmap {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    require(bounds.outWidth > 0 && bounds.outHeight > 0 &&
        bounds.outMimeType in listOf("image/jpeg", "image/png", "image/webp"))
    val options = BitmapFactory.Options().apply {
        while (maxOf(bounds.outWidth, bounds.outHeight) / inSampleSize.coerceAtLeast(1) > 1500)
            inSampleSize = inSampleSize.coerceAtLeast(1) * 2
    }
    return requireNotNull(BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options))
}

// Re-encode an explicitly chosen image. The shared JPEG contains no EXIF or location metadata.
private fun thumbnail(stream: InputStream): ByteArray {
    val raw = ByteArrayOutputStream()
    val buffer = ByteArray(16384)
    while (true) {
        val n = stream.read(buffer)
        if (n < 0) break
        require(raw.size() + n <= 16_000_000)
        raw.write(buffer, 0, n)
    }
    val bytes = raw.toByteArray()
    val bitmap = decodePhoto(bytes)
    val orientation = runCatching {
        ExifInterface(bytes.inputStream()).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
    }.getOrDefault(ExifInterface.ORIENTATION_NORMAL)
    val matrix = android.graphics.Matrix().apply {
        when (orientation) {
            ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> setScale(-1f, 1f)
            ExifInterface.ORIENTATION_ROTATE_180 -> setRotate(180f)
            ExifInterface.ORIENTATION_FLIP_VERTICAL -> setScale(1f, -1f)
            ExifInterface.ORIENTATION_TRANSPOSE -> { setRotate(90f); postScale(-1f, 1f) }
            ExifInterface.ORIENTATION_ROTATE_90 -> setRotate(90f)
            ExifInterface.ORIENTATION_TRANSVERSE -> { setRotate(-90f); postScale(-1f, 1f) }
            ExifInterface.ORIENTATION_ROTATE_270 -> setRotate(-90f)
        }
    }
    val image = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
    for (edge in listOf(850, 650, 480, 320)) {
        val scale = minOf(1f, edge.toFloat() / maxOf(image.width, image.height))
        val small = Bitmap.createScaledBitmap(image, maxOf(1, (image.width * scale).toInt()), maxOf(1, (image.height * scale).toInt()), true)
        val out = ByteArrayOutputStream()
        if (small.compress(Bitmap.CompressFormat.JPEG, 78, out) && out.size() <= 150_000) return out.toByteArray()
    }
    throw IllegalArgumentException("Photo too large")
}

internal fun LazyListScope.memories(state: ToolState) {
    val lang = state.lang
    val past = eventAgenda(state.data.events, null, LocalDateTime.now()).past.values.flatten()
    val limit = if (state.board.full) 100 else 10
    val memories = state.board.items.filter { it.kind == "memory" }
    val events = state.data.events.associateBy { it.id }
    if (state.active && past.isNotEmpty() && memories.size < limit) item(key = "memory") { MemoryDraft(state, past) }
    item(key = "quota") {
        ToolNote(if (past.isEmpty()) lang.text("Bạn có thể thêm ảnh sau cuộc hẹn đầu tiên.", "Add a photo after your first hangout.")
            else memories.size.toString() + " / $limit " + lang.text("kỷ niệm", "memories"))
    }
    items(memories, key = { it.id }) { entry ->
        ToolCard {
            events[entry.eventId]?.input?.let { event ->
                ToolNote(formatDate(event.date, lang) + " · " + event.title)
            }
            Text(entry.title, style = MaterialTheme.typography.titleMedium)
            ToolNote(state.name(entry.ownerId))
            if (entry.photo) MemoryPhoto(state, entry)
            RemoveItem(state, entry)
        }
    }
}

@Composable
private fun MemoryDraft(state: ToolState, past: List<HangoutEvent>) {
    val lang = state.lang
    val scope = rememberCoroutineScope()
    val resolver = LocalContext.current.contentResolver
    var selected by rememberSaveable { mutableStateOf(past.first().id) }
    val event = past.firstOrNull { it.id == selected } ?: past.first()
    var caption by rememberSaveable { mutableStateOf("") }
    var photo by remember { mutableStateOf<ByteArray?>(null) }
    var preview by remember { mutableStateOf<Bitmap?>(null) }
    var loading by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) scope.launch {
            loading = true
            failed = false
            photo = null
            preview = null
            try {
                val (jpeg, display) = withContext(Dispatchers.IO) {
                    val jpeg = requireNotNull(resolver.openInputStream(uri)).use(::thumbnail)
                    jpeg to decodePhoto(jpeg)
                }
                photo = jpeg
                preview = display
            } catch (cancelled: CancellationException) { throw cancelled }
            catch (_: Exception) { failed = true }
            finally { loading = false }
        }
    }
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        val options = past.map { (id, e) -> id to (formatDate(e.date, lang) + " · " + e.title) }
        OverviewMenu(event.id, options, lang.text("Cuộc hẹn đã qua", "Past event")) { selected = it }
        ToolInput(lang.text("Điều đáng nhớ", "A moment to remember"), caption) { caption = it }
        FilledTonalButton(enabled = !state.busy && !loading, onClick = {
            try { pick.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }
            catch (_: ActivityNotFoundException) { failed = true }
        }) { PlannerActionLabel(R.drawable.ic_add, lang.text("Thêm ảnh (không bắt buộc)", "Add photo (optional)")) }
        preview?.let {
            Image(it.asImageBitmap(), lang.text("Xem trước ảnh", "Photo preview"), Modifier.fillMaxWidth().heightIn(max = 260.dp))
            TextButton(onClick = { preview = null; photo = null }) { Text(lang.text("Bỏ ảnh", "Remove photo")) }
        }
        if (failed) EventError(lang.text("Chọn ảnh JPG, PNG hoặc WebP dưới 16 MB.", "Choose a JPG, PNG or WebP under 16 MB."))
        ToolNote(lang.text("Chỉ đăng khi mọi người đồng ý. Thành viên có thể xem ảnh thu nhỏ.",
            "Share only with everyone’s permission. Members can view the resized photo."))
        Button(enabled = !state.busy && !loading && caption.isNotBlank(), onClick = {
            state.send("add", "kind" to "memory", "event_id" to event.id, "title" to caption.trim(),
                "jpeg" to photo?.let { Base64.encodeToString(it, Base64.NO_WRAP) }) {
                caption = ""; photo = null; preview = null; failed = false
            }
        }) { Text(lang.text("Lưu kỷ niệm", "Save memory")) }
    }
}

@Composable
private fun MemoryPhoto(state: ToolState, entry: GroupItem) {
    val scope = rememberCoroutineScope()
    val lang = state.lang
    var photo by remember(entry.id) { mutableStateOf<Bitmap?>(null) }
    var loading by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    val bitmap = photo
    if (bitmap != null) {
        Image(bitmap.asImageBitmap(), entry.title, Modifier.fillMaxWidth().heightIn(max = 360.dp))
    } else TextButton(enabled = !loading, onClick = {
        loading = true
        scope.launch {
            try {
                val bytes = state.model.photo(state.data.group.id, entry.id)
                photo = withContext(Dispatchers.Default) { decodePhoto(bytes) }
            } catch (cancelled: CancellationException) { throw cancelled }
            catch (_: Exception) { failed = true }
            finally { loading = false }
        }
    }) {
        Text(if (failed) lang.text("Thử tải lại ảnh", "Retry loading photo") else lang.text("Xem ảnh", "View photo"))
    }
}

private fun reviewPng(lines: List<String>, out: java.io.OutputStream) {
    val bitmap = Bitmap.createBitmap(1080, 1350, Bitmap.Config.ARGB_8888)
    val canvas = android.graphics.Canvas(bitmap)
    canvas.drawColor(0xfff6f1ec.toInt())
    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xff604b70.toInt() }
    canvas.drawCircle(1015f, 55f, 248f, Paint().apply { color = 0xffdfd1e4.toInt() })
    paint.textSize = 44f
    canvas.drawText("Hangout Planner", 80f, 124f, paint)
    lines.forEachIndexed { i, text ->
        paint.typeface = if (i == 1) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
        paint.textSize = if (i == 1) 90f else 48f
        val display = android.text.TextUtils.ellipsize(text, android.text.TextPaint(paint), 920f, android.text.TextUtils.TruncateAt.END)
        canvas.drawText(display.toString(), 80f, 355f + i * 128f, paint)
    }
    check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, out))
}

@Composable
internal fun Wrapped(state: ToolState) {
    val lang = state.lang
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val now = LocalDateTime.now()
    val goalYears = state.board.items.filter { it.kind == "goal" }.mapNotNull { it.doneAt?.atZone(java.time.ZoneId.systemDefault())?.year }
    val years = (state.data.events.map { it.input.date.year } + goalYears + now.year).filter { it <= now.year }.distinct().sortedDescending()
    var year by rememberSaveable { mutableStateOf(now.year) }
    var details by rememberSaveable(year) { mutableStateOf(false) }
    var badge by rememberSaveable(year) { mutableStateOf("") }
    var feedback by remember { mutableStateOf("") }
    val stats = yearReview(state.data, state.board, year, now)
    val milestones = stats.milestones(lang)
    val periods = listOf(lang.text("Buổi sáng", "Morning"), lang.text("Buổi chiều", "Afternoon"),
        lang.text("Buổi tối", "Evening"), lang.text("Đêm", "Night"))
    val lines = buildList {
        add(lang.text("Bên nhau năm ", "Together in ") + year)
        add(stats.total.toString() + lang.text(" cuộc hẹn", if (stats.total == 1) " hangout" else " hangouts"))
        add(stats.places.toString() + lang.text(" địa điểm", if (stats.places == 1) " place" else " places") +
            " · " + stats.goals + lang.text(" mục tiêu", if (stats.goals == 1) " goal" else " goals"))
        if (stats.minutes > 0) add((stats.minutes / 60).toString() + " h " + stats.minutes % 60 + " min " + lang.text("theo lịch", "scheduled"))
        if (state.board.full && details) {
            stats.timeOfDay?.let { add(lang.text("Khung giờ yêu thích · ", "Favorite time · ") + periods[it]) }
            stats.favorite?.let { add(lang.text("Nơi quen thuộc · ", "Top place · ") + it) }
            stats.regular?.let { add(lang.text("Nhiều lượt Sẽ đến nhất · ", "Most Going RSVPs · ") + it) }
        }
        milestones.find { it.first == badge }?.let { add("★ " + it.second) }
    }
    val export = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("image/png")) { uri ->
        if (uri != null) scope.launch {
            try {
                withContext(Dispatchers.IO) {
                    requireNotNull(context.contentResolver.openOutputStream(uri)).use { reviewPng(lines, it) }
                }
                feedback = lang.text("Đã lưu ảnh", "Image saved")
            } catch (cancelled: CancellationException) { throw cancelled }
            catch (_: Exception) { feedback = lang.text("Không thể lưu ảnh.", "Couldn’t save the image.") }
        }
    }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        OverviewMenu(year, years.map { it to it.toString() }, lang.text("Năm", "Year")) { year = it; feedback = "" }
        if (stats.total == 0 && stats.goals == 0) {
            ToolNote(lang.text("Chưa có cuộc hẹn đã qua trong năm này.", "No past plans this year yet."))
        } else {
            Surface(color = MaterialTheme.colorScheme.primaryContainer, shape = MaterialTheme.shapes.extraLarge) {
                Column(Modifier.fillMaxWidth().padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("Hangout Planner", style = MaterialTheme.typography.labelLarge)
                    lines.forEachIndexed { i, text ->
                        Text(text, style = if (i == 1) MaterialTheme.typography.headlineLarge else MaterialTheme.typography.titleMedium)
                    }
                }
            }
            ToolNote(lang.text("Dựa trên lịch đã qua. Không xác minh tham dự. Chỉ cộng thời lượng có giờ kết thúc.",
                "Based on past plans. Attendance is unverified. Durations count only events with an end time."))
            if (milestones.isNotEmpty()) {
                val label = lang.text("Thêm cột mốc của nhóm", "Add a group milestone")
                Text(label, style = MaterialTheme.typography.titleSmall)
                OverviewMenu(badge, listOf("" to lang.text("Không thêm", "None")) + milestones, label) { badge = it }
            }
            if (state.board.full && stats.total > 0) ToggleChoice(lang.text("Thêm địa điểm, giờ và người đồng ý nêu tên",
                "Include places, time of day and opted-in names"), details, true) { details = it }
            Button(onClick = {
                try { export.launch("hangout-$year.png") }
                catch (_: ActivityNotFoundException) { feedback = lang.text("Không thể lưu ảnh.", "Couldn’t save the image.") }
            }) { Text(lang.text("Tải ảnh", "Save image")) }
            TextButton(onClick = {
                val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, lines.joinToString("\n"))
                try { context.startActivity(Intent.createChooser(send, null)) }
                catch (_: ActivityNotFoundException) { feedback = lang.text("Không thể chia sẻ.", "Couldn’t share.") }
            }) { PlannerActionLabel(R.drawable.ic_share, lang.text("Chia sẻ nội dung", "Share text")) }
            if (feedback.isNotEmpty()) ToolNote(feedback)
        }
    }
}
