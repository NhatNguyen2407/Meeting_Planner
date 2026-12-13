package com.hangoutplanner.android

import android.content.ClipData
import android.content.ClipboardManager
import android.content.ClipDescription
import android.os.Build
import android.os.PersistableBundle
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyListScope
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
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.OutlinedCard
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.rememberCoroutineScope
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
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.YearMonth
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject

@Composable
fun OverviewScreen(
    data: GroupData,
    lang: Lang,
    canPlan: Boolean,
    onPlan: (LocalDate, TimeRange) -> Unit,
    tools: (@Composable () -> Unit)? = null,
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
    val width = with(LocalDensity.current) { LocalWindowInfo.current.containerSize.width.toDp() }
    val spacing = if (width < 380.dp) 8.dp else 16.dp

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = spacing, end = spacing, top = 12.dp, bottom = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (tools != null) item(key = "group-tools") { tools() }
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
internal fun <T> OverviewMenu(value: T, options: List<Pair<T, String>>, label: String, onSelect: (T) -> Unit) {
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
    val maximumHeight = with(LocalDensity.current) { LocalWindowInfo.current.containerSize.height.toDp() * .82f }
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

private enum class Tool(val vi: String, val en: String, val hintVi: String, val hintEn: String, val path: String) {
    Match("Cùng chọn", "Group Match", "Mỗi người chọn riêng, chỉ hiện ý tưởng chung.", "Swipe privately and reveal shared favorites.", "M12 21 4 13C-3 6 6 0 12 7c6-7 15-1 8 6Z"),
    Poll("Bình chọn", "Polls", "Chọn ngày, món ăn hoặc điểm đến.", "Vote on a date, meal or destination.", "M4 5v15h16M8 16v-5m5 5V4m5 12V8"),
    Place("Nơi muốn đến", "Places wishlist", "Lưu địa điểm, giá và liên kết bản đồ.", "Keep places, prices and map links together.", "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 0 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0"),
    Surprise("Gợi ý bất ngờ", "Surprise me", "Tìm một ý tưởng phù hợp giờ rảnh và chi phí.", "Find a plan that fits your time and budget.", "m10 3 2 6 6 2-6 2-2 6-2-6-6-2 6-2ZM19 2v5m-2.5-2.5h5M19 16v6m-3-3h6"),
    Trip("Lên lịch chuyến đi", "Trip planner", "Tạo lịch trình nhiều ngày từ các địa điểm đã lưu.", "Build a multi-day itinerary from saved places.", "M3 6 9 3l6 3 6-3v15l-6 3-6-3-6 3ZM9 3v15m6-12v15"),
    Series("Hẹn định kỳ", "Recurring hangouts", "Hẹn hằng tuần, cách tuần hoặc hằng tháng.", "Plan weekly, fortnightly or monthly meetings.", "m16 2 4 4-4 4M4 11V9a3 3 0 0 1 3-3h13M8 22l-4-4 4-4m12-1v2a3 3 0 0 1-3 3H4"),
    Expense("Chia tiền", "Split expenses", "Ghi chi phí và xem ai cần trả ai.", "Track shared bills and see who owes whom.", "M5 3h14v18l-3-2-4 2-4-2-3 2ZM9 8h6m-6 4h4"),
    Goal("Điều muốn làm", "Bucket list", "Đánh dấu những việc cả nhóm đã làm.", "Check off goals you complete together.", "M4 21V4q4-3 8 0t8 0v10q-4 3-8 0t-8 0"),
    Memory("Kỷ niệm", "Memories", "Lưu ảnh và lời nhắn về những lần gặp.", "Add photos and notes to past hangouts.", "M3 5h18v14H3ZM3 16l6-6 6 6m-2-2 3-3 5 5M17 8h.01"),
    Recap("Nhìn lại một năm", "Hangout Wrapped", "Tạo thẻ tổng kết để chia sẻ khi muốn.", "Make a year-in-review card you can share.", "M12 3v9h9A9 9 0 1 1 12 3ZM16 3a7 7 0 0 1 5 5h-5Z"),
    Settings("Quyền riêng tư và giao diện", "Privacy & appearance", "Lịch cá nhân, màu nhóm và đồng bộ lịch.", "Schedule visibility, group colors and calendar sync.", "M12 2 4 5v6q0 7 8 11 8-4 8-11V5ZM8.5 11.5l2.5 2.5 5-5"),
}

// UI state is scoped to a single member in a single group. All network access goes through the repository.
internal class ToolState(
    val model: PlannerViewModel, val data: GroupData, val me: Member, val board: GroupBoard,
    private val dispatch: (String, JSONObject, (String?) -> Unit) -> Unit,
) {
    val lang get() = model.lang
    val active get() = data.group.archivedAt == null
    val busy get() = model.writing
    fun name(id: String) = data.members.find { it.id == id }?.name ?: lang.text("Thành viên cũ", "Former member")
    fun send(action: String, vararg fields: Pair<String, Any?>, done: (String?) -> Unit = {}) {
        dispatch(action, JSONObject(mapOf(*fields)), done)
    }
    fun plan(title: String, place: GroupItem? = null, slot: Slot? = null) {
        if (!active) return
        val now = LocalDateTime.now()
        val best = slot ?: suggestSlots(data.availability, 60, now, data.events).firstOrNull()
        model.draftEvent(EventInput(title, best?.date ?: now.toLocalDate().plusDays(1), best?.range?.start ?: 1080,
            best?.range?.end, place?.title.orEmpty(), place?.mapLink, ""))
    }
}

@Composable
internal fun GroupOverview(model: PlannerViewModel, group: GroupData, member: Member?, canPlan: Boolean) {
    val lang = model.lang
    val board = model.board
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val scope = rememberCoroutineScope()
    var page by rememberSaveable(group.group.id, member?.id) { mutableStateOf<String?>(null) }
    var error by remember(member?.id) { mutableStateOf<Throwable?>(null) }
    var saving by remember(member?.id) { mutableStateOf(false) }
    val menu = lang.text("Công cụ nhóm", "Group tools")
    if (member == null) {
        OverviewScreen(group, lang, canPlan, model::planEvent)
        return
    }
    LaunchedEffect(group.group.id, member.id, lifecycle) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (true) {
                delay(45_000)
                if (!model.writing && !model.groupLoading) model.refreshBoard()
            }
        }
    }
    val state = board?.let {
        ToolState(model, group, member, it) { action, fields, done ->
            if (!saving && !model.writing) {
                saving = true
                error = null
                scope.launch {
                    try {
                        done(model.updateBoard(group.group.id, action, fields))
                    } catch (cancelled: CancellationException) { throw cancelled }
                    catch (failure: Exception) { error = failure }
                    finally { saving = false }
                }
            }
        }
    }
    val selected = Tool.entries.find { it.name == page }
    fun back() {
        if (model.writing || saving) return
        error = null
        page = if (selected == null) null else "menu"
    }
    val issue: @Composable () -> Unit = {
        (error ?: model.boardError)?.let { failure ->
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(lang.text("Công cụ nhóm · ", "Group tools · ") + errorText(failure, lang),
                    Modifier.weight(1f), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                TextButton(onClick = { error = null; model.refreshBoard() }, enabled = !model.writing) {
                    Text(lang.text("Tải lại", "Reload"))
                }
            }
        }
    }
    if (page == null || state == null) {
        OverviewScreen(group, lang, canPlan, model::planEvent) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                issue()
                if (state != null) {
                    FreeNow(state) { page = "menu" }
                    HorizontalDivider()
                }
            }
        }
        return
    }
    BackHandler { back() }
    Column(Modifier.fillMaxSize().imePadding().padding(horizontal = 16.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = ::back, enabled = !state.busy) {
                PlannerIcon(R.drawable.ic_back, lang.text("Quay lại", "Back"))
            }
            Text(selected?.let { lang.text(it.vi, it.en) } ?: menu, Modifier.weight(1f).semantics { heading() },
                style = MaterialTheme.typography.titleLarge)
            IconButton(onClick = model::refreshGroup, enabled = !state.busy) {
                PlannerIcon(R.drawable.ic_refresh, lang.text("Tải lại", "Refresh"))
            }
        }
        issue()
        key(page) {
            LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)) {
                when (selected) {
                    null -> items(Tool.entries, key = { it.name }) { tool ->
                        Surface(onClick = { error = null; page = tool.name }, shape = MaterialTheme.shapes.large,
                            color = MaterialTheme.colorScheme.surfaceContainerLow) {
                            Row(Modifier.fillMaxWidth().padding(14.dp), horizontalArrangement = Arrangement.spacedBy(14.dp),
                                verticalAlignment = Alignment.CenterVertically) {
                                ToolIcon(tool)
                                Column(Modifier.weight(1f)) {
                                    Text(lang.text(tool.vi, tool.en), style = MaterialTheme.typography.titleMedium)
                                    ToolNote(lang.text(tool.hintVi, tool.hintEn))
                                }
                                PlannerIcon(R.drawable.ic_chevron_right, modifier = Modifier.size(18.dp))
                            }
                        }
                    }
                    Tool.Match, Tool.Poll -> decisions(state, selected == Tool.Match)
                    Tool.Place, Tool.Goal -> wishlist(state, selected == Tool.Place)
                    Tool.Surprise -> item { Surprise(state) }
                    Tool.Trip, Tool.Series -> plans(state, selected == Tool.Trip)
                    Tool.Expense -> expenses(state)
                    Tool.Memory -> memories(state)
                    Tool.Recap -> item { Wrapped(state) }
                    Tool.Settings -> item { GroupPreferences(state) }
                }
            }
        }
    }
}

@Composable
private fun ToolIcon(tool: Tool) {
    val path = remember(tool) { PathParser().parsePathString(tool.path).toPath() }
    val color = MaterialTheme.colorScheme.primary
    Canvas(Modifier.size(26.dp)) {
        scale(size.width / 24f, size.height / 24f, Offset.Zero) {
            drawPath(path, color, style = Stroke(width = 1.75f, cap = StrokeCap.Round, join = StrokeJoin.Round))
        }
    }
}

@Composable
internal fun ToolNote(text: String) {
    Text(text, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
}

@Composable
internal fun ToolCard(content: @Composable () -> Unit) {
    OutlinedCard(Modifier.fillMaxWidth()) {
        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            content()
        }
    }
}

@Composable
internal fun ToolInput(label: String, value: String, limit: Int = 120, multiline: Boolean = false, change: (String) -> Unit) {
    OutlinedTextField(value, onValueChange = { if (it.length <= limit) change(it) },
        label = { Text(label) }, modifier = Modifier.fillMaxWidth(), singleLine = !multiline,
        minLines = if (multiline) 3 else 1, maxLines = if (multiline) 10 else 1)
}

@Composable
internal fun ToggleChoice(title: String, checked: Boolean, enabled: Boolean, onSelect: (Boolean) -> Unit) {
    Surface(checked = checked, onCheckedChange = onSelect, enabled = enabled,
        shape = MaterialTheme.shapes.medium, color = MaterialTheme.colorScheme.surfaceContainerLow) {
        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(end = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            Checkbox(checked = checked, enabled = enabled, onCheckedChange = null, modifier = Modifier.padding(12.dp))
            Text(title, style = MaterialTheme.typography.bodyMedium)
        }
    }
}

@Composable
internal fun RemoveItem(state: ToolState, item: GroupItem) {
    if (item.ownerId != state.me.id || !state.active) return
    val lang = state.lang
    var confirm by rememberSaveable(item.id) { mutableStateOf(false) }
    if (confirm) {
        Text(lang.text("Xóa khỏi nhóm?", "Remove for everyone?"))
        TextButton(enabled = !state.busy, onClick = { state.send("remove", "id" to item.id) }) {
            Text(lang.text("Xác nhận xóa", "Confirm removal"), color = MaterialTheme.colorScheme.error)
        }
        TextButton(enabled = !state.busy, onClick = { confirm = false }) { Text(lang.text("Hủy", "Cancel")) }
    } else TextButton(onClick = { confirm = true }) {
        PlannerActionLabel(R.drawable.ic_delete, lang.text("Xóa", "Remove"))
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FreeNow(state: ToolState, open: () -> Unit) {
    val lang = state.lang
    var now by remember { mutableStateOf(Instant.now()) }
    var choose by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        while (true) { delay(15_000); now = Instant.now() }
    }
    val sharing = state.board.members.filter { it.freeUntil?.isAfter(now) == true }
    val mine = sharing.any { it.id == state.me.id }
    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Button(onClick = open, modifier = Modifier.heightIn(min = 48.dp)) {
            PlannerActionLabel(R.drawable.ic_people, lang.text("Công cụ nhóm", "Group tools"))
        }
        if (state.active || mine) {
            OutlinedButton(enabled = !state.busy, modifier = Modifier.heightIn(min = 48.dp),
                onClick = { if (mine) state.send("stop") else choose = !choose }) {
                Text(if (mine) lang.text("Ngừng chia sẻ", "Stop sharing") else lang.text("Đang rảnh", "Free right now"))
            }
        }
    }
    if (choose && !mine && state.active) {
        ToolNote(lang.text("Chỉ thành viên thấy bạn đang rảnh trong thời gian đã chọn.", "Only members see when you’re free. Choose how long to share."))
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf(30, 60, 120, 180).forEach { n ->
                FilledTonalButton(enabled = !state.busy, onClick = { state.send("free", "minutes" to n) { choose = false } }) {
                    Text(if (n == 30) lang.text("30 phút", "30 min") else (n / 60).toString() + lang.text(" giờ", " h"))
                }
            }
        }
    }
    if (sharing.isNotEmpty()) {
        val fmt = DateTimeFormatter.ofPattern("HH:mm").withZone(ZoneId.systemDefault())
        ToolNote(sharing.joinToString(" · ") { state.name(it.id) + lang.text(" đến ", " until ") + fmt.format(it.freeUntil) })
    }
}

private fun LazyListScope.decisions(state: ToolState, match: Boolean) {
    val lang = state.lang
    val kind = if (match) "match" else "poll"
    val entries = state.board.items.filter { it.kind == kind }
    item(key = "create") {
        var creating by rememberSaveable { mutableStateOf(entries.isEmpty()) }
        var title by rememberSaveable { mutableStateOf(if (match) lang.text("Cuối tuần làm gì?", "What should we do this weekend?") else "") }
        var options by rememberSaveable { mutableStateOf(if (match)
            lang.text("Cà phê\nDã ngoại\nXem phim\nChơi board game", "Coffee\nPicnic\nCinema\nBoard games") else "") }
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (match) ToolNote(lang.text(
                "Chọn riêng. Từ hai người trả lời, bạn chỉ thấy những gợi ý mà mọi người đã chọn đều thích.",
                "Choose privately. After two people vote, you see only the ideas everyone who voted likes."
            ))
            if (state.active && (creating || entries.isEmpty())) {
                val choices = options.lines().map { it.trim() }.filter { it.isNotEmpty() }
                val valid = choices.size in 2..10 && choices.all { it.length <= 80 } &&
                    choices.distinctBy { it.lowercase() }.size == choices.size
                ToolInput(lang.text("Câu hỏi", "Question"), title) { title = it }
                ToolInput(lang.text("Mỗi dòng một ý", "Choices, one per line"), options, 820, true) { options = it }
                if (!valid) ToolNote(lang.text("Nhập 2–10 ý khác nhau, tối đa 80 ký tự mỗi ý.", "Enter 2–10 different choices, up to 80 characters each."))
                if (state.board.wishlist.size >= 2) TextButton(onClick = {
                    options = state.board.wishlist.take(10).joinToString("\n") { it.title.take(80) }
                }) { Text(lang.text("Dùng danh sách nơi muốn đến", "Use places wishlist")) }
                Button(enabled = !state.busy && title.isNotBlank() && valid, onClick = {
                    state.send("add", "kind" to kind, "title" to title.trim(), "options" to choices) {
                        creating = false; title = ""; options = ""
                    }
                }) { Text(if (match) lang.text("Bắt đầu chọn", "Start match") else lang.text("Tạo bình chọn", "Create poll")) }
                if (entries.isNotEmpty()) TextButton(onClick = { creating = false }) { Text(lang.text("Hủy", "Cancel")) }
            } else if (state.active) {
                Button(onClick = { creating = true }) {
                    PlannerActionLabel(R.drawable.ic_add, if (match) lang.text("Vòng mới", "New match") else lang.text("Bình chọn mới", "New poll"))
                }
            }
        }
    }
    items(entries, key = { it.id }) { entry ->
        var editing by rememberSaveable(entry.id) { mutableStateOf(false) }
        val open = state.active && entry.doneAt == null
        ToolCard {
            Text(entry.title, style = MaterialTheme.typography.titleMedium)
            ToolNote(entry.voters.toString() + lang.text(" đã chọn", " voted") +
                if (entry.doneAt != null) lang.text(" · Đã đóng", " · Closed") else "")
            val choosing = match && open && (entry.mine == null || editing)
            if (choosing) {
                MatchPicks(state, entry) { editing = false }
            } else if (match) {
                Text(when {
                    entry.mine == null -> lang.text("Bạn chưa tham gia vòng này.", "You did not join this round.")
                    entry.voters < 2 -> lang.text("Đã lưu. Chờ người thứ hai.", "Saved. Waiting for a second vote.")
                    entry.winners.isEmpty() -> lang.text("Chưa có ý chung.", "No shared picks yet.")
                    else -> lang.text("Cả nhóm cùng thích", "Everyone picked")
                })
                if (open) TextButton(onClick = { editing = true }) { Text(lang.text("Chọn lại", "Vote again")) }
            } else {
                entry.options.forEachIndexed { index, option ->
                    val count = entry.counts.getOrNull(index) ?: 0
                    Surface(selected = entry.mine?.contains(index) == true,
                        enabled = open && !state.busy,
                        onClick = { state.send("vote", "id" to entry.id, "choices" to listOf(index)) },
                        shape = MaterialTheme.shapes.medium,
                        color = if (entry.mine?.contains(index) == true) MaterialTheme.colorScheme.primaryContainer
                            else MaterialTheme.colorScheme.surfaceContainerLow) {
                        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(option, Modifier.weight(1f))
                            Text(count.toString(), style = MaterialTheme.typography.titleMedium)
                        }
                    }
                }
            }
            if (!choosing) entry.winners.forEach { answer ->
                Text(answer, style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
                if (state.active) FilledTonalButton(onClick = {
                    state.plan(answer, state.board.wishlist.find { it.title == answer })
                }) { PlannerActionLabel(R.drawable.ic_calendar, lang.text("Lên lịch", "Plan event")) }
            }
            if (state.active && entry.ownerId == state.me.id) {
                TextButton(enabled = !state.busy, onClick = { state.send("done", "id" to entry.id, "done" to open) }) {
                    Text(if (open) lang.text("Đóng bình chọn", "Close voting") else lang.text("Mở lại", "Reopen voting"))
                }
                RemoveItem(state, entry)
            }
        }
    }
}

@Composable
private fun MatchPicks(state: ToolState, entry: GroupItem, saved: () -> Unit) {
    val lang = state.lang
    var picks by rememberSaveable(entry.id) { mutableStateOf("") }
    var distance by remember { mutableStateOf(0f) }
    fun pick(yes: Boolean) {
        if (picks.length < entry.options.size && !state.busy) picks += if (yes) '1' else '0'
        distance = 0f
    }
    val option = entry.options.getOrNull(picks.length)
    if (option != null) {
        Surface(
            Modifier.fillMaxWidth().graphicsLayer { translationX = distance * .35f; rotationZ = (distance / 45).coerceIn(-8f, 8f) }
                .pointerInput(option) {
                    val threshold = 54.dp.toPx()
                    detectHorizontalDragGestures(
                        onDragCancel = { distance = 0f },
                        onDragEnd = { if (kotlin.math.abs(distance) >= threshold) pick(distance > 0) else distance = 0f },
                    ) { change, delta -> change.consume(); distance += delta }
                },
            shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.primaryContainer,
        ) {
            Column(Modifier.padding(20.dp).heightIn(min = 115.dp), horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterVertically)) {
                ToolIcon(Tool.Match)
                Text(option, style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center)
                ToolNote((picks.length + 1).toString() + " / " + entry.options.size)
            }
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(onClick = { pick(false) }, modifier = Modifier.weight(1f)) {
                PlannerActionLabel(R.drawable.ic_close, lang.text("Bỏ qua", "Pass"))
            }
            Button(onClick = { pick(true) }, modifier = Modifier.weight(1f)) {
                PlannerActionLabel(R.drawable.ic_check, lang.text("Thích", "Like"))
            }
        }
    } else {
        val choices = picks.indices.filter { picks[it] == '1' }
        Text(if (choices.isEmpty()) lang.text("Bạn chưa thích lựa chọn nào.", "No favorites this round.")
            else choices.joinToString(" · ") { entry.options[it] })
        Button(enabled = !state.busy, onClick = {
            state.send("vote", "id" to entry.id, "choices" to choices) {
                picks = ""
                saved()
            }
        }) { Text(lang.text("Lưu lựa chọn", "Save picks")) }
    }
    if (picks.isNotEmpty()) TextButton(enabled = !state.busy, onClick = { picks = picks.dropLast(1) }) {
        Text(lang.text("Quay lại một bước", "Undo last pick"))
    }
}

private fun costOptions(lang: Lang) = listOf(
    0 to lang.text("Miễn phí", "Free"),
    1 to lang.text("Chi phí thấp", "Low cost"),
    2 to lang.text("Chi phí cao hơn", "Higher cost"),
)

private fun LazyListScope.wishlist(state: ToolState, place: Boolean) {
    val kind = if (place) "place" else "goal"
    val entries = state.board.items.filter { it.kind == kind }
    val lang = state.lang
    val costs = costOptions(lang)
    if (state.active) item(key = "form") {
        var title by rememberSaveable { mutableStateOf("") }
        var map by rememberSaveable { mutableStateOf("") }
        var cost by rememberSaveable { mutableStateOf(1) }
        val mapLink = safeMapLink(map)
        val valid = map.isBlank() || mapLink != null
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            ToolInput(if (place) lang.text("Tên địa điểm", "Place name") else lang.text("Mục tiêu nhóm", "Group goal"), title) { title = it }
            if (place) {
                ToolInput(lang.text("Bản đồ (không bắt buộc)", "Map link (optional)"), map, 1024) { map = it }
                if (!valid) ToolNote(lang.text("Dùng liên kết HTTP hoặc HTTPS.", "Use an HTTP or HTTPS URL."))
                OverviewMenu(cost, costs, lang.text("Chi phí", "Cost")) { cost = it }
            }
            Button(enabled = !state.busy && title.isNotBlank() && valid, onClick = {
                state.send("add", "kind" to kind, "title" to title.trim(), "cost" to cost, "map" to mapLink) {
                    title = ""; map = ""; cost = 1
                }
            }) { Text(if (place) lang.text("Lưu địa điểm", "Save place") else lang.text("Thêm mục tiêu", "Add goal")) }
        }
    }
    if (entries.isNotEmpty()) item(key = "progress") {
        val done = entries.count { it.doneAt != null }
        Text("$done / " + entries.size + if (place) lang.text(" nơi đã đến", " visited") else lang.text(" đã làm", " completed"),
            style = MaterialTheme.typography.titleMedium)
        androidx.compose.material3.LinearProgressIndicator(progress = { done.toFloat() / entries.size }, modifier = Modifier.fillMaxWidth())
    }
    items(entries, key = { it.id }) { item ->
        val uri = LocalUriHandler.current
        var mapError by remember { mutableStateOf(false) }
        ToolCard {
            ToggleChoice(item.title, item.doneAt != null, state.active && !state.busy) {
                state.send("done", "id" to item.id, "done" to it)
            }
            if (place) {
                ToolNote(costs[item.cost.coerceIn(0,2)].second)
                item.mapLink?.let { url ->
                    TextButton(onClick = { mapError = runCatching { uri.openUri(url) }.isFailure }) {
                        PlannerActionLabel(R.drawable.ic_pin, lang.text("Mở bản đồ", "Open map"))
                    }
                    if (mapError) ToolNote(lang.text("Không thể mở liên kết.", "Couldn’t open the link."))
                }
            }
            if (state.active) FilledTonalButton(onClick = { state.plan(item.title, item.takeIf { place }) }) {
                PlannerActionLabel(R.drawable.ic_calendar, lang.text("Lên lịch", "Plan event"))
            }
            RemoveItem(state, item)
        }
    }
}

@Composable
private fun Surprise(state: ToolState) {
    val lang = state.lang
    var budget by rememberSaveable { mutableStateOf(1) }
    var index by rememberSaveable { mutableStateOf(kotlin.random.Random.nextInt(1000)) }
    val slots = remember(state.data.availability, state.data.events) {
        suggestSlots(state.data.availability, 60, LocalDateTime.now(), state.data.events)
    }
    val favorites = state.board.items.filter { it.kind == "match" }.flatMap { it.winners }.toSet()
    val places = state.board.wishlist.filter { it.cost <= budget }
    val liked = places.filter { it.title in favorites }
    val pool = liked.ifEmpty { places }
    val activities = listOf(lang.text("Đi dạo", "Go for a walk"), lang.text("Ngắm hoàng hôn", "Watch the sunset"),
        lang.text("Chơi bài", "Play cards"), lang.text("Uống cà phê", "Grab coffee"), lang.text("Ăn vặt", "Grab a snack"))
        .take(if (budget == 0) 3 else 5)
    val place = if (pool.isNotEmpty()) pool[index % pool.size] else null
    val slot = if (slots.isNotEmpty()) slots[index % slots.size] else null
    val title = place?.title ?: activities[index % activities.size]
    ToolCard {
        Text(lang.text("Mức chi tối đa", "Maximum budget"))
        OverviewMenu(budget, costOptions(lang), lang.text("Mức chi tối đa", "Maximum budget")) { budget = it }
        ToolIcon(Tool.Surprise)
        Text(title, style = MaterialTheme.typography.headlineSmall)
        if (slot != null) {
            Text(formatDate(slot.date, lang) + " · " + formatTime(slot.range.start) + "–" + formatTime(slot.range.end))
            Text(slot.count.toString() + "/" + state.data.members.size + lang.text(" rảnh", " free"))
        } else ToolNote(lang.text("Chưa có giờ rảnh trong 30 ngày tới. Chọn giờ khi lên lịch.", "No availability in the next 30 days. Choose a time when you plan."))
        ToolNote(when {
            liked.isNotEmpty() -> lang.text("Địa điểm cả nhóm thích trong mức chi đã chọn.", "A shared favorite within your budget.")
            place != null -> lang.text("Từ danh sách nơi muốn đến.", "From your group wishlist.")
            else -> lang.text("Chưa có nơi phù hợp. Thử ý này nhé.", "No matching places yet. Here’s an activity to try.")
        })
        if (state.active) Button(onClick = { state.plan(title, place, slot) }) {
            PlannerActionLabel(R.drawable.ic_calendar, lang.text("Lên lịch", "Plan event"))
        }
        if (slots.size > 1 || pool.size != 1) TextButton(onClick = { index++ }) {
            PlannerActionLabel(R.drawable.ic_refresh, lang.text("Gợi ý khác", "Try another"))
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun GroupPreferences(state: ToolState) {
    val lang = state.lang
    val board = state.board
    val context = LocalContext.current
    val recap = board.members.any { it.id == state.me.id && it.recap }
    var link by remember { mutableStateOf<String?>(null) }
    var copied by remember { mutableStateOf(false) }
    var replacing by remember { mutableStateOf(false) }
    val accents = listOf(
        "plum" to lang.text("Mận", "Plum"), "jade" to lang.text("Ngọc bích", "Jade"),
        "blue" to lang.text("Biển", "Ocean"), "rose" to lang.text("Hoa hồng", "Rose"),
        "clay" to lang.text("Đất nung", "Clay"),
    )
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        ToggleChoice(lang.text("Chỉ thành viên thấy lịch rảnh của tôi", "Show my availability only to members"),
            board.privateSchedule, !state.busy) { state.send("privacy", "private_schedule" to it) }
        ToggleChoice(lang.text("Cho phép nêu tên tôi trong tổng kết", "Allow my name in the group recap"),
            recap, !state.busy) { state.send("privacy", "recap" to it) }
        ToolNote(lang.text("Ai có liên kết vẫn có thể tham gia nhóm. Chỉ thành viên thấy ảnh, chi phí và bình chọn.",
            "Anyone with an invite can still join. Only members see photos, expenses and polls."))
        Text(lang.text("Màu nhóm", "Group accent"), style = MaterialTheme.typography.titleMedium)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            accents.forEachIndexed { i, (tone, title) ->
                FilterChip(selected = tone == board.theme, enabled = state.active && !state.busy && (i < 2 || board.full),
                    onClick = { state.send("theme", "theme" to tone) }, label = { Text(title) })
            }
        }
        HorizontalDivider()
        Text(lang.text("Đồng bộ lịch", "Calendar sync"), style = MaterialTheme.typography.titleMedium)
        ToolNote(lang.text("Đăng ký bằng URL trong ứng dụng lịch. Ai có địa chỉ riêng này sẽ thấy tên, giờ và nơi hẹn khi bạn chọn Sẽ đến. Ứng dụng lịch tự chọn lúc cập nhật.",
            "Subscribe by URL in your calendar app. Anyone with this private URL sees the titles, times and locations of plans you mark Going. Your calendar app controls refresh timing."))
        if (board.full && state.active) {
            Button(enabled = !state.busy, onClick = {
                if (board.feed && !replacing) replacing = true
                else state.send("feed") { url -> link = url; copied = false; replacing = false }
            }) {
                Text(when {
                    replacing -> lang.text("Xác nhận thay liên kết cũ", "Confirm replacing old link")
                    board.feed -> lang.text("Thay liên kết lịch", "Replace existing calendar link")
                    else -> lang.text("Tạo liên kết riêng", "Create private calendar link")
                })
            }
            if (replacing) TextButton(onClick = { replacing = false }) { Text(lang.text("Hủy","Cancel")) }
        }
        if (board.feed) {
            link?.let { url ->
                FilledTonalButton(onClick = {
                    val clip = ClipData.newPlainText("Hangout Planner", url)
                    if (Build.VERSION.SDK_INT >= 33) clip.description.extras = PersistableBundle().apply {
                        putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true)
                    }
                    context.getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
                    copied = true
                }) {
                    PlannerActionLabel(R.drawable.ic_link, if (copied) lang.text("Đã sao chép", "Copied") else lang.text("Sao chép địa chỉ lịch", "Copy calendar URL"))
                }
            }
            TextButton(enabled = !state.busy, onClick = { state.send("revoke") { link = null; replacing = false } }) {
                Text(lang.text("Hủy liên kết lịch", "Revoke calendar link"), color = MaterialTheme.colorScheme.error)
            }
        }
        if (board.level == "pilot") ToolNote(lang.text("Tất cả công cụ đều miễn phí trong giai đoạn thử nghiệm.", "All tools are free during the pilot."))
    }
}
