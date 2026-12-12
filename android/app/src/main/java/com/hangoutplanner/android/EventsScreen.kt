package com.hangoutplanner.android

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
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
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import java.net.URI
import java.net.URISyntaxException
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

    val sorted = remember(data.events) {
        data.events.sortedWith(compareBy({ it.input.date }, { it.input.start }, { it.id }))
    }
    val now = LocalDateTime.now()
    val today = now.toLocalDate()
    val minute = now.hour * 60 + now.minute
    val (upcoming, past) = sorted.partition { (_, input) ->
        input.date > today || (input.date == today && (input.end ?: input.start) >= minute)
    }
    val responses = remember(data.rsvps) { data.rsvps.groupBy { it.eventId } }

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
            onEdit = {
                editorError = null
                editor = EditingEvent(event.id, event.input)
            },
            onDelete = { deleteId = event.id },
            onRsvp = { value -> action(event.id) { onRsvp(event.id, value) } },
        )
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            FlowRow(
                modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp, Alignment.Start),
                itemVerticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    lang.text("Cuộc hẹn sắp tới", "Upcoming events"),
                    modifier = Modifier.semantics { heading() },
                    style = MaterialTheme.typography.titleLarge,
                )
                if (canEdit) {
                    Button(
                        enabled = !working,
                        onClick = {
                            editorError = null
                            editor = EditingEvent(null, EventInput("", today, 18 * 60, null, "", null, ""))
                        },
                    ) { PlannerActionLabel(R.drawable.ic_add, lang.text("Tạo cuộc hẹn", "Create event")) }
                }
            }
        }
        if (upcoming.isEmpty()) {
            item { Text(lang.text("Chưa có cuộc hẹn sắp tới.", "No upcoming events.")) }
        }
        items(upcoming, key = { it.id }) { renderEvent(it) }
        if (past.isNotEmpty()) {
            item {
                TextButton(onClick = { showPast = !showPast }) {
                    Text(
                        if (showPast) lang.text("Ẩn cuộc hẹn đã qua", "Hide past events")
                        else lang.text("Cuộc hẹn đã qua (${past.size})", "Past events (${past.size})"),
                    )
                }
            }
            if (showPast) items(past.asReversed(), key = { it.id }) { renderEvent(it) }
        }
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

@OptIn(ExperimentalLayoutApi::class)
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
    onEdit: () -> Unit,
    onDelete: () -> Unit,
    onRsvp: (Response) -> Unit,
) {
    val context = LocalContext.current
    val input = event.input
    val mapUri = remember(input.mapLink) { input.mapLink?.let(::eventMapUri) }
    var mapError by remember(mapUri) { mutableStateOf(false) }
    val byMember = remember(rsvps) { rsvps.associate { it.memberId to it.response } }
    OutlinedCard(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(input.title, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium)
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(16.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                EventDetail(R.drawable.ic_calendar, formatDate(input.date, lang))
                EventDetail(
                    R.drawable.ic_clock,
                    formatTime(input.start) + (input.end?.let { "–${formatTime(it)}" } ?: ""),
                )
            }
            if (input.location.isNotBlank()) EventDetail(R.drawable.ic_pin, input.location)
            if (mapUri != null) {
                TextButton(onClick = {
                    try {
                        context.startActivity(Intent(Intent.ACTION_VIEW, mapUri))
                        mapError = false
                    } catch (_: ActivityNotFoundException) {
                        mapError = true
                    } catch (_: SecurityException) {
                        mapError = true
                    }
                }) {
                    val label = lang.text("Mở bản đồ", "Open map")
                    if (input.location.isBlank()) PlannerActionLabel(R.drawable.ic_pin, label)
                    else Text(label)
                }
            }
            if (mapError) EventError(lang.text("Không thể mở bản đồ trên thiết bị này.", "This device could not open the map."))
            if (input.notes.isNotBlank()) Text(input.notes)
            HorizontalDivider()
            Text(lang.text("Phản hồi tham gia", "RSVPs"), style = MaterialTheme.typography.titleSmall)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (response in Response.entries) {
                    val count = members.count { byMember[it.id] == response }
                    val label = "${response.label(lang)} ($count)"
                    if (canEdit) {
                        val selected = myId?.let { byMember[it] } == response
                        FilterChip(
                            selected = selected,
                            enabled = !working,
                            onClick = { onRsvp(response) },
                            label = { Text(label) },
                            leadingIcon = {
                                val (icon, status) = when (response) {
                                    Response.Going -> R.drawable.ic_check to Status.Free
                                    Response.Maybe -> R.drawable.ic_help to Status.Unsure
                                    Response.Cant -> R.drawable.ic_close to Status.Busy
                                }
                                val mark = Modifier.size(16.dp)
                                if (selected && !working) PlannerIcon(icon, modifier = mark, tint = plannerStatusColor(status))
                                else PlannerIcon(icon, modifier = mark)
                            },
                        )
                    } else {
                        Text(label, style = MaterialTheme.typography.bodyMedium)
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
            if (canEdit) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TextButton(onClick = onEdit, enabled = !working) {
                        PlannerActionLabel(R.drawable.ic_edit, lang.text("Chỉnh sửa", "Edit"))
                    }
                    TextButton(
                        onClick = onDelete, enabled = !working,
                        colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error),
                    ) {
                        PlannerActionLabel(R.drawable.ic_delete, lang.text("Xóa", "Delete"))
                    }
                }
            }
            message?.let { EventError(it) }
        }
    }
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

private fun eventMapUri(value: String): Uri? {
    if (value.isBlank()) return null
    return try {
        val uri = URI(value)
        if ((uri.scheme.equals("https", true) || uri.scheme.equals("http", true)) &&
            !uri.host.isNullOrBlank() && uri.rawUserInfo == null
        ) Uri.parse(uri.toASCIIString()).normalizeScheme() else null
    } catch (_: URISyntaxException) {
        null
    }
}
