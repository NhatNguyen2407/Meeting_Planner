package com.hangoutplanner.android

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.PersistableBundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.view.WindowCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private val model by viewModels<PlannerViewModel>()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        if (savedInstanceState == null || model.activeId == null) acceptInvite(intent)
        setContent {
            PlannerTheme(model.theme, model.board?.theme) {
                val lightBars = MaterialTheme.colorScheme.surface.luminance() > 0.5f
                SideEffect {
                    val insets = WindowCompat.getInsetsController(window, window.decorView)
                    insets.isAppearanceLightStatusBars = lightBars
                    insets.isAppearanceLightNavigationBars = lightBars
                }
                CompositionLocalProvider(LocalPlannerLanguage provides model.lang) {
                    PlannerApp(model)
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        acceptInvite(intent)
    }

    private fun acceptInvite(intent: Intent) {
        if (intent.action == Intent.ACTION_VIEW) {
            intent.dataString?.let(::parseInvite)?.let { model.openGroup(it.groupId, it.eventId) }
        }
    }
}

private enum class DialogType { Settings, Profile, Create, Invite, Join, Archive, Code }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PlannerApp(model: PlannerViewModel) {
    val lang = model.lang
    val profile = model.profile
    val groupId = model.activeId
    val data = model.data
    val member = data?.members?.firstOrNull { profile != null && it.profileId == profile.id }
    val canManage = member != null || (data != null && profile != null && data.group.creatorProfileId == profile.id)
    val canPlan = member != null && data?.group?.archivedAt == null
    val context = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val scope = rememberCoroutineScope()
    val messages = remember { SnackbarHostState() }
    var overlay by rememberSaveable(groupId, model.linkedEventId) { mutableStateOf<DialogType?>(null) }
    var menu by rememberSaveable(groupId, model.linkedEventId) { mutableStateOf(false) }
    var createAfterProfile by rememberSaveable { mutableStateOf(false) }
    var recoverMode by rememberSaveable { mutableStateOf(false) }

    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_RESUME) model.refresh() }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }
    BackHandler(groupId != null) {
        if (!model.writing) {
            overlay = null
            model.goHome()
        }
    }
    fun openProfile(recover: Boolean = false, toCreate: Boolean = false) {
        recoverMode = recover
        createAfterProfile = toCreate
        overlay = DialogType.Profile
    }
    fun startCreate() {
        if (profile == null) openProfile(toCreate = true)
        else overlay = DialogType.Create
    }
    fun startJoin() {
        if (profile == null) openProfile()
        else overlay = DialogType.Join
    }
    fun share() {
        if (groupId == null) return
        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, inviteLink(groupId))
        try {
            context.startActivity(Intent.createChooser(send, lang.text("Chia sẻ nhóm", "Share group")))
        } catch (_: ActivityNotFoundException) {
            scope.launch { messages.showSnackbar(lang.text("Không thể mở bảng chia sẻ.", "Could not open the share sheet.")) }
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    if (groupId == null) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Image(painterResource(R.mipmap.ic_launcher), contentDescription = null, modifier = Modifier.size(32.dp))
                            Text("Hangout Planner", maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    } else {
                        Text(data?.group?.name ?: lang.text("Nhóm", "Group"),
                            maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                },
                navigationIcon = {
                    if (groupId != null) IconButton(onClick = model::goHome, enabled = !model.writing) {
                        PlannerIcon(R.drawable.ic_back, description = lang.text("Nhóm của tôi", "My groups"))
                    }
                },
                actions = {
                    if (groupId == null) {
                        IconButton(onClick = { overlay = DialogType.Settings }) {
                            PlannerIcon(R.drawable.ic_settings, description = lang.text("Cài đặt", "Settings"))
                        }
                    } else {
                        if (data != null) IconButton(onClick = ::share, enabled = !model.writing) {
                            PlannerIcon(R.drawable.ic_share, description = lang.text("Chia sẻ lời mời", "Share invite"))
                        }
                        Box {
                            IconButton(onClick = { menu = true }, enabled = !model.writing) {
                                PlannerIcon(R.drawable.ic_more, description = lang.text("Tùy chọn", "Options"))
                            }
                            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                                DropdownMenuItem(
                                    text = { Text(lang.text("Tải lại", "Refresh")) },
                                    leadingIcon = { PlannerIcon(R.drawable.ic_refresh) },
                                    onClick = { menu = false; model.refreshGroup() },
                                )
                                if (canManage) {
                                    val archived = data?.group?.archivedAt != null
                                    DropdownMenuItem(
                                        text = { Text(if (archived) lang.text("Khôi phục nhóm", "Restore group")
                                            else lang.text("Lưu trữ nhóm", "Archive group")) },
                                        leadingIcon = { PlannerIcon(if (archived) R.drawable.ic_restore else R.drawable.ic_archive) },
                                        onClick = { menu = false; overlay = DialogType.Archive },
                                    )
                                }
                            }
                        }
                    }
                },
            )
        },
        bottomBar = {
            if (data != null) NavigationBar(containerColor = MaterialTheme.colorScheme.surfaceContainer) {
                GroupTab.entries.forEach { item ->
                    val label = when (item) {
                        GroupTab.Calendar -> lang.text("Lịch của tôi", "My calendar")
                        GroupTab.Overview -> lang.text("Cả nhóm", "Group")
                        GroupTab.Events -> lang.text("Cuộc hẹn", "Events")
                    }
                    val icon = when (item) {
                        GroupTab.Calendar -> R.drawable.ic_calendar
                        GroupTab.Overview -> R.drawable.ic_people
                        GroupTab.Events -> R.drawable.ic_event
                    }
                    NavigationBarItem(
                        selected = model.tab == item,
                        onClick = { model.selectTab(item) },
                        enabled = !model.writing,
                        icon = { PlannerIcon(icon) },
                        label = { Text(label, maxLines = 2) },
                        colors = NavigationBarItemDefaults.colors(
                            indicatorColor = MaterialTheme.colorScheme.primaryContainer,
                            selectedIconColor = MaterialTheme.colorScheme.onPrimaryContainer,
                            selectedTextColor = MaterialTheme.colorScheme.primary,
                        ),
                    )
                }
            }
        },
        snackbarHost = { SnackbarHost(messages) },
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding).consumeWindowInsets(padding).imePadding()) {
            if (groupId == null) {
                GroupsHome(model, onNew = ::startCreate, onInvite = { overlay = DialogType.Invite }, onProfile = { openProfile() })
            } else if (data == null) {
                EmptyGroup(model)
            } else {
                if (model.groupLoading) LinearProgressIndicator(Modifier.fillMaxWidth())
                model.groupError?.let { RetryPanel(it, lang, model::refreshGroup) }
                if (data.group.archivedAt != null) {
                    Surface(color = MaterialTheme.colorScheme.secondaryContainer) {
                        Text(lang.text("Nhóm đã lưu trữ · Chỉ xem", "Archived group · Read only"),
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp))
                    }
                }
                Box(Modifier.weight(1f).fillMaxWidth()) {
                    key(data.group.id) {
                        when (model.tab) {
                            GroupTab.Calendar -> if (member == null && data.group.archivedAt == null) {
                                Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                                    Text(lang.text("Tham gia nhóm", "Join the group"), style = MaterialTheme.typography.headlineSmall)
                                    Text(lang.text("Chọn tên hiển thị trong nhóm để lưu lịch và phản hồi cuộc hẹn.",
                                        "Choose a group display name to save availability and RSVP."))
                                    Button(onClick = ::startJoin, enabled = !model.writing) {
                                        Text(if (profile == null) lang.text("Tạo hoặc khôi phục hồ sơ", "Create or recover profile")
                                        else lang.text("Tham gia", "Join group"))
                                    }
                                }
                            } else {
                                CalendarScreen(data, member, lang, model.writing) { dates, ranges ->
                                    val id = member?.id ?: throw PlannerException(PlannerError.PermissionDenied)
                                    model.saveAvailability(groupId, id, dates, ranges)
                                }
                            }
                            GroupTab.Overview -> GroupOverview(model, data, member, canPlan)
                            GroupTab.Events -> EventsScreen(
                                data = data, member = member, lang = lang, busy = model.writing,
                                linkedEventId = model.linkedEventId,
                                onShowAgenda = { model.selectTab(GroupTab.Events) }, onJoin = ::startJoin,
                                draft = model.eventDraft, onConsumeDraft = model::consumeDraft,
                                onSave = { input, id -> model.saveEvent(groupId, input, id) },
                                onDelete = { id -> model.deleteEvent(groupId, id) },
                                onRsvp = { id, reply ->
                                    val person = member?.id ?: throw PlannerException(PlannerError.PermissionDenied)
                                    model.respond(groupId, id, person, reply)
                                },
                            )
                        }
                    }
                }
            }
        }
    }

    when (overlay) {
        DialogType.Settings -> SettingsDialog(
            model = model, onClose = { overlay = null }, onProfile = { openProfile(recover = profile != null) },
            onCode = { overlay = DialogType.Code },
        )
        DialogType.Profile -> ProfileDialog(
            lang, model.writing, recoverMode, onMode = { recoverMode = it },
            onClose = { overlay = null },
            onSubmit = { value ->
                if (recoverMode) model.recover(value) else model.register(value)
                overlay = if (createAfterProfile) DialogType.Create else if (groupId != null && data?.group?.archivedAt == null &&
                    data?.members?.none { it.profileId == model.profile?.id } == true) DialogType.Join else null
                createAfterProfile = false
            },
        )
        DialogType.Create -> TextInputDialog(
            title = lang.text("Tạo nhóm", "New group"), label = lang.text("Tên nhóm", "Group name"),
            action = lang.text("Tạo", "Create"), lang = lang, busy = model.writing, onClose = { overlay = null },
            onSubmit = { model.createGroup(it); overlay = null },
        )
        DialogType.Invite -> TextInputDialog(
            title = lang.text("Mở lời mời", "Join with a link"), label = lang.text("Liên kết nhóm hoặc cuộc hẹn", "Group or event link"),
            action = lang.text("Mở nhóm", "Open group"), lang = lang, busy = model.writing, onClose = { overlay = null },
            normalize = ::inviteLine,
            onSubmit = {
                val invite = parseInvite(it)
                    ?: throw UserInputError(lang.text("Liên kết mời không hợp lệ.", "Enter a valid Hangout Planner invite."))
                model.openGroup(invite.groupId, invite.eventId)
                overlay = null
            },
        )
        DialogType.Join -> if (data != null && groupId != null && profile != null) JoinDialog(
            data, lang, model.writing, onClose = { overlay = null },
            onSubmit = { name, id -> model.joinGroup(groupId, name, id); overlay = null },
        )
        DialogType.Archive -> if (data != null && groupId != null) {
            val archive = data.group.archivedAt == null
            SubmitDialog(
                title = if (archive) lang.text("Lưu trữ nhóm?", "Archive this group?") else lang.text("Khôi phục nhóm?", "Restore this group?"),
                action = if (archive) lang.text("Lưu trữ", "Archive") else lang.text("Khôi phục", "Restore"),
                enabled = true, busy = model.writing, lang = lang, onClose = { overlay = null },
                onSubmit = { model.setArchived(groupId, archive); overlay = null },
            ) {
                Text(if (archive) lang.text("Lịch và cuộc hẹn vẫn xem được. Khôi phục nhóm để chỉnh sửa.",
                    "Schedules and events stay visible. Restore the group to edit them.")
                else lang.text("Thành viên có thể chỉnh sửa lịch và cuộc hẹn.", "Members can edit schedules and events again."))
            }
        }
        DialogType.Code -> RecoveryCodeDialog(
            code = runCatching { model.getProfileCode() }.getOrNull(), lang = lang, onClose = { overlay = null },
            onCopy = { scope.launch { messages.showSnackbar(lang.text("Đã sao chép mã.", "Recovery code copied.")) } },
        )
        null -> Unit
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun GroupsHome(model: PlannerViewModel, onNew: () -> Unit, onInvite: () -> Unit, onProfile: () -> Unit) {
    val lang = model.lang
    var showArchived by rememberSaveable { mutableStateOf(false) }
    val active = model.groups.filter { it.archivedAt == null }
    val archived = model.groups.filter { it.archivedAt != null }
    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(vertical = 8.dp)) {
                Text(lang.text("Nhóm của tôi", "My groups"), style = MaterialTheme.typography.headlineMedium)
                model.profile?.let {
                    Text("@" + it.username, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Button(onClick = onNew, enabled = !model.writing) {
                        PlannerActionLabel(R.drawable.ic_add, lang.text("Tạo nhóm", "New group"))
                    }
                    OutlinedButton(onClick = onInvite, enabled = !model.writing) {
                        PlannerActionLabel(R.drawable.ic_link, lang.text("Mở lời mời", "Join with a link"))
                    }
                }
            }
        }
        if (model.homeLoading) item { LinearProgressIndicator(Modifier.fillMaxWidth()) }
        model.homeError?.let { error -> item { RetryPanel(error, lang, if (model.profile == null) onProfile else model::refreshHome) } }
        if (active.isEmpty() && !model.homeLoading && model.homeError == null) item {
            Text(lang.text("Tạo nhóm hoặc mở lời mời để bắt đầu.", "Create a group or open an invite to get started."),
                modifier = Modifier.padding(top = 8.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        items(active, key = { it.id }) { group -> GroupCard(group, model) }
        if (archived.isNotEmpty()) {
            item {
                TextButton(onClick = { showArchived = !showArchived }) {
                    val title = if (showArchived) lang.text("Ẩn nhóm đã lưu trữ", "Hide archived groups")
                        else lang.text("Nhóm đã lưu trữ", "Archived groups")
                    PlannerActionLabel(R.drawable.ic_archive, "$title · " + archived.size)
                }
            }
            if (showArchived) items(archived, key = { it.id }) { group -> GroupCard(group, model) }
        }
    }
}

@Composable
private fun GroupCard(group: PlannerGroup, model: PlannerViewModel) {
    Card(
        onClick = { model.openGroup(group.id) }, modifier = Modifier.fillMaxWidth(), enabled = !model.writing,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
    ) {
        Row(
            modifier = Modifier.padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = MaterialTheme.colorScheme.primaryContainer,
                contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
            ) {
                Box(Modifier.size(40.dp), contentAlignment = Alignment.Center) {
                    PlannerIcon(if (group.archivedAt != null) R.drawable.ic_archive else R.drawable.ic_people)
                }
            }
            Text(group.name, style = MaterialTheme.typography.titleMedium)
        }
    }
}

@Composable
private fun EmptyGroup(model: PlannerViewModel) {
    Box(Modifier.fillMaxSize().padding(16.dp), contentAlignment = Alignment.Center) {
        val error = model.groupError
        when {
            model.groupLoading -> CircularProgressIndicator()
            error != null -> RetryPanel(error, model.lang, model::refreshGroup)
            else -> Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(model.lang.text("Không tìm thấy nhóm", "Group not found"), style = MaterialTheme.typography.titleLarge)
                Text(model.lang.text("Kiểm tra lại lời mời hoặc quay về danh sách nhóm.", "Check the invite or return to your groups."))
                Button(onClick = model::goHome) { Text(model.lang.text("Nhóm của tôi", "My groups")) }
            }
        }
    }
}

@Composable
private fun RetryPanel(error: Throwable, lang: Lang, onRetry: () -> Unit) {
    Surface(color = MaterialTheme.colorScheme.errorContainer, contentColor = MaterialTheme.colorScheme.onErrorContainer) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) {
            Text(errorText(error, lang))
            TextButton(onClick = onRetry) { Text(lang.text("Thử lại", "Retry")) }
        }
    }
}

@Composable
private fun SettingsDialog(model: PlannerViewModel, onClose: () -> Unit, onProfile: () -> Unit, onCode: () -> Unit) {
    val lang = model.lang
    var privacy by rememberSaveable { mutableStateOf(false) }
    if (privacy) {
        PrivacyDialog(model, onClose) { privacy = false }
        return
    }
    AlertDialog(
        onDismissRequest = onClose, title = { Text(lang.text("Cài đặt", "Settings")) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(lang.text("Ngôn ngữ", "Language"), style = MaterialTheme.typography.titleSmall)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    FilterChip(selected = lang == Lang.Vi, onClick = { model.changeLanguage(Lang.Vi) }, label = { Text("Tiếng Việt") })
                    FilterChip(selected = lang == Lang.En, onClick = { model.changeLanguage(Lang.En) }, label = { Text("English") })
                }
                Text(lang.text("Giao diện", "Appearance"), style = MaterialTheme.typography.titleSmall)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    ThemeMode.entries.forEach { mode ->
                        val name = when (mode) {
                            ThemeMode.System -> lang.text("Hệ thống", "System")
                            ThemeMode.Light -> lang.text("Sáng", "Light")
                            ThemeMode.Dark -> lang.text("Tối", "Dark")
                        }
                        FilterChip(selected = model.theme == mode, onClick = { model.changeTheme(mode) }, label = { Text(name) })
                    }
                }
                HorizontalDivider()
                model.profile?.let {
                    Text("@" + it.username, style = MaterialTheme.typography.titleMedium)
                    TextButton(onClick = onCode) {
                        PlannerActionLabel(R.drawable.ic_key, lang.text("Mã khôi phục", "Recovery code"))
                    }
                }
                TextButton(onClick = onProfile) {
                    Text(if (model.profile == null) lang.text("Tạo hoặc khôi phục hồ sơ", "Create or recover profile")
                    else lang.text("Dùng hồ sơ khác", "Use another profile"))
                }
                TextButton(onClick = { privacy = true }) {
                    PlannerActionLabel(R.drawable.ic_key, lang.text("Dữ liệu và quyền riêng tư", "Data & privacy"))
                }
            }
        },
        confirmButton = { TextButton(onClick = onClose) { Text(lang.text("Xong", "Done")) } },
    )
}

@Composable
private fun PrivacyDialog(model: PlannerViewModel, onClose: () -> Unit, back: () -> Unit) {
    val lang = model.lang
    val profile = model.profile
    val scope = rememberCoroutineScope()
    var username by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<Exception?>(null) }
    var action by rememberSaveable { mutableStateOf("") }
    val delete = action == "delete"
    val handle = "@" + profile?.username.orEmpty()
    fun finish() {
        scope.launch {
            try {
                model.forgetProfile(delete, username)
                onClose()
            } catch (cancelled: CancellationException) { throw cancelled }
            catch (exc: Exception) { error = exc }
        }
    }
    AlertDialog(
        onDismissRequest = { if (!model.writing) back() },
        title = { Text(lang.text("Dữ liệu và quyền riêng tư", "Data & privacy")) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(lang.text(
                    "Hồ sơ và kế hoạch được lưu trên Supabase. Ai có liên kết đều có thể xem và tham gia nhóm. Chỉ thành viên thấy kỷ niệm, chi phí và bình chọn. Chỉ bạn thấy lựa chọn riêng của mình.",
                    "Supabase stores profiles and plans. Anyone with an invite can view and join the group. Only members see memories, expenses and polls. Your individual match picks stay private."
                ))
                Text(lang.text(
                    "Giữ kín mã khôi phục và liên kết lịch. Trong Công cụ nhóm, bạn có thể ẩn lịch rảnh với khách hoặc hủy liên kết lịch.",
                    "Keep recovery codes and calendar links private. In Group tools you can hide availability from guests and revoke a calendar link."
                ))
                if (profile != null && action.isEmpty()) {
                    TextButton(onClick = { action = "forget" }) {
                        Text(lang.text("Quên hồ sơ trên thiết bị", "Forget profile on this device"))
                    }
                    TextButton(onClick = { action = "delete" }) {
                        Text(lang.text("Xóa hồ sơ", "Delete profile"), color = MaterialTheme.colorScheme.error)
                    }
                } else if (profile != null && delete) {
                    Text(lang.text(
                        "Xóa vĩnh viễn hồ sơ, lịch rảnh, phản hồi và nội dung cá nhân. Nhóm và cuộc hẹn chung vẫn còn.",
                        "Permanently remove your profile, availability, responses and personal contributions. Shared groups and events remain."
                    ))
                    OutlinedTextField(username, { username = it }, singleLine = true, label = { Text(lang.text("Nhập ", "Type ") + handle) })
                } else if (profile != null) {
                    Text(lang.text("Hãy lưu mã khôi phục trước. Bạn cần mã để đăng nhập lại.", "Save your recovery code first. You will need it to return."))
                }
                error?.let { Text(errorText(it, lang), color = MaterialTheme.colorScheme.error) }
            }
        },
        dismissButton = {
            if (action.isNotEmpty()) TextButton(enabled = !model.writing, onClick = { action = ""; username = ""; error = null }) {
                Text(lang.text("Hủy", "Cancel"))
            }
        },
        confirmButton = {
            if (profile == null || action.isEmpty()) TextButton(onClick = back) { Text(lang.text("Quay lại", "Back")) }
            else TextButton(enabled = !model.writing && (!delete || username.trim() == handle), onClick = ::finish) {
                Text(if (delete) lang.text("Xóa vĩnh viễn", "Delete permanently") else lang.text("Quên hồ sơ", "Forget profile"))
            }
        },
    )
}

@Composable
private fun RecoveryCodeDialog(code: String?, lang: Lang, onClose: () -> Unit, onCopy: () -> Unit) {
    val context = LocalContext.current
    AlertDialog(
        onDismissRequest = onClose, title = { Text(lang.text("Mã khôi phục", "Recovery code")) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(lang.text("Giữ kín mã này. Mã cho phép mở hồ sơ của bạn trên thiết bị khác.",
                    "Keep this code private. It opens your profile on another device."))
                if (code != null) SelectionContainer { Text(code) }
            }
        },
        confirmButton = {
            if (code != null) TextButton(onClick = {
                val clip = ClipData.newPlainText("Hangout Planner", code)
                if (Build.VERSION.SDK_INT >= 33) clip.description.extras = PersistableBundle().apply {
                    putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true)
                }
                context.getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
                onClose()
                onCopy()
            }) { Text(lang.text("Sao chép", "Copy")) }
        },
        dismissButton = { TextButton(onClick = onClose) { Text(lang.text("Đóng", "Close")) } },
    )
}

@Composable
private fun ProfileDialog(lang: Lang, busy: Boolean, recovering: Boolean, onMode: (Boolean) -> Unit,
    onClose: () -> Unit, onSubmit: suspend (String) -> Unit) {
    var handle by rememberSaveable { mutableStateOf("") }
    var recovery by remember { mutableStateOf("") }
    key(recovering) {
        SubmitDialog(
            title = if (recovering) lang.text("Khôi phục hồ sơ", "Recover profile") else lang.text("Chọn tên người dùng", "Choose a username"),
            action = if (recovering) lang.text("Khôi phục", "Recover") else lang.text("Tạo hồ sơ", "Create profile"),
            enabled = if (recovering) recovery.isNotBlank() else handle.isNotBlank(),
            busy = busy, lang = lang, onClose = onClose,
            onSubmit = {
                onSubmit(if (recovering) recovery else handle)
                recovery = ""
            },
        ) {
            if (recovering) OutlinedTextField(
                value = recovery, onValueChange = { recovery = it.take(150) }, enabled = !busy,
                label = { Text(lang.text("Mã khôi phục", "Recovery code")) }, singleLine = true,
                visualTransformation = PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                modifier = Modifier.fillMaxWidth(),
            ) else OutlinedTextField(
                value = handle, onValueChange = { handle = it.take(32) }, enabled = !busy,
                label = { Text(lang.text("Tên người dùng", "Username")) }, prefix = { Text("@") }, singleLine = true,
                supportingText = { Text(lang.text("3–24 ký tự: a–z, 0–9, dấu chấm hoặc gạch dưới.", "3–24 characters: a–z, 0–9, periods, or underscores.")) },
                modifier = Modifier.fillMaxWidth(),
            )
            TextButton(onClick = { onMode(!recovering) }, enabled = !busy) {
                Text(if (recovering) lang.text("Tạo hồ sơ mới", "Create a new profile") else lang.text("Tôi có mã khôi phục", "I have a recovery code"))
            }
        }
    }
}

@Composable
private fun JoinDialog(data: GroupData, lang: Lang, busy: Boolean, onClose: () -> Unit, onSubmit: suspend (String, String?) -> Unit) {
    var name by rememberSaveable { mutableStateOf("") }
    var legacyId by rememberSaveable { mutableStateOf<String?>(null) }
    val oldMembers = data.members.filter { it.profileId == null }
    val chosen = oldMembers.firstOrNull { it.id == legacyId }
    SubmitDialog(
        title = lang.text("Bạn muốn được gọi là gì?", "How would you like to be called?"),
        action = lang.text("Tham gia", "Join"), enabled = chosen != null || name.isNotBlank(),
        lang = lang, busy = busy, onClose = onClose, onSubmit = { onSubmit(chosen?.name ?: name.trim(), chosen?.id) },
    ) {
        OutlinedTextField(
            value = name, onValueChange = { name = it.take(100); legacyId = null },
            label = { Text(lang.text("Tên hiển thị trong nhóm", "Group display name")) }, singleLine = true,
            enabled = !busy, modifier = Modifier.fillMaxWidth(),
        )
        if (oldMembers.isNotEmpty()) {
            Text(lang.text("Hoặc chọn tên cũ của bạn để giữ lịch đã lưu.", "Or pick your old name to keep your saved availability."))
            oldMembers.forEach { item ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    RadioButton(selected = legacyId == item.id, onClick = { legacyId = item.id }, enabled = !busy)
                    Text(item.name)
                }
            }
        }
    }
}

@Composable
private fun TextInputDialog(title: String, label: String, action: String, lang: Lang, busy: Boolean,
    onClose: () -> Unit, normalize: (String) -> String = { it }, onSubmit: suspend (String) -> Unit) {
    var value by rememberSaveable { mutableStateOf("") }
    SubmitDialog(title, action, value.isNotBlank(), busy, lang, onClose, onSubmit = { onSubmit(value.trim()) }) {
        OutlinedTextField(
            value = value, onValueChange = { value = normalize(it).take(512) }, label = { Text(label) }, singleLine = true,
            enabled = !busy, modifier = Modifier.fillMaxWidth(),
        )
    }
}

private class UserInputError(message: String) : Exception(message)

@Composable
private fun SubmitDialog(title: String, action: String, enabled: Boolean, busy: Boolean, lang: Lang,
    onClose: () -> Unit, onSubmit: suspend () -> Unit, body: @Composable () -> Unit) {
    val scope = rememberCoroutineScope()
    var error by remember { mutableStateOf<String?>(null) }
    var submitting by remember { mutableStateOf(false) }
    val pending = busy || submitting
    AlertDialog(
        onDismissRequest = { if (!pending) onClose() },
        title = { Text(title) },
        text = {
            Column(Modifier.heightIn(max = 440.dp).verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp)) {
                body()
                error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                if (pending) LinearProgressIndicator(Modifier.fillMaxWidth())
            }
        },
        confirmButton = {
            Button(enabled = enabled && !pending, onClick = {
                submitting = true
                error = null
                scope.launch {
                    try {
                        onSubmit()
                    } catch (cancelled: CancellationException) {
                        throw cancelled
                    } catch (e: Exception) {
                        error = (e as? UserInputError)?.message ?: errorText(e, lang)
                    } finally {
                        submitting = false
                    }
                }
            }) { Text(action) }
        },
        dismissButton = {
            TextButton(onClick = onClose, enabled = !pending) { Text(lang.text("Hủy", "Cancel")) }
        },
    )
}
