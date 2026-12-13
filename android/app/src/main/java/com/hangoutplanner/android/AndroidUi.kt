package com.hangoutplanner.android

import androidx.annotation.DrawableRes
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DatePickerState
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

enum class Lang(val locale: Locale) {
    Vi(Locale.forLanguageTag("vi-VN")), En(Locale.UK);

    fun text(vi: String, en: String): String = if (this == Vi) vi else en
}

enum class ThemeMode { System, Light, Dark }

data class Preset(val id: String, val vi: String, val en: String, val range: TimeRange)

val presets = listOf(
    Preset("morning", "Sáng", "Morning", TimeRange(360, 720)),
    Preset("afternoon", "Chiều", "Afternoon", TimeRange(720, 1020)),
    Preset("evening", "Tối", "Evening", TimeRange(1020, 1260)),
    Preset("night", "Đêm", "Night", TimeRange(1260, 1440)),
)

fun formatTime(minutes: Int): String = "%02d:%02d".format(Locale.ROOT, minutes / 60, minutes % 60)

fun formatDate(date: LocalDate, lang: Lang): String =
    date.format(DateTimeFormatter.ofPattern(lang.text("EEE, d MMM, yyyy", "EEE, d MMM yyyy"), lang.locale))

fun statusLabel(status: Status, lang: Lang): String = when (status) {
    Status.Free -> lang.text("Rảnh", "Free")
    Status.Busy -> lang.text("Bận", "Busy")
    Status.Unsure -> lang.text("Chưa chắc", "Unsure")
    Status.Unknown -> lang.text("Chưa đặt lịch", "Unmarked")
}

fun errorText(error: Throwable, lang: Lang): String = when ((error as? PlannerException)?.kind) {
    PlannerError.Configuration -> lang.text("Ứng dụng chưa kết nối được với máy chủ.", "The app has no server configuration.")
    PlannerError.Offline -> lang.text("Không kết nối được. Kiểm tra mạng rồi thử lại.", "Connection unavailable. Check your network and try again.")
    PlannerError.PermissionDenied -> lang.text("Bạn không có quyền thực hiện thay đổi này.", "You do not have permission to make this change.")
    PlannerError.NotFound -> lang.text("Không tìm thấy dữ liệu này.", "This item could not be found.")
    PlannerError.GroupArchived -> lang.text("Nhóm đã được lưu trữ. Hãy khôi phục nhóm trước.", "This group is archived. Restore it first.")
    PlannerError.UsernameTaken -> lang.text("Tên người dùng đã được sử dụng.", "That username is taken.")
    PlannerError.InvalidUsername -> lang.text("Dùng 3–24 chữ cái a–z, chữ số, dấu chấm hoặc gạch dưới.", "Use 3–24 letters a–z, digits, periods, or underscores.")
    PlannerError.InvalidProfileCode -> lang.text("Mã khôi phục không đúng.", "That recovery code is invalid.")
    PlannerError.InvalidInput -> lang.text("Kiểm tra thông tin rồi thử lại.", "Check your entries and try again.")
    PlannerError.Storage -> lang.text("Không thể lưu hồ sơ trên thiết bị này.", "Your profile could not be saved on this device.")
    else -> lang.text("Có lỗi xảy ra. Vui lòng thử lại.", "Something went wrong. Try again.")
}

private val dayColors = lightColorScheme(
    primary = Color(0xff604b70), onPrimary = Color.White,
    primaryContainer = Color(0xffece3ef), onPrimaryContainer = Color(0xff33273c),
    secondary = Color(0xff65586c), onSecondary = Color.White,
    secondaryContainer = Color(0xffece3ef), onSecondaryContainer = Color(0xff33273c),
    background = Color(0xfffaf8f4), onBackground = Color(0xff29252b),
    surface = Color(0xfffaf8f4), onSurface = Color(0xff29252b), onSurfaceVariant = Color(0xff625b64),
    surfaceTint = Color(0xff604b70), surfaceVariant = Color(0xffeee9e4),
    surfaceContainerLowest = Color(0xfffffdf9), surfaceContainerLow = Color(0xfff5f1eb),
    surfaceContainer = Color(0xfff1ece6), surfaceContainerHigh = Color(0xffede7e2), surfaceContainerHighest = Color(0xffe9e2df),
    outline = Color(0xff7d7380), outlineVariant = Color(0xffd9d0d4),
    inverseSurface = Color(0xff332d33), inverseOnSurface = Color(0xfff5edf1), inversePrimary = Color(0xffd8c1e2),
    error = Color(0xff9b3748), onError = Color.White, errorContainer = Color(0xfff7e3e6), onErrorContainer = Color(0xff53202b),
)
private val nightColors = darkColorScheme(
    primary = Color(0xffd8c1e2), onPrimary = Color(0xff34273f),
    primaryContainer = Color(0xff44364c), onPrimaryContainer = Color(0xfff1e5f6),
    secondary = Color(0xffcbbad0), onSecondary = Color(0xff332a39),
    secondaryContainer = Color(0xff44364c), onSecondaryContainer = Color(0xfff1e5f6),
    background = Color(0xff1e1a1e), onBackground = Color(0xfff1e9ee),
    surface = Color(0xff1e1a1e), onSurface = Color(0xfff1e9ee), onSurfaceVariant = Color(0xffc5b9c4),
    surfaceTint = Color(0xffd8c1e2), surfaceVariant = Color(0xff332c33),
    surfaceContainerLowest = Color(0xff181518), surfaceContainerLow = Color(0xff242024),
    surfaceContainer = Color(0xff292429), surfaceContainerHigh = Color(0xff322c32), surfaceContainerHighest = Color(0xff3a333b),
    outline = Color(0xffa398a4), outlineVariant = Color(0xff675d68),
    inverseSurface = Color(0xffece4ea), inverseOnSurface = Color(0xff332d33), inversePrimary = Color(0xff604b70),
    error = Color(0xfff1b5bd), onError = Color(0xff53202b), errorContainer = Color(0xff542731), onErrorContainer = Color(0xfffbdce0),
)

@Composable
fun PlannerTheme(mode: ThemeMode, accent: String? = null, content: @Composable () -> Unit) {
    val dark = when (mode) {
        ThemeMode.System -> isSystemInDarkTheme()
        ThemeMode.Dark -> true
        ThemeMode.Light -> false
    }
    val base = if (dark) nightColors else dayColors
    val tone = when (accent) {
        "jade" -> if (dark) Color(0xff92d9c3) else Color(0xff236b5c)
        "blue" -> if (dark) Color(0xffa5c9f9) else Color(0xff255995)
        "rose" -> if (dark) Color(0xfff1b0c4) else Color(0xff9d4666)
        "clay" -> if (dark) Color(0xfff6bd9f) else Color(0xff954c2e)
        else -> base.primary
    }
    val container = androidx.compose.ui.graphics.lerp(base.surface, tone, if (dark) .2f else .12f)
    val scheme = if (tone == base.primary) base else base.copy(
        primary = tone, surfaceTint = tone, secondary = tone, primaryContainer = container,
        secondaryContainer = container, onPrimaryContainer = base.onSurface, onSecondaryContainer = base.onSurface,
    )
    MaterialTheme(colorScheme = scheme, content = content)
}

@Composable
fun plannerStatusColor(status: Status): Color {
    val colors = MaterialTheme.colorScheme
    val dark = colors.surface.luminance() < 0.45f
    return when (status) {
        Status.Free -> if (dark) Color(0xffabd0bb) else Color(0xff386451)
        Status.Busy -> if (dark) Color(0xffe6abb7) else Color(0xff914757)
        Status.Unsure -> if (dark) Color(0xffdfc08d) else Color(0xff7b5428)
        Status.Unknown -> colors.onSurfaceVariant
    }
}

@Composable
fun PlannerIcon(
    @DrawableRes icon: Int,
    description: String? = null,
    modifier: Modifier = Modifier,
    tint: Color = LocalContentColor.current,
) {
    Icon(painterResource(icon), contentDescription = description, modifier = modifier, tint = tint)
}

@Composable
fun PlannerActionLabel(@DrawableRes icon: Int, label: String) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        PlannerIcon(icon, modifier = Modifier.size(18.dp))
        Text(label)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DateField(value: LocalDate, label: String, lang: Lang, onValue: (LocalDate) -> Unit) {
    var open by rememberSaveable { mutableStateOf(false) }
    OutlinedButton(onClick = { open = true }, modifier = Modifier.fillMaxWidth()) {
        PlannerActionLabel(R.drawable.ic_calendar, "$label · " + formatDate(value, lang))
    }
    if (open) {
        val picker = remember(value, lang) {
            DatePickerState(
                locale = lang.locale,
                initialSelectedDateMillis = value.toEpochDay() * 86_400_000L,
                yearRange = minOf(1900, value.year)..maxOf(2100, value.year),
            )
        }
        DatePickerDialog(
            onDismissRequest = { open = false },
            confirmButton = {
                TextButton(onClick = {
                    picker.selectedDateMillis?.let { onValue(LocalDate.ofEpochDay(it / 86_400_000L)) }
                    open = false
                }, enabled = picker.selectedDateMillis != null) { Text(lang.text("Chọn", "Select")) }
            },
            dismissButton = {
                TextButton(onClick = { open = false }) { Text(lang.text("Hủy", "Cancel")) }
            },
        ) {
            DatePicker(
                state = picker,
                title = null,
                headline = null,
                showModeToggle = false,
            )
        }
    }
}

/** Original event minutes remain intact until the user changes them. */
@Composable
fun TimePicker(
    value: Int?,
    label: String,
    onValue: (Int?) -> Unit,
    allowEmpty: Boolean = false,
    allowEndOfDay: Boolean = false,
    quarterHours: Boolean = true,
) {
    val lang = LocalPlannerLanguage.current
    var open by rememberSaveable { mutableStateOf(false) }
    var hours by rememberSaveable { mutableStateOf("") }
    var minutes by rememberSaveable { mutableStateOf("") }
    OutlinedButton(onClick = {
        hours = value?.let { (it / 60).toString().padStart(2, '0') } ?: "18"
        minutes = value?.let { (it % 60).toString().padStart(2, '0') } ?: "00"
        open = true
    }, modifier = Modifier.fillMaxWidth()) {
        PlannerActionLabel(R.drawable.ic_clock, "$label · " + (value?.let(::formatTime) ?: lang.text("Không có", "None")))
    }
    if (open) {
        val hour = hours.toIntOrNull()
        val minute = minutes.toIntOrNull()
        val total = if (hour != null && minute != null && hour in 0..23 && minute in 0..59) hour * 60 + minute
            else if (allowEndOfDay && hour == 24 && minute == 0) 1440
            else null
        val valid = total != null && (!quarterHours || total % 15 == 0)
        AlertDialog(
            onDismissRequest = { open = false },
            title = { Text(label) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        OutlinedTextField(
                            value = hours, onValueChange = { if (it.length <= 2 && it.all(Char::isDigit)) hours = it },
                            label = { Text(lang.text("Giờ", "Hour")) }, singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            modifier = Modifier.weight(1f),
                        )
                        OutlinedTextField(
                            value = minutes, onValueChange = { if (it.length <= 2 && it.all(Char::isDigit)) minutes = it },
                            label = { Text(lang.text("Phút", "Minute")) }, singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            modifier = Modifier.weight(1f),
                        )
                    }
                    Text(
                        if (quarterHours) lang.text("Các mốc 15 phút, theo giờ 24.", "15-minute steps, 24-hour time.")
                        else lang.text("Định dạng 24 giờ", "24-hour time"),
                        style = MaterialTheme.typography.bodySmall,
                    )
                    if (allowEmpty) {
                        TextButton(onClick = { onValue(null); open = false }) {
                            Text(lang.text("Xóa thời gian", "Clear time"))
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(enabled = valid, onClick = {
                    total?.let(onValue)
                    open = false
                }) { Text(lang.text("Chọn", "Select")) }
            },
            dismissButton = {
                TextButton(onClick = { open = false }) { Text(lang.text("Hủy", "Cancel")) }
            },
        )
    }
}

val LocalPlannerLanguage = androidx.compose.runtime.staticCompositionLocalOf { Lang.Vi }
