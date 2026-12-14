package dev.termove.android.ui

import androidx.compose.ui.res.stringResource
import dev.termove.android.R

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.termove.android.remote.RelayClient
import dev.termove.android.remote.RelayProfiles
import dev.termove.android.remote.RemoteConnection
import dev.termove.android.terminal.ShellSession
import dev.termove.android.terminal.TerminalWorkspace
import kotlinx.coroutines.launch

@Composable
fun TermoveScreen(
    workspace: TerminalWorkspace?,
    onNewSession: () -> Unit,
    sessionLink: String? = null,
    consumeLink: () -> Unit = {},
    runtimeProgress: String = "正在连接终端…",
    onEnsureService: () -> Unit = {},
) {
    val uiResources = androidx.compose.ui.platform.LocalContext.current.resources
    val appContext = androidx.compose.ui.platform.LocalContext.current
    var page by rememberSaveable { mutableStateOf("terminal") }
    var gitPath by rememberSaveable { mutableStateOf<String?>(null) }
    var lastWorkPage by rememberSaveable { mutableStateOf("terminal") }
    var remoteFilesSsh by remember { mutableStateOf<RemoteConnection?>(null) }
    var remoteFilesRelayOrigin by rememberSaveable { mutableStateOf<String?>(null) }
    var remoteFilesFollowActive by rememberSaveable { mutableStateOf(true) }
    var remoteFilesReturnPage by rememberSaveable { mutableStateOf("terminal") }
    var remoteFilesHostLabel by rememberSaveable { mutableStateOf("") }
    var remoteFilesShortPath by rememberSaveable { mutableStateOf("~") }
    var settings by rememberSaveable { mutableStateOf(false) }
    var accounts by rememberSaveable { mutableStateOf(false) }
    var aiSettings by remember { mutableStateOf(false) }
    var rememberInterface by remember { mutableStateOf(false) }
    var chosenInterface by remember { mutableStateOf("chat") }
    var help by rememberSaveable { mutableStateOf(false) }
    val feature = when {
        settings || accounts || aiSettings || help -> "settings"
        page == "codex" -> "ai"
        page == "remote" || page == "remote-files" || (page == "terminal" && workspace?.selected?.remote == true) -> "ssh"
        else -> page
    }
    LaunchedEffect(feature) { dev.termove.android.UsageStats.page(feature) }
    var closeTarget by remember { mutableStateOf<ShellSession?>(null) }
    val drawer = rememberDrawerState(DrawerValue.Closed)
    val drawerVisible = drawer.isOpen || drawer.targetValue == DrawerValue.Open
    val focus = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    LaunchedEffect(drawerVisible) { if (drawerVisible) { keyboard?.hide(); focus.clearFocus(force = true) } }
    val scope = rememberCoroutineScope()
    val pages = rememberSaveableStateHolder()
    fun navigate(destination: String) {
        page = destination
        if (destination != "files" && destination != "remote-files") lastWorkPage = destination
        scope.launch { drawer.close() }
    }
    LaunchedEffect(sessionLink, workspace) {
        if (sessionLink != null && workspace != null) { accounts = false; settings = false; aiSettings = false; help = false; navigate("remote") }
    }
    LaunchedEffect(workspace?.agents?.openRequest) {
        workspace?.agents?.openRequest?.let { workspace.agents.selected = it; navigate("codex"); workspace.agents.openRequest = null }
    }
    TermoveTheme {
        Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
            BoxWithConstraints(Modifier.fillMaxSize()) {
                val expanded = maxWidth >= 840.dp
                LaunchedEffect(expanded) { if (expanded) drawer.snapTo(DrawerValue.Closed) }
                val navigation: @Composable ColumnScope.() -> Unit = {
                    Row(Modifier.fillMaxWidth().padding(20.dp), verticalAlignment=Alignment.CenterVertically) {
                        Text("Termove", style=MaterialTheme.typography.titleLarge)
                    }
                    NavigationRow("folder", stringResource(R.string.mobile_files), "", page == "files", { navigate("files") })
                    NavigationRow("git", "Git", "", page == "git", { gitPath = null; navigate("git") })
                    workspace?.agents?.let { agents ->
                        NavigationRow("chat", stringResource(R.string.mobile_new_codex_chat), "使用本机 Codex 与个人账号", false, {
                            runCatching {
                                onEnsureService()
                                val origin = workspace.selected?.takeUnless { it.remote } ?: workspace.create()
                                agents.openChat(origin, origin.cwd?.let({ java.io.File(it) }) ?: workspace.runtime.home)
                                navigate("codex")
                            }.onFailure { agents.error = it.message }
                        })
                    }
                    NavigationRow("terminal", stringResource(R.string.mobile_remote_connections), "SSH · 跨设备会话", page == "remote", { navigate("remote") })
                    HorizontalDivider(Modifier.padding(vertical=12.dp, horizontal=16.dp))
                    Text(stringResource(R.string.mobile_session), Modifier.padding(horizontal=20.dp, vertical=8.dp), style=MaterialTheme.typography.labelSmall, color=MaterialTheme.colorScheme.onSurfaceVariant)
                    Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
                        workspace?.sessions?.forEach { session ->
                            NavigationRow("terminal", session.label,
                                shortPath(session.cwd, workspace.runtime.home) + " · " + if (session.running) "运行中" else "已退出",
                                page == "terminal" && workspace.selected === session,
                                { workspace.select(session); navigate("terminal") }, { closeTarget = session })
                        }
                        workspace?.agents?.sessions?.forEach { session ->
                            NavigationRow("chat", session.label,
                                session.client.displayDirectory + " · " + when { session.client.approvals.isNotEmpty() -> "等待确认"; session.client.busy -> "进行中"; else -> "对话" },
                                page == "codex" && workspace.agents.selected === session,
                                { workspace.agents.selected = session; navigate("codex") })
                        }
                        QuietButton(onClick = { onNewSession(); navigate("terminal") }, enabled=workspace != null && workspace.sessions.size < 8,
                            modifier=Modifier.padding(horizontal=12.dp).fillMaxWidth()) {
                            TermoveIcon("plus"); Spacer(Modifier.width(12.dp)); Text(stringResource(R.string.mobile_new_terminal))
                        }
                    }
                    HorizontalDivider(Modifier.padding(horizontal=16.dp))
                    NavigationRow("settings", stringResource(R.string.mobile_settings_and_runtime), "", false, { scope.launch { drawer.close() }; settings = true })
                    NavigationRow("help", stringResource(R.string.mobile_help), "", false, { scope.launch { drawer.close() }; help = true })
                }
                val body: @Composable () -> Unit = {
                    Box(Modifier.fillMaxSize()) {
                        Column(Modifier.fillMaxSize().statusBarsPadding()) {
                            Row(Modifier.fillMaxWidth().heightIn(min=56.dp).padding(end=8.dp), verticalAlignment=Alignment.CenterVertically) {
                                if (!expanded) ToolIcon("menu", stringResource(R.string.mobile_open_navigation)) { scope.launch { drawer.open() } }
                                val activeRemoteSsh = if (page == "terminal" && workspace?.selected?.remote == true) workspace.selected?.gitHost else null
                                val activeRelayClient = if (page == "remote") workspace?.relay?.client else null
                                when {
                                    page == "remote-files" -> ToolIcon("back", stringResource(R.string.mobile_back_to_session)) {
                                        page = remoteFilesReturnPage
                                    }
                                    page != "files" && activeRemoteSsh != null -> ToolIcon("folder", stringResource(R.string.mobile_open_remote_files)) {
                                        remoteFilesSsh = activeRemoteSsh
                                        remoteFilesRelayOrigin = null
                                        remoteFilesFollowActive = true
                                        remoteFilesReturnPage = "terminal"
                                        remoteFilesHostLabel = activeRemoteSsh.label
                                        remoteFilesShortPath = "~"
                                        page = "remote-files"
                                    }
                                    page != "files" && activeRelayClient != null -> ToolIcon("folder", stringResource(R.string.mobile_open_remote_files)) {
                                        workspace?.relay?.let { it.showFiles = !it.showFiles }
                                    }
                                    page != "files" -> ToolIcon("folder", stringResource(R.string.mobile_open_files_on_this_phone)) { navigate("files") }
                                }
                                Column(Modifier.weight(1f)) {
                                    Text(when(page) {
                                        "git" -> "Git"
                                        "remote" -> uiResources.getString(R.string.mobile_remote_connections)
                                        "files" -> uiResources.getString(R.string.mobile_files)
                                        "remote-files" -> remoteFilesHostLabel.ifBlank { uiResources.getString(R.string.mobile_remote_host_files) }
                                        "codex" -> workspace?.agents?.selected?.label ?: "Codex"
                                        else -> workspace?.selected?.label ?: uiResources.getString(R.string.mobile_terminal)
                                    }, style=MaterialTheme.typography.titleMedium, maxLines=1, overflow=TextOverflow.Ellipsis)
                                    val path = when(page) {
                                        "files", "remote", "git" -> ""
                                        "remote-files" -> remoteFilesShortPath
                                        "codex" -> workspace?.agents?.selected?.client?.displayDirectory.orEmpty()
                                        else -> workspace?.let { shortPath(it.selected?.cwd, it.runtime.home) }.orEmpty()
                                    }
                                    if (path.isNotEmpty()) Text(path, style=MaterialTheme.typography.bodySmall, color=MaterialTheme.colorScheme.onSurfaceVariant, maxLines=1, overflow=TextOverflow.Ellipsis)
                                }
                                if (page == "terminal") ToolIcon("git", "Git", workspace != null) { gitPath = null; navigate("git") }
                                if (page == "terminal") ToolIcon("plus", stringResource(R.string.mobile_new_terminal), workspace != null && workspace.sessions.size < 8) { onNewSession(); navigate("terminal") }
                            }
                            HorizontalDivider()
                            Box(Modifier.weight(1f)) {
                                pages.SaveableStateProvider(if (page == "codex") "codex-${workspace?.agents?.selected?.id}" else page) {
                                    when(page) {
                                        "git" -> if (workspace != null) GitWorkspace(workspace, gitPath ?: workspace.selected?.takeUnless { it.remote }?.cwd.orEmpty(), ssh = if (gitPath == null) workspace.selected?.gitHost else null)
                                        "remote" -> if (workspace != null) RemoteConnectionsPage(workspace, sessionLink, consumeLink, onTerminal = { navigate("terminal") }, onEnsureService = onEnsureService)
                                        "files" -> if (workspace != null) FileBrowserScreen(
                                            workspace,
                                            onGit = { gitPath = it.path; navigate("git") },
                                            onTerminal = { navigate("terminal") },
                                            navigationEnabled = !drawerVisible || expanded,
                                            onOpenRemoteSsh = { host ->
                                                remoteFilesSsh = host.copy(sessionId = "")
                                                remoteFilesRelayOrigin = null
                                                remoteFilesFollowActive = false
                                                remoteFilesReturnPage = "files"
                                                remoteFilesHostLabel = host.label
                                                remoteFilesShortPath = "~"
                                                page = "remote-files"
                                            },
                                            onOpenRemoteRelay = { origin ->
                                                remoteFilesSsh = null
                                                remoteFilesRelayOrigin = origin
                                                remoteFilesFollowActive = false
                                                remoteFilesReturnPage = "files"
                                                remoteFilesHostLabel = origin.removePrefix("https://")
                                                remoteFilesShortPath = "~"
                                                page = "remote-files"
                                            },
                                        )
                                        "remote-files" -> if (workspace != null) {
                                            val resolvedSsh = remoteFilesSsh ?: workspace.selected?.takeIf { it.remote }?.gitHost
                                            val resolvedRelay = remember(remoteFilesRelayOrigin) {
                                                remoteFilesRelayOrigin?.let { origin ->
                                                    RelayProfiles(appContext.applicationContext).read(origin)?.let { token ->
                                                        runCatching { RelayClient(origin, token) }.getOrNull()
                                                    }
                                                }
                                            }
                                            FilesWorkspace(
                                                workspace = workspace,
                                                path = "",
                                                ssh = resolvedSsh,
                                                relay = resolvedRelay,
                                                session = resolvedSsh?.sessionId.orEmpty(),
                                                followActive = remoteFilesFollowActive,
                                                onInsertPath = if (remoteFilesReturnPage == "terminal" && workspace.selected?.running == true) {
                                                    { text ->
                                                        workspace.selected?.terminal?.write(text)
                                                        page = "terminal"
                                                        true
                                                    }
                                                } else null,
                                                onLocationChange = { hostLabel, short ->
                                                    remoteFilesHostLabel = hostLabel
                                                    remoteFilesShortPath = short
                                                },
                                            )
                                        }
                                        "codex" -> workspace?.agents?.selected?.let { session ->
                                            CodexScreen(session.client, onTerminal={
                                                if(session.origin in workspace.sessions) workspace.select(session.origin)
                                                navigate("terminal")
                                            }, onAccounts={ accounts=true }, onClose={ workspace.agents.close(session); navigate("terminal") },
                                                onOpenFile={ workspace.files.openPath(it) }, onHistory={ workspace.agents.restoreHistory(session,it) })
                                        } ?: run { LaunchedEffect(workspace) { if(workspace != null) navigate("terminal") } }
                                        else -> TerminalScreen(workspace,onNewSession,onAiSettings={ if(workspace?.agents != null) accounts=true else aiSettings=true },
                                            onConversation={ workspace?.agents?.selected=it; navigate("codex") }, onRemoteList={ navigate("remote") }, runtimeProgress=runtimeProgress)
                                    }
                                }
                            }
                        }
                        if (!expanded && !drawerVisible) Box(Modifier.align(Alignment.CenterStart).fillMaxHeight().padding(start = WindowInsets.systemGestures.asPaddingValues().calculateLeftPadding(androidx.compose.ui.unit.LayoutDirection.Ltr)).width(12.dp).pointerInput(drawer) {
                            var distance=0f
                            detectHorizontalDragGestures(onDragStart={ distance=0f }, onHorizontalDrag={ change, amount ->
                                change.consume(); distance+=amount
                                if(distance > 48.dp.toPx()) { distance=Float.NEGATIVE_INFINITY; scope.launch { drawer.open() } }
                            })
                        })
                    }
                }
                if (expanded) Row(Modifier.fillMaxSize()) {
                    Surface(Modifier.width(256.dp).fillMaxHeight(), color=MaterialTheme.colorScheme.surface) {
                        Column(Modifier.safeDrawingPadding(), content=navigation)
                    }
                    VerticalDivider()
                    Box(Modifier.weight(1f)) { body() }
                } else ModalNavigationDrawer(drawerState=drawer, gesturesEnabled=drawerVisible, drawerContent={
                    ModalDrawerSheet(Modifier.width(304.dp).fillMaxHeight(), drawerContainerColor=MaterialTheme.colorScheme.surface, content=navigation)
                }, content=body)
                BackHandler(enabled=!drawerVisible && page=="remote-files") { page = remoteFilesReturnPage }
                BackHandler(enabled=!drawerVisible && page=="files" && workspace?.files?.selected==null && workspace?.files?.showingLocations==true) { navigate(lastWorkPage) }
                BackHandler(enabled=drawerVisible && !expanded) { scope.launch { drawer.close() } }
            }
        }
        workspace?.files?.selected?.let { entry ->
            key(entry.uri) {
                FileViewer(entry, onClose = { workspace.files.dismissSelection() }, onImport = if (entry.local) null else ({ workspace.files.requestImport(entry); navigate("files") }))
            }
        }
        closeTarget?.let { target ->
            AlertDialog(onDismissRequest = { closeTarget = null }, title = { Text("关闭 ${target.label}？") },
                text = { Text(if (target.remote) uiResources.getString(R.string.mobile_disconnects_ssh_and_removes_local_output_persistent_sessions_keep_running) else if (target.running) uiResources.getString(R.string.mobile_closing_this_terminal_stops_its_running_commands_and_removes_its) else uiResources.getString(R.string.mobile_remove_this_finished_terminal_and_its_output)) },
                confirmButton = { PrimaryButton(onClick = { workspace?.close(target); closeTarget = null }) { Text(stringResource(R.string.mobile_close_terminal)) } },
                dismissButton = { QuietButton(onClick = { closeTarget = null }) { Text(stringResource(R.string.mobile_keep)) } })
        }
        if (settings && !accounts && !aiSettings && workspace != null) SettingsPage(workspace, onAccounts={ accounts=true }, onModels={ aiSettings=true }) { settings=false }
        if (accounts && workspace != null) AccountsDialog(workspace) { accounts=false }
        if (aiSettings && workspace != null) AiSettingsDialog(workspace.suggestions.settings) { aiSettings = false }
        workspace?.agents?.launches?.firstOrNull()?.let { launch ->
            LaunchedEffect(launch) { rememberInterface = false; chosenInterface = "chat" }
            AlertDialog(onDismissRequest = { workspace.agents.answer(launch, "cancel") }, title = { Text(stringResource(R.string.mobile_how_do_you_want_to_open_codex)) }, text = {
                Column {
                    Text(shortPath(launch.cwd.path, workspace.runtime.home))
                    listOf("chat" to "对话界面（推荐）", "terminal" to "终端界面").forEach { (mode, label) ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            RadioButton(chosenInterface == mode, { chosenInterface = mode })
                            QuietButton(onClick = { chosenInterface = mode }) { Text(label) }
                        }
                    }
                    Row(Modifier.toggleable(rememberInterface, onValueChange = { rememberInterface = it }), verticalAlignment = Alignment.CenterVertically) { Checkbox(rememberInterface, null); Text(stringResource(R.string.mobile_remember_my_choice)) }
                }
            }, confirmButton = { PrimaryButton(onClick = { workspace.agents.answer(launch, chosenInterface, rememberInterface) }) { Text(stringResource(R.string.mobile_open)) } },
                dismissButton = { QuietButton(onClick = { workspace.agents.answer(launch, "cancel") }) { Text(stringResource(R.string.mobile_cancel)) } })
        }
        workspace?.agents?.error?.let { message ->
            AlertDialog(onDismissRequest = { workspace.agents.error = null }, title = { Text(stringResource(R.string.mobile_could_not_open_chat)) }, text = { Text(message) },
                confirmButton = { PrimaryButton(onClick = { workspace.agents.error = null }) { Text(stringResource(R.string.mobile_ok)) } })
        }
        // Back can reach the activity while focus is moving to the viewer's dialog.
        BackHandler(enabled = workspace?.files?.selected != null || (page == "codex" && !drawerVisible)) {
            if (workspace?.files?.selected != null) workspace.files.dismissSelection() else {
                workspace?.agents?.selected?.origin?.takeIf { it in workspace.sessions }?.let(workspace::select)
                navigate("terminal")
            }
        }
        if (help) HelpPage { help=false }
    }
}

@Composable
private fun NavigationRow(icon: String, title: String, detail: String, selected: Boolean, onClick: () -> Unit, onClose: (() -> Unit)? = null) {
    Surface(color=if(selected) MaterialTheme.colorScheme.secondaryContainer else MaterialTheme.colorScheme.surface,
        shape=MaterialTheme.shapes.small, modifier=Modifier.padding(horizontal=8.dp, vertical=2.dp)) {
        Row(Modifier.fillMaxWidth().heightIn(min=52.dp), verticalAlignment=Alignment.CenterVertically) {
            Row(Modifier.weight(1f).clickable(onClick=onClick).padding(horizontal=12.dp, vertical=10.dp), verticalAlignment=Alignment.CenterVertically, horizontalArrangement=Arrangement.spacedBy(12.dp)) {
                TermoveIcon(icon, tint=if(selected) AccentColor else MaterialTheme.colorScheme.onSurfaceVariant)
                Column(Modifier.weight(1f)) {
                    Text(title, color=if(selected) AccentColor else MaterialTheme.colorScheme.onSurface, maxLines=1, overflow=TextOverflow.Ellipsis)
                    if(detail.isNotBlank()) Text(detail, style=MaterialTheme.typography.bodySmall, color=MaterialTheme.colorScheme.onSurfaceVariant, maxLines=1, overflow=TextOverflow.Ellipsis)
                }
            }
            if(onClose != null) ToolIcon("close", "关闭 $title", onClick=onClose)
        }
    }
}
