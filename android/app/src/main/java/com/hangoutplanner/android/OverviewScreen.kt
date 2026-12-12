package com.hangoutplanner.android

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import java.time.LocalDate
import java.time.YearMonth
import java.time.format.DateTimeFormatter

@Composable
fun OverviewScreen(
    data: GroupData,
    lang: Lang,
    canPlan: Boolean,
    onPlan: (LocalDate, TimeRange) -> Unit,
) {
    var monthKey by rememberSaveable(data.group.id) { mutableStateOf(YearMonth.now().toString()) }
    var timeFilter by rememberSaveable(data.group.id) { mutableStateOf("all") }
    var customStart by rememberSaveable(data.group.id) { mutableStateOf(18 * 60) }
    var customEnd by rememberSaveable(data.group.id) { mutableStateOf(20 * 60) }
    var minimum by rememberSaveable(data.group.id) { mutableStateOf(1) }
    var firstDate by rememberSaveable(data.group.id) { mutableStateOf<String?>(null) }
    var lastDate by rememberSaveable(data.group.id) { mutableStateOf<String?>(null) }
    var filterOpen by rememberSaveable(data.group.id) { mutableStateOf(false) }
    var timelineDate by rememberSaveable(data.group.id) { mutableStateOf<String?>(null) }

    val month = YearMonth.parse(monthKey)
    val dateFrom = firstDate?.let(LocalDate::parse) ?: month.atDay(1)
    val dateTo = lastDate?.let(LocalDate::parse) ?: month.atEndOfMonth()
    val window = when (timeFilter) {
        "all" -> fullDayWindow
        "custom" -> TimeRange(customStart, customEnd)
        else -> presets.firstOrNull { it.id == timeFilter }?.range ?: fullDayWindow
    }
    val people = remember(data.members) { data.members.map { it.id }.toSet() }
    val rowsByDay = remember(data.availability) { data.availability.groupBy { it.date } }
    val counts = remember(month, people, rowsByDay, window) {
        (1..month.lengthOfMonth()).associateWith { day ->
            countFreeMembers(rowsByDay[month.atDay(day)].orEmpty(), people, window)
        }
    }
    val threshold = minimum.coerceAtMost(maxOf(1, people.size))
    val best = remember(rowsByDay, people, window, dateFrom, dateTo, threshold) {
        rankGroupDays(rowsByDay, people, window, dateFrom, dateTo, threshold)
    }
    val timeOptions = listOf("all" to lang.text("Cả ngày", "All day")) +
        presets.map { it.id to lang.text(it.vi, it.en) } +
        ("custom" to lang.text("Tùy chỉnh", "Custom"))
    val spacing = if (LocalConfiguration.current.screenWidthDp < 380) 8.dp else 16.dp

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = spacing, end = spacing, top = 12.dp, bottom = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    lang.text("Lịch rảnh của nhóm", "Group availability"),
                    Modifier.semantics { heading() },
                    style = MaterialTheme.typography.titleLarge,
                )
                Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    PlannerActionLabel(R.drawable.ic_clock, lang.text("Khung giờ", "Time window"))
                    OverviewMenu(
                        value = timeFilter,
                        options = timeOptions,
                        label = lang.text("Khung giờ", "Time window"),
                        onSelect = { timeFilter = it },
                    )
                }
                if (timeFilter == "custom") {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Box(Modifier.weight(1f)) {
                            TimePicker(
                                value = customStart,
                                label = lang.text("Bắt đầu", "Start"),
                                onValue = { value ->
                                    if (value != null) {
                                        customStart = value
                                        if (customEnd <= value) customEnd = minOf(1440, value + 15)
                                    }
                                },
                            )
                        }
                        Box(Modifier.weight(1f)) {
                            TimePicker(
                                value = customEnd,
                                label = lang.text("Kết thúc", "End"),
                                onValue = { value ->
                                    if (value != null) {
                                        customEnd = value.coerceAtLeast(1)
                                        if (customStart >= customEnd) customStart = maxOf(0, customEnd - 15)
                                    }
                                },
                                allowEndOfDay = true,
                            )
                        }
                    }
                }
            }
        }
        item {
            Heatmap(
                month = month,
                counts = counts,
                total = people.size,
                lang = lang,
                selectMonth = { monthKey = it.toString() },
                selectDate = { timelineDate = it.toString() },
            )
        }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text(
                        lang.text("Ngày phù hợp nhất", "Best days"),
                        Modifier.weight(1f).semantics { heading() },
                        style = MaterialTheme.typography.titleLarge,
                    )
                    TextButton(onClick = { filterOpen = !filterOpen }) {
                        PlannerActionLabel(
                            R.drawable.ic_filter,
                            if (filterOpen) lang.text("Ẩn bộ lọc", "Hide filters")
                            else lang.text("Bộ lọc", "Filters"),
                        )
                    }
                }
                if (filterOpen) {
                    BestDayFilters(
                        lang = lang,
                        total = people.size,
                        minimum = threshold,
                        dateFrom = dateFrom,
                        dateTo = dateTo,
                        onMinimum = { minimum = it },
                        onFrom = { firstDate = it.toString() },
                        onTo = { lastDate = it.toString() },
                        onReset = {
                            firstDate = null
                            lastDate = null
                            minimum = 1
                        },
                    )
                }
                if (dateFrom > dateTo) {
                    Text(
                        lang.text(
                            "Ngày kết thúc phải từ ngày bắt đầu trở đi.",
                            "Choose an end date on or after the start date.",
                        ),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.error,
                    )
                } else if (best.isEmpty()) {
                    Text(
                        lang.text("Chưa có ngày nào đủ người rảnh.", "No dates meet your filters yet."),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        style = MaterialTheme.typography.bodyMedium,
                    )
                }
            }
        }
        items(best, key = { it.date.toString() }) { day ->
            Row(
                Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(formatDate(day.date, lang), style = MaterialTheme.typography.titleSmall)
                    Text(
                        "${freeLabel(day.count, people.size, lang)} · ${formatTime(window.start)}–${formatTime(window.end)}",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                if (canPlan && data.group.archivedAt == null) {
                    FilledTonalButton(
                        onClick = { onPlan(day.date, window) },
                        modifier = Modifier.heightIn(min = 48.dp),
                    ) {
                        PlannerActionLabel(R.drawable.ic_event, lang.text("Lên lịch hẹn", "Plan hangout"))
                    }
                }
            }
            HorizontalDivider(Modifier.padding(top = 8.dp))
        }
    }

    timelineDate?.let(LocalDate::parse)?.let { date ->
        OverviewTimeline(
            date = date,
            members = data.members,
            rows = rowsByDay[date].orEmpty(),
            lang = lang,
            onDismiss = { timelineDate = null },
        )
    }
}

@Composable
private fun <T> OverviewMenu(value: T, options: List<Pair<T, String>>, label: String, onSelect: (T) -> Unit) {
    var open by remember { mutableStateOf(false) }
    val text = options.firstOrNull { it.first == value }?.second ?: label
    Box {
        OutlinedButton(
            onClick = { open = true },
            modifier = Modifier.heightIn(min = 48.dp).semantics { contentDescription = "$label, $text" },
        ) {
            Text(text, Modifier.clearAndSetSemantics {})
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            options.forEach { (id, name) ->
                DropdownMenuItem(
                    text = { Text(name) },
                    onClick = {
                        open = false
                        onSelect(id)
                    },
                )
            }
        }
    }
}

private fun freeLabel(count: Int, total: Int, lang: Lang): String =
    lang.text("$count/$total người rảnh", "$count/$total free")

@Composable
private fun Heatmap(
    month: YearMonth,
    counts: Map<Int, Int>,
    total: Int,
    lang: Lang,
    selectMonth: (YearMonth) -> Unit,
    selectDate: (LocalDate) -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val freeTone = plannerStatusColor(Status.Free)
    val weekdayLabels = if (lang == Lang.Vi) listOf("T2", "T3", "T4", "T5", "T6", "T7", "CN")
        else listOf("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
    val monthTitle = month.format(DateTimeFormatter.ofPattern(lang.text("MMMM 'năm' yyyy", "MMMM yyyy"), lang.locale))
        .replaceFirstChar { it.titlecase(lang.locale) }
    val offset = month.atDay(1).dayOfWeek.value - 1
    val weekCount = (offset + month.lengthOfMonth() + 6) / 7

    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            MonthControl(lang.text("Tháng trước", "Previous month"), R.drawable.ic_chevron_left) { selectMonth(month.minusMonths(1)) }
            Text(monthTitle, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
            MonthControl(lang.text("Tháng sau", "Next month"), R.drawable.ic_chevron_right) { selectMonth(month.plusMonths(1)) }
        }
        Row(Modifier.fillMaxWidth()) {
            weekdayLabels.forEach { label ->
                Text(
                    label,
                    Modifier.weight(1f).clearAndSetSemantics {},
                    textAlign = TextAlign.Center,
                    style = MaterialTheme.typography.labelSmall,
                    color = colors.onSurfaceVariant,
                )
            }
        }
        repeat(weekCount) { week ->
            Row(Modifier.fillMaxWidth()) {
                repeat(7) { column ->
                    val day = week * 7 + column - offset + 1
                    if (day !in 1..month.lengthOfMonth()) {
                        Spacer(Modifier.weight(1f))
                    } else {
                        val date = month.atDay(day)
                        val count = counts.getValue(day)
                        val fraction = if (total == 0) 0f else count.toFloat() / total
                        val background = if (count == 0) colors.surfaceContainer
                            else lerp(colors.surface, freeTone, .10f + .20f * fraction)
                        Surface(
                            modifier = Modifier.weight(1f).heightIn(min = 48.dp)
                                .semantics {
                                    contentDescription = "${formatDate(date, lang)}, ${freeLabel(count, total, lang)}"
                                },
                            onClick = { selectDate(date) },
                            shape = RoundedCornerShape(9.dp),
                            color = background,
                            contentColor = colors.onSurface,
                        ) {
                            Column(
                                modifier = Modifier.padding(vertical = 5.dp).clearAndSetSemantics {},
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.Center,
                            ) {
                                Text("$day", style = MaterialTheme.typography.labelLarge)
                                Text(
                                    "$count/$total",
                                    style = MaterialTheme.typography.labelSmall,
                                    textAlign = TextAlign.Center,
                                    color = colors.onSurfaceVariant,
                                )
                            }
                        }
                    }
                }
            }
        }
        Text(
            lang.text("Đếm người rảnh trọn khung giờ.", "Counts include people free for the entire window."),
            color = colors.onSurfaceVariant,
            style = MaterialTheme.typography.bodySmall,
            modifier = Modifier.padding(top = 4.dp),
        )
    }
}

@Composable
private fun MonthControl(label: String, icon: Int, onClick: () -> Unit) {
    IconButton(
        onClick = onClick,
        modifier = Modifier.semantics { contentDescription = label },
    ) {
        PlannerIcon(icon)
    }
}

@Composable
private fun BestDayFilters(
    lang: Lang,
    total: Int,
    minimum: Int,
    dateFrom: LocalDate,
    dateTo: LocalDate,
    onMinimum: (Int) -> Unit,
    onFrom: (LocalDate) -> Unit,
    onTo: (LocalDate) -> Unit,
    onReset: () -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Row(
            Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            val label = lang.text("Số người rảnh tối thiểu", "Minimum people free")
            Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
            OverviewMenu(
                value = minimum,
                options = (1..maxOf(1, total)).map { it to it.toString() },
                label = label,
                onSelect = onMinimum,
            )
        }
        DateField(dateFrom, lang.text("Từ ngày", "From date"), lang, onFrom)
        DateField(dateTo, lang.text("Đến ngày", "To date"), lang, onTo)
        TextButton(onClick = onReset) { Text(lang.text("Đặt lại bộ lọc", "Reset filters")) }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun OverviewTimeline(
    date: LocalDate,
    members: List<Member>,
    rows: List<Availability>,
    lang: Lang,
    onDismiss: () -> Unit,
) {
    val rowsByMember = remember(rows) { rows.groupBy { it.memberId } }
    val colors = MaterialTheme.colorScheme
    val tint = mapOf(
        Status.Free to plannerStatusColor(Status.Free),
        Status.Busy to plannerStatusColor(Status.Busy),
        Status.Unsure to plannerStatusColor(Status.Unsure),
        Status.Unknown to colors.outlineVariant,
    )
    val maximumHeight = (LocalConfiguration.current.screenHeightDp * .82f).dp
    ModalBottomSheet(onDismissRequest = onDismiss) {
        LazyColumn(
            modifier = Modifier.fillMaxWidth().heightIn(max = maximumHeight),
            contentPadding = PaddingValues(start = 20.dp, end = 20.dp, bottom = 20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        lang.text("Lịch theo giờ", "Hourly availability"),
                        Modifier.semantics { heading() },
                        style = MaterialTheme.typography.titleLarge,
                    )
                    Text(formatDate(date, lang), color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
                    if (members.isEmpty()) {
                        Text(lang.text("Nhóm chưa có thành viên.", "There are no group members yet."))
                    } else {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            listOf(360, 720, 1080, 1440).forEach { time ->
                                Text(formatTime(time), style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
                            }
                        }
                    }
                }
            }
            items(members, key = Member::id) { member ->
                val memberRows = rowsByMember[member.id].orEmpty()
                val timeline = remember(memberRows) { availabilityTimeline(memberRows) }
                Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Text(member.name, style = MaterialTheme.typography.titleSmall)
                    member.username?.let { Text("@$it", style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant) }
                    Canvas(
                        modifier = Modifier.fillMaxWidth().height(12.dp).clip(RoundedCornerShape(4.dp))
                            .clearAndSetSemantics {},
                    ) {
                        val unit = size.width / (timelineWindow.end - timelineWindow.start)
                        timeline.forEach { segment ->
                            drawRect(
                                tint.getValue(segment.status),
                                topLeft = Offset((segment.range.start - timelineWindow.start) * unit, 0f),
                                size = Size((segment.range.end - segment.range.start) * unit, size.height),
                            )
                        }
                        for (hour in 1 until 18) {
                            val x = hour * 60 * unit
                            drawLine(colors.surface.copy(alpha = .62f), Offset(x, 0f), Offset(x, size.height), strokeWidth = 1.dp.toPx())
                        }
                    }
                    if (memberRows.isEmpty()) {
                        Text(
                            lang.text("Chưa điền lịch", "No availability entered"),
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.onSurfaceVariant,
                        )
                    } else {
                        timeline.forEach { (range, status) ->
                            Text(
                                "${formatTime(range.start)}–${formatTime(range.end)} · ${statusLabel(status, lang)}",
                                style = MaterialTheme.typography.bodySmall,
                                color = colors.onSurfaceVariant,
                            )
                        }
                    }
                }
            }
        }
    }
}
