package com.hangoutplanner.android

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.SheetValue
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.YearMonth
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.time.format.TextStyle
import java.time.temporal.ChronoUnit
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

private val calendarStatuses = listOf(Status.Free, Status.Busy, Status.Unsure)
private val allDay = TimeRange(0, 24 * 60)

private enum class CalendarScope { All, Presets, Custom }

private fun calendarScope(range: TimeRange): CalendarScope = when {
    range == allDay -> CalendarScope.All
    presets.any { it.range == range } -> CalendarScope.Presets
    else -> CalendarScope.Custom
}

private fun calendarBlockKey(row: RangeStatus): String =
    "${row.status.name}:${calendarScope(row.range).name}"

private fun packRows(rows: List<RangeStatus>): ArrayList<String> =
    ArrayList(rows.map { "${it.status.name}:${it.range.start}:${it.range.end}" })

private fun unpackRows(rows: List<String>): List<RangeStatus> = rows.map { saved ->
    val (status, start, end) = saved.split(':')
    RangeStatus(TimeRange(start.toInt(), end.toInt()), Status.valueOf(status))
}

private fun formatRange(range: TimeRange, lang: Lang): String = if (range == allDay) {
    lang.text("Cả ngày", "All day")
} else {
    "${formatTime(range.start)}–${formatTime(range.end)}"
}

@Composable
fun CalendarScreen(
    data: GroupData,
    member: Member?,
    lang: Lang,
    busy: Boolean,
    onSave: suspend (List<LocalDate>, List<RangeStatus>) -> Unit,
) {
    val today = LocalDate.now()
    val memberId = member?.id
    val groupId = data.group.id
    val archived = data.group.archivedAt != null
    val canEdit = memberId != null && !archived
    val rowsByDay = remember(data.availability, memberId) {
        data.availability.filter { it.memberId == memberId }.groupBy { it.date }
    }
    var monthValue by rememberSaveable(groupId, memberId) { mutableStateOf(YearMonth.from(today).toString()) }
    var firstValue by rememberSaveable(groupId, memberId) { mutableStateOf(today.toString()) }
    var lastValue by rememberSaveable(groupId, memberId) { mutableStateOf(today.toString()) }
    var rangeMode by rememberSaveable(groupId, memberId) { mutableStateOf(false) }
    var anchorValue by rememberSaveable(groupId, memberId) { mutableStateOf<String?>(null) }
    var editing by rememberSaveable(groupId, memberId) { mutableStateOf(false) }
    var saved by rememberSaveable(groupId, memberId) { mutableStateOf(false) }
    val month = YearMonth.parse(monthValue)
    val first = LocalDate.parse(firstValue)
    val last = LocalDate.parse(lastValue)
    val anchor = anchorValue?.let(LocalDate::parse)
    val dayCount = ChronoUnit.DAYS.between(first, last).toInt() + 1
    val tooManyDays = dayCount > 366
    val dateHeading = if (dayCount == 1) {
        formatDate(first, lang)
    } else {
        val shortDate = DateTimeFormatter.ofLocalizedDate(FormatStyle.SHORT).withLocale(lang.locale)
        "${first.format(shortDate)} – ${last.format(shortDate)}"
    }

    fun chooseDate(date: LocalDate) {
        if (rangeMode && canEdit && !busy) {
            if (anchor == null) {
                anchorValue = date.toString()
                firstValue = date.toString()
                lastValue = date.toString()
            } else {
                val start = minOf(date, anchor)
                val end = maxOf(date, anchor)
                firstValue = start.toString()
                lastValue = end.toString()
                anchorValue = null
                editing = ChronoUnit.DAYS.between(start, end) < 366
            }
        } else {
            firstValue = date.toString()
            lastValue = date.toString()
            editing = canEdit && !busy
        }
        saved = false
    }

    Column(
        modifier = Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            lang.text("Lịch của tôi", "My calendar"),
            style = MaterialTheme.typography.headlineMedium,
            modifier = Modifier.padding(horizontal = 4.dp).semantics { heading() },
        )
        if (memberId == null) {
            Text(
                if (archived) lang.text("Nhóm này đã được lưu trữ.", "This group is archived.")
                else lang.text("Tham gia nhóm để thêm lịch rảnh.", "Join the group to add your availability."),
                modifier = Modifier.padding(4.dp),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            return@Column
        }

        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val calendar: @Composable (Modifier) -> Unit = { modifier ->
                Column(modifier) {
                    CalendarMonth(
                        month = month,
                        today = today,
                        first = first,
                        last = last,
                        rowsByDay = rowsByDay,
                        lang = lang,
                        onMove = { monthValue = month.plusMonths(it).toString() },
                        onDay = ::chooseDate,
                    )
                    CalendarLegend(lang)
                    if (canEdit) {
                        FilterChip(
                            selected = rangeMode,
                            onClick = {
                                rangeMode = !rangeMode
                                anchorValue = null
                                lastValue = firstValue
                                saved = false
                            },
                            enabled = !busy,
                            label = { Text(lang.text("Chọn nhiều ngày", "Select date range")) },
                            leadingIcon = { PlannerIcon(R.drawable.ic_calendar, modifier = Modifier.size(18.dp)) },
                            modifier = Modifier.heightIn(min = 48.dp),
                        )
                    }
                    if (rangeMode && canEdit) {
                        Text(
                            if (anchor != null) lang.text("Chọn ngày kết thúc.", "Select the end date.")
                            else lang.text("Chọn ngày bắt đầu và ngày kết thúc.", "Select the first and last day."),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
            val summary: @Composable (Modifier) -> Unit = { modifier ->
                Surface(
                    modifier = modifier,
                    color = MaterialTheme.colorScheme.surfaceVariant,
                    shape = RoundedCornerShape(20.dp),
                ) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(dateHeading, style = MaterialTheme.typography.titleMedium, modifier = Modifier.semantics { heading() })
                        val dayRows = rowsByDay[first].orEmpty()
                        when {
                            tooManyDays -> Text(
                                lang.text("Chọn tối đa 366 ngày.", "Select up to 366 days."),
                                color = MaterialTheme.colorScheme.error,
                            )
                            dayCount > 1 -> Text(lang.text("$dayCount ngày đã chọn", "$dayCount days selected"))
                            dayRows.isEmpty() -> Text(lang.text("Chưa đặt lịch", "Availability unset"))
                            else -> dayRows.groupBy { it.status }.forEach { (status, rows) ->
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                    CalendarMark(status)
                                    Text(statusLabel(status, lang), fontWeight = FontWeight.Medium)
                                }
                                Text(
                                    rows.sortedBy { it.range.start }.joinToString(", ") { formatRange(it.range, lang) },
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    style = MaterialTheme.typography.bodySmall,
                                )
                            }
                        }
                        if (anchor == null && canEdit && !tooManyDays) {
                            TextButton(onClick = { editing = true }, enabled = !busy) {
                                PlannerActionLabel(R.drawable.ic_edit, lang.text("Chỉnh lịch", "Edit availability"))
                            }
                        }
                        if (archived) {
                            Text(lang.text("Nhóm này đã được lưu trữ.", "This group is archived."))
                        }
                        if (saved) {
                            Box(
                                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                            ) {
                                CompositionLocalProvider(LocalContentColor provides MaterialTheme.colorScheme.primary) {
                                    PlannerActionLabel(R.drawable.ic_check, lang.text("Đã lưu lịch.", "Availability saved."))
                                }
                            }
                        }
                    }
                }
            }

            if (maxWidth >= 680.dp) {
                Row(horizontalArrangement = Arrangement.spacedBy(20.dp)) {
                    calendar(Modifier.weight(1.4f))
                    summary(Modifier.weight(1f))
                }
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    calendar(Modifier.fillMaxWidth())
                    summary(Modifier.fillMaxWidth())
                }
            }
        }
        Spacer(Modifier.height(4.dp))
    }

    if (editing && canEdit && !tooManyDays) {
        key(groupId, memberId, firstValue, lastValue) {
            val initialRows = if (dayCount == 1) {
                rowsByDay[first].orEmpty().map { RangeStatus(it.range, it.status) }
            } else emptyList()
            val includesExisting = rowsByDay.keys.any { it >= first && it <= last }
            AvailabilitySheet(
                title = dateHeading,
                initialRows = initialRows,
                dayCount = dayCount,
                includesExisting = includesExisting,
                lang = lang,
                busy = busy,
                dismiss = { editing = false },
                onSave = { rows ->
                    onSave(List(dayCount) { first.plusDays(it.toLong()) }, rows)
                    editing = false
                    saved = true
                },
            )
        }
    }
}

@Composable
private fun CalendarMonth(
    month: YearMonth,
    today: LocalDate,
    first: LocalDate,
    last: LocalDate,
    rowsByDay: Map<LocalDate, List<Availability>>,
    lang: Lang,
    onMove: (Long) -> Unit,
    onDay: (LocalDate) -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val label = month.format(DateTimeFormatter.ofPattern("LLLL yyyy", lang.locale))
        .replaceFirstChar { it.titlecase(lang.locale) }
    val weekdays = if (lang == Lang.Vi) {
        listOf("T2", "T3", "T4", "T5", "T6", "T7", "CN")
    } else {
        listOf("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
    }
    val monthOffset = month.atDay(1).dayOfWeek.value - 1
    val weekCount = (monthOffset + month.lengthOfMonth() + 6) / 7

    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        IconButton(
            onClick = { onMove(-1) },
            modifier = Modifier.semantics { contentDescription = lang.text("Tháng trước", "Previous month") },
        ) {
            PlannerIcon(R.drawable.ic_chevron_left)
        }
        Text(
            label,
            modifier = Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite },
            style = MaterialTheme.typography.titleMedium,
            textAlign = TextAlign.Center,
        )
        IconButton(
            onClick = { onMove(1) },
            modifier = Modifier.semantics { contentDescription = lang.text("Tháng sau", "Next month") },
        ) {
            PlannerIcon(R.drawable.ic_chevron_right)
        }
    }
    Row(Modifier.fillMaxWidth()) {
        weekdays.forEachIndexed { index, day ->
            Text(
                day,
                modifier = Modifier.weight(1f).padding(vertical = 6.dp).clearAndSetSemantics {
                    contentDescription = DayOfWeek.of(index + 1).getDisplayName(TextStyle.FULL, lang.locale)
                },
                style = MaterialTheme.typography.bodySmall,
                textAlign = TextAlign.Center,
                color = colors.onSurfaceVariant,
            )
        }
    }
    repeat(weekCount) { week ->
        Row(Modifier.fillMaxWidth().selectableGroup()) {
            repeat(7) { weekday ->
                val day = week * 7 + weekday - monthOffset + 1
                if (day !in 1..month.lengthOfMonth()) {
                    Spacer(Modifier.weight(1f).height(48.dp))
                } else {
                    val date = month.atDay(day)
                    val selected = date >= first && date <= last
                    val endpoint = date == first || date == last
                    val statuses = rowsByDay[date].orEmpty().map { it.status }.distinct()
                    val accessibleLabel = buildString {
                        append(formatDate(date, lang))
                        if (date == today) append(lang.text(", hôm nay", ", today"))
                        if (statuses.isNotEmpty()) {
                            append(", ")
                            append(statuses.joinToString(", ") { statusLabel(it, lang) })
                        } else append(lang.text(", chưa đặt lịch", ", availability unset"))
                    }
                    Column(
                        modifier = Modifier.weight(1f).heightIn(min = 48.dp).clip(RoundedCornerShape(17.dp))
                            .background(
                                when {
                                    endpoint -> colors.primaryContainer
                                    selected -> colors.secondaryContainer
                                    else -> Color.Transparent
                                },
                            )
                            .selectable(selected = selected, role = Role.Button, onClick = { onDay(date) })
                            .semantics { contentDescription = accessibleLabel }
                            .padding(vertical = 4.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center,
                    ) {
                        Text(
                            day.toString(),
                            fontWeight = if (selected || date == today) FontWeight.SemiBold else FontWeight.Normal,
                            color = when {
                                endpoint -> colors.onPrimaryContainer
                                selected -> colors.onSecondaryContainer
                                date == today -> colors.primary
                                else -> colors.onSurface
                            },
                            style = MaterialTheme.typography.bodyMedium,
                            modifier = Modifier.clearAndSetSemantics {},
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(3.dp), modifier = Modifier.height(9.dp)) {
                            statuses.forEach { CalendarMark(it) }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CalendarLegend(lang: Lang) {
    FlowRow(
        modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
        horizontalArrangement = Arrangement.spacedBy(14.dp, Alignment.CenterHorizontally),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        calendarStatuses.forEach { status ->
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                CalendarMark(status)
                Text(statusLabel(status, lang), style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

@Composable
private fun CalendarMark(status: Status) {
    val color = plannerStatusColor(status)
    Box(
        Modifier.size(7.dp)
            .rotate(if (status == Status.Unsure) 45f else 0f)
            .background(color, if (status == Status.Free) CircleShape else RoundedCornerShape(1.dp)),
    )
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun AvailabilitySheet(
    title: String,
    initialRows: List<RangeStatus>,
    dayCount: Int,
    includesExisting: Boolean,
    lang: Lang,
    busy: Boolean,
    dismiss: () -> Unit,
    onSave: suspend (List<RangeStatus>) -> Unit,
) {
    val firstRow = initialRows.firstOrNull()
    val firstScope = firstRow?.let { calendarScope(it.range) } ?: CalendarScope.All
    var staged by rememberSaveable { mutableStateOf(packRows(initialRows)) }
    var blockKey by rememberSaveable { mutableStateOf(firstRow?.let(::calendarBlockKey)) }
    var statusValue by rememberSaveable { mutableStateOf(firstRow?.status?.name ?: Status.Free.name) }
    var scopeValue by rememberSaveable { mutableStateOf(firstScope.name) }
    var chosenPresets by rememberSaveable {
        mutableStateOf(ArrayList(presets.filter { preset ->
            initialRows.any { it.status == firstRow?.status && it.range == preset.range }
        }.map { it.id }))
    }
    var customTimes by rememberSaveable {
        mutableStateOf(ArrayList(initialRows.filter { it.status == firstRow?.status && calendarScope(it.range) == CalendarScope.Custom }
            .flatMap { listOf(it.range.start, it.range.end) }.ifEmpty { listOf(-1, -1) }))
    }
    var active by rememberSaveable { mutableStateOf(true) }
    var touched by rememberSaveable { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var error by rememberSaveable { mutableStateOf<String?>(null) }
    val scope = CalendarScope.valueOf(scopeValue)
    val status = Status.valueOf(statusValue)
    val stagedRows = remember(staged) { unpackRows(staged) }
    val blocks = remember(stagedRows) { stagedRows.groupBy(::calendarBlockKey) }
    val enabled = !busy && !saving
    val coroutineScope = rememberCoroutineScope()
    val sheetState = rememberModalBottomSheetState(
        skipPartiallyExpanded = true,
        confirmValueChange = { it != SheetValue.Hidden || !saving },
    )

    fun readDraft(skipPristine: Boolean = false): List<RangeStatus>? {
        val other = if (blockKey == null) stagedRows else stagedRows.filter { calendarBlockKey(it) != blockKey }
        if (!active || (skipPristine && blockKey == null && !touched)) return other
        val windows = when (scope) {
            CalendarScope.All -> listOf(allDay)
            CalendarScope.Presets -> presets.filter { it.id in chosenPresets }.map { it.range }
            CalendarScope.Custom -> {
                val ranges = customTimes.chunked(2)
                if (ranges.any { (start, end) ->
                        start !in 0..1425 || end !in 15..1440 || start >= end || start % 15 != 0 || end % 15 != 0
                    }
                ) {
                    error = lang.text(
                        "Chọn giờ theo bước 15 phút. Giờ kết thúc phải sau giờ bắt đầu.",
                        "Use 15-minute increments. The end time must be after the start time.",
                    )
                    return null
                }
                ranges.map { (start, end) -> TimeRange(start, end) }
            }
        }
        if (windows.isEmpty()) {
            error = lang.text("Chọn ít nhất một khung giờ.", "Choose at least one time range.")
            return null
        }
        return (other + windows.map { RangeStatus(it, status) }).distinct()
    }

    fun loadBlock(rows: List<RangeStatus>, nextKey: String?) {
        staged = packRows(rows)
        blockKey = nextKey
        val picked = rows.filter { calendarBlockKey(it) == nextKey }
        statusValue = picked.firstOrNull()?.status?.name ?: Status.Free.name
        scopeValue = picked.firstOrNull()?.let { calendarScope(it.range).name } ?: CalendarScope.All.name
        chosenPresets = ArrayList(presets.filter { preset -> picked.any { it.range == preset.range } }.map { it.id })
        customTimes = ArrayList(picked.filter { calendarScope(it.range) == CalendarScope.Custom }
            .flatMap { listOf(it.range.start, it.range.end) }.ifEmpty { listOf(-1, -1) })
        active = true
        touched = false
        error = null
    }

    fun update() {
        touched = true
        error = null
    }

    ModalBottomSheet(onDismissRequest = { if (!saving) dismiss() }, sheetState = sheetState) {
        Column(Modifier.fillMaxWidth().heightIn(max = 560.dp).padding(horizontal = 20.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(
                    title,
                    style = MaterialTheme.typography.titleLarge,
                    modifier = Modifier.weight(1f).semantics { heading() },
                )
                TextButton(onClick = dismiss, enabled = enabled) { Text(lang.text("Hủy", "Cancel")) }
            }
            Column(
                modifier = Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                if (dayCount > 1) {
                    Text(
                        if (includesExisting) lang.text(
                            "Thay lịch hiện có trong $dayCount ngày đã chọn.",
                            "Replace existing availability for the $dayCount selected days.",
                        ) else lang.text("$dayCount ngày đã chọn", "$dayCount days selected"),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        style = MaterialTheme.typography.bodySmall,
                    )
                }
                if (dayCount == 1 && blocks.isNotEmpty()) {
                    Text(lang.text("Khung giờ đã đặt", "Marked time ranges"), style = MaterialTheme.typography.labelLarge)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        blocks.forEach { (key, rows) ->
                            val row = rows.first()
                            val times = rows.sortedBy { it.range.start }.joinToString(", ") { formatRange(it.range, lang) }
                            FilterChip(
                                selected = active && blockKey == key,
                                onClick = {
                                    if (blockKey != key) {
                                        readDraft(skipPristine = true)?.let { updated ->
                                            loadBlock(updated, key.takeIf { candidate -> updated.any { calendarBlockKey(it) == candidate } })
                                        }
                                    }
                                },
                                enabled = enabled,
                                label = { Text("${statusLabel(row.status, lang)} · $times") },
                                modifier = Modifier.heightIn(min = 48.dp),
                            )
                        }
                    }
                }
                if (active) {
                    Text(lang.text("Trạng thái", "Status"), style = MaterialTheme.typography.labelLarge)
                    Row(Modifier.fillMaxWidth().selectableGroup(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        calendarStatuses.forEach { option ->
                            CalendarChoice(
                                label = statusLabel(option, lang),
                                selected = status == option,
                                enabled = enabled,
                                modifier = Modifier.weight(1f),
                                mark = option,
                                onClick = {
                                    statusValue = option.name
                                    update()
                                },
                            )
                        }
                    }
                    Text(lang.text("Thời gian", "Time"), style = MaterialTheme.typography.labelLarge)
                    Row(Modifier.fillMaxWidth().selectableGroup(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        CalendarScope.entries.forEach { option ->
                            val label = when (option) {
                                CalendarScope.All -> lang.text("Cả ngày", "All day")
                                CalendarScope.Presets -> lang.text("Theo buổi", "Presets")
                                CalendarScope.Custom -> lang.text("Tùy chỉnh", "Custom")
                            }
                            CalendarChoice(
                                label = label,
                                selected = scope == option,
                                enabled = enabled,
                                modifier = Modifier.weight(1f),
                                onClick = {
                                    scopeValue = option.name
                                    update()
                                },
                            )
                        }
                    }
                    when (scope) {
                        CalendarScope.All -> Unit
                        CalendarScope.Presets -> Column {
                            presets.forEach { preset ->
                                val checked = preset.id in chosenPresets
                                Row(
                                    Modifier.fillMaxWidth().heightIn(min = 48.dp).toggleable(
                                        value = checked,
                                        enabled = enabled,
                                        role = Role.Checkbox,
                                        onValueChange = {
                                            chosenPresets = ArrayList(
                                                if (it) chosenPresets + preset.id else chosenPresets - preset.id,
                                            )
                                            update()
                                        },
                                    ),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                                ) {
                                    Checkbox(checked = checked, onCheckedChange = null, enabled = enabled)
                                    Text(lang.text(preset.vi, preset.en), modifier = Modifier.weight(1f))
                                    Text(formatRange(preset.range, lang), style = MaterialTheme.typography.bodySmall)
                                }
                                HorizontalDivider()
                            }
                        }
                        CalendarScope.Custom -> {
                            customTimes.chunked(2).forEachIndexed { index, (start, end) ->
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Box(Modifier.weight(1f)) {
                                        if (enabled) {
                                            TimePicker(start.takeIf { it >= 0 }, lang.text("Bắt đầu", "Start"), {
                                                customTimes = ArrayList(customTimes).apply { set(index * 2, it ?: -1) }
                                                update()
                                            })
                                        } else Text(start.takeIf { it >= 0 }?.let(::formatTime) ?: "—")
                                    }
                                    Box(Modifier.weight(1f)) {
                                        if (enabled) {
                                            TimePicker(end.takeIf { it >= 0 }, lang.text("Kết thúc", "End"), {
                                                customTimes = ArrayList(customTimes).apply { set(index * 2 + 1, it ?: -1) }
                                                update()
                                            }, allowEndOfDay = true)
                                        } else Text(end.takeIf { it >= 0 }?.let(::formatTime) ?: "—")
                                    }
                                }
                                if (customTimes.size > 2) {
                                    TextButton(
                                        onClick = {
                                            customTimes = ArrayList(customTimes).apply {
                                                removeAt(index * 2 + 1)
                                                removeAt(index * 2)
                                            }
                                            update()
                                        },
                                        enabled = enabled,
                                    ) { Text(lang.text("Bỏ khung giờ ${index + 1}", "Remove time range ${index + 1}")) }
                                }
                            }
                            OutlinedButton(
                                onClick = { customTimes = ArrayList(customTimes + listOf(-1, -1)); update() },
                                enabled = enabled,
                            ) { PlannerActionLabel(R.drawable.ic_add, lang.text("Thêm khung giờ", "Add time range")) }
                        }
                    }
                    if (dayCount == 1 && blocks.isNotEmpty() && blockKey != null) {
                        TextButton(
                            onClick = {
                                val kept = stagedRows.filter { calendarBlockKey(it) != blockKey }
                                loadBlock(kept, kept.firstOrNull()?.let(::calendarBlockKey))
                                active = kept.isNotEmpty()
                            },
                            enabled = enabled,
                        ) { Text(lang.text("Bỏ phần đã chọn", "Remove selected block")) }
                        TextButton(
                            onClick = { readDraft()?.let { loadBlock(it, null) } },
                            enabled = enabled,
                        ) { Text(lang.text("Thêm trạng thái khác", "Add another block")) }
                    }
                } else {
                    Text(lang.text("Chưa đặt lịch", "Availability unset"))
                    TextButton(onClick = { loadBlock(emptyList(), null) }, enabled = enabled) {
                        Text(lang.text("Đặt lịch rảnh", "Set availability"))
                    }
                }
                if ((includesExisting || blocks.isNotEmpty()) && active) {
                    TextButton(
                        onClick = { loadBlock(emptyList(), null); active = false },
                        enabled = enabled,
                    ) {
                        Text(if (dayCount > 1) lang.text("Bỏ lịch các ngày đã chọn", "Clear selected days")
                        else lang.text("Bỏ lịch ngày này", "Clear this day"))
                    }
                }
                Spacer(Modifier.height(4.dp))
            }
            if (error != null) {
                Text(
                    error.orEmpty(),
                    color = MaterialTheme.colorScheme.error,
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.semantics { liveRegion = LiveRegionMode.Assertive },
                )
            }
            Button(
                onClick = {
                    val rows = readDraft() ?: return@Button
                    saving = true
                    error = null
                    coroutineScope.launch {
                        try {
                            onSave(rows)
                        } catch (cancelled: CancellationException) {
                            throw cancelled
                        } catch (failure: Exception) {
                            error = errorText(failure, lang)
                        } finally {
                            saving = false
                        }
                    }
                },
                enabled = enabled,
                modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp).heightIn(min = 48.dp),
            ) {
                PlannerActionLabel(R.drawable.ic_check, if (saving) lang.text("Đang lưu…", "Saving…") else lang.text("Lưu", "Save"))
            }
        }
    }
}

@Composable
private fun CalendarChoice(
    label: String,
    selected: Boolean,
    enabled: Boolean,
    modifier: Modifier,
    mark: Status? = null,
    onClick: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    Box(
        modifier.heightIn(min = 48.dp).clip(RoundedCornerShape(12.dp))
            .background(if (selected) colors.primaryContainer else colors.surfaceVariant)
            .selectable(selected, enabled = enabled, role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = 4.dp, vertical = 6.dp),
        contentAlignment = Alignment.Center,
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
            if (mark != null) CalendarMark(mark)
            Text(
                label,
                style = MaterialTheme.typography.labelLarge,
                textAlign = TextAlign.Center,
                color = if (selected) colors.onPrimaryContainer else colors.onSurfaceVariant,
            )
        }
    }
}
