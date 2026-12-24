package dev.termove.android.ui

import androidx.compose.ui.res.stringResource
import dev.termove.android.R

import android.content.Intent
import androidx.activity.compose.BackHandler
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import dev.termove.android.remote.RemoteConnection
import dev.termove.android.remote.RemoteConnections
import dev.termove.android.remote.SessionLink
import dev.termove.android.remote.RelayAddress
import dev.termove.android.remote.SshSessionInfo
import dev.termove.android.remote.SshSessionManager
import dev.termove.android.terminal.TerminalWorkspace
import kotlinx.coroutines.launch
import java.io.File
import java.util.UUID

@Composable
private fun RemoteField(label: String, value: String, update: (String) -> Unit) {
    OutlinedTextField(value, update, label = { Text(label) }, singleLine = true, modifier = Modifier.fillMaxWidth())
}

@Composable
private fun RemoteChoice(label: String, value: String, choices: List<Pair<String, String>>, select: (String) -> Unit) {
    val uiResources = androidx.compose.ui.platform.LocalContext.current.resources
    var open by remember { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(label, style = MaterialTheme.typography.labelLarge)
        Box {
            OutlinedButton(onClick = { open = true }, modifier = Modifier.fillMaxWidth().semantics { contentDescription = label }) {
                Text(choices.firstOrNull { it.first == value }?.second ?: uiResources.getString(R.string.mobile_choose), modifier = Modifier.weight(1f))
                Text("▾")
            }
            DropdownMenu(open, { open = false }, modifier = Modifier.heightIn(max = 360.dp)) {
                choices.forEach { (id, title) ->
                    DropdownMenuItem(text = { Text(title) }, onClick = { select(id); open = false })
                }
            }
        }
    }
}

@Composable
internal fun RemoteConnectionsPage(
    workspace: TerminalWorkspace,
    sessionLink: String? = null,
    consumeLink: () -> Unit = {},
    onTerminal: () -> Unit,
    onEnsureService: () -> Unit = {},
) {
    val uiResources = androidx.compose.ui.platform.LocalContext.current.resources
    val context = LocalContext.current
    val store = remember(workspace) { RemoteConnections(context, workspace.runtime.home) }
    var saved by remember { mutableStateOf(store.load()) }
    var selectedId by rememberSaveable { mutableStateOf(saved.lastOrNull()?.id.orEmpty()) }
    var editing by rememberSaveable { mutableStateOf(false) }
    var draft by rememberSaveable { mutableStateOf(RemoteConnection()) }
    var targetId by rememberSaveable { mutableStateOf("") }
    var jumpId by rememberSaveable { mutableStateOf("") }
    var advanced by rememberSaveable { mutableStateOf(false) }
    var help by rememberSaveable { mutableStateOf(false) }
    var remove by rememberSaveable { mutableStateOf(false) }
    var query by rememberSaveable { mutableStateOf("") }
    var relay by rememberSaveable { mutableStateOf(workspace.relay.panelOpen) }
    LaunchedEffect(relay) {
        if (relay) workspace.relay.panelOpen = true
    }
    var relaySeed by rememberSaveable { mutableStateOf("") }
    var relaySeedNonce by rememberSaveable { mutableIntStateOf(0) }
    var showImport by rememberSaveable { mutableStateOf(false) }
    var importText by rememberSaveable { mutableStateOf("") }
    val matches = saved.filter { (it.choiceLabel + " " + it.group).contains(query, ignoreCase = true) }
    val selected = matches.firstOrNull { it.id == selectedId }
    fun startEditing(connection: RemoteConnection) {
        draft = connection; targetId = ""; jumpId = ""; advanced = false; editing = true
    }
    var error by rememberSaveable { mutableStateOf<String?>(null) }
    var discard by rememberSaveable { mutableStateOf(false) }
    var replacement by rememberSaveable { mutableStateOf<String?>(null) }
    var pendingHosts by rememberSaveable { mutableStateOf(arrayListOf<RemoteConnection>()) }
    val scope = rememberCoroutineScope()
    val isEn = androidx.compose.ui.platform.LocalConfiguration.current.locales[0]?.language == "en"
    var touchHostId by remember { mutableStateOf<String?>(null) }
    var touchSessions by remember { mutableStateOf<List<SshSessionInfo>?>(null) }
    var touchBusy by remember { mutableStateOf(false) }
    var touchError by remember { mutableStateOf<String?>(null) }
    var touchNotice by remember { mutableStateOf<String?>(null) }
    var touchHistory by remember { mutableStateOf<Pair<SshSessionInfo, String>?>(null) }
    var touchTakeoverTarget by remember { mutableStateOf<Pair<RemoteConnection, SshSessionInfo>?>(null) }
    var touchEndTarget by remember { mutableStateOf<Pair<RemoteConnection, SshSessionInfo>?>(null) }
    LaunchedEffect(selectedId) {
        if (touchHostId != selectedId) {
            touchSessions = null
            touchError = null
            touchNotice = null
            touchHostId = selectedId
        }
    }
    fun loadTouchSessions(connection: RemoteConnection) {
        scope.launch {
            touchBusy = true
            touchError = null
            touchNotice = null
            touchHostId = connection.id
            val result = runCatching { store.prepare(connection) }.fold(
                onSuccess = { cfg -> SshSessionManager.listSessions(workspace.runtime, connection, cfg, isEn) },
                onFailure = { Result.failure(it) },
            )
            touchBusy = false
            result.onSuccess { list -> touchSessions = list }
                .onFailure { err -> touchError = err.message ?: if (isEn) "Failed to load sessions." else "加载会话失败。" }
        }
    }
    fun attachPersistentSession(connection: RemoteConnection, item: SshSessionInfo) {
        runCatching {
            val config = store.prepare(connection)
            val command = "command -v ssh >/dev/null 2>&1 || { echo '请返回远程连接页，先安装 SSH 工具。'; exit 127; }\n" +
                connection.sessionAttachScript(config, item.id, takeover = true)
            onEnsureService()
            workspace.createCommand(command, "${item.name} · ${connection.label}", remote = true).apply {
                gitHost = connection
                attachedHost = connection
                attachedSessionId = item.id
                attachedSessionName = item.name
                isPersistentAttach = true
            }
            onTerminal()
        }.onFailure { touchError = it.message }
    }
    BackHandler(enabled = editing && !discard) { discard = true }
    BackHandler(enabled = !editing && !relay) { onTerminal() }
    if (discard) AlertDialog(onDismissRequest = { discard = false }, title = { Text(stringResource(R.string.mobile_discard_this_unsaved_connection)) },
        confirmButton = { QuietButton(onClick = { editing = false; discard = false }) { Text(stringResource(R.string.mobile_discard_changes)) } },
        dismissButton = { QuietButton(onClick = { discard = false }) { Text(stringResource(R.string.mobile_keep_editing)) } })
    fun reviewLink(source: String) {
        if (source.trim().lowercase().startsWith("termove://relay/")) {
            runCatching { RelayAddress.parse(source) }
                .onSuccess {
                    relaySeed = source
                    relaySeedNonce++
                    workspace.relay.panelOpen = true
                    relay = true
                    editing = false
                    showImport = false
                    importText = ""
                    error = null
                }
                .onFailure { error = it.message }
            return
        }
        if (relay || workspace.relay.panelOpen) workspace.relay.close()
        workspace.relay.panelOpen = false
        relay = false
        runCatching { SessionLink.parse(source) }.onSuccess {
            startEditing(it); error = null; showImport = false; importText = ""
        }.onFailure { error = it.message ?: "无法读取连接链接" }
    }
    LaunchedEffect(sessionLink) {
        if (sessionLink != null) {
            if (relay || editing) replacement = sessionLink else reviewLink(sessionLink)
            consumeLink()
        }
    }
    replacement?.let { link ->
        AlertDialog(onDismissRequest = { replacement = null }, title = { Text(stringResource(R.string.mobile_open_a_new_pairing_link)) },
            text = { Text(stringResource(R.string.mobile_opening_the_link_disconnects_this_phone_from_its_relay)) },
            confirmButton = { QuietButton(onClick = { replacement = null; reviewLink(link) }) { Text(stringResource(R.string.mobile_open_new_connection)) } },
            dismissButton = { QuietButton(onClick = { replacement = null }) { Text(stringResource(R.string.mobile_stay_here)) } })
    }
    var tailscale by rememberSaveable { mutableStateOf(false) }
    var jumpKey by rememberSaveable { mutableStateOf(false) }
    val importKey = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) runCatching {
            val keys = File(workspace.runtime.home, ".ssh/keys").apply { mkdirs() }
            val bytes = context.contentResolver.openInputStream(uri)!!.use { input ->
                val buffer = ByteArray(1_048_577)
                var count = 0
                while (count < buffer.size) { val n = input.read(buffer, count, buffer.size - count); if (n < 0) break; count += n }
                check(count in 1..1_048_576) { "密钥文件为空或超过 1 MB" }
                buffer.copyOf(count)
            }
            val file = File(keys, UUID.randomUUID().toString()).apply {
                writeBytes(bytes); setReadable(false, false); setReadable(true, true); setWritable(false, false); setWritable(true, true)
            }
            draft = if (jumpKey) draft.copy(jumpIdentity = file.path) else draft.copy(identity = file.path)
        }.onFailure { error = it.message }
    }
    fun connect(connection: RemoteConnection, test: Boolean, codexHistory: Boolean = false) {
        runCatching {
            connection.validate()
            // Connecting and testing a saved profile do not reorder the host list.
            val config = store.prepare(connection)
            val command = "command -v ssh >/dev/null 2>&1 || { echo '请返回远程连接页，先安装 SSH 工具。'; exit 127; }\n" +
                if (codexHistory) connection.codexHistory(config) else connection.script(config, test)
            val label = if (codexHistory) "Codex 对话" else if (test) "检查" else "SSH"
            onEnsureService()
            workspace.createCommand(command, "$label · ${connection.label}", remote = true).gitHost = connection
            onTerminal()
        }.onFailure { error = it.message }
    }
    if (relay || workspace.relay.panelOpen) {
        PersonalRelayPanel(workspace, relaySeed, relaySeedNonce) {
            workspace.relay.panelOpen = false
            relay = false
            relaySeed = ""
        }
        return
    }
    Column(Modifier.fillMaxSize().imePadding().navigationBarsPadding().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (!editing) {
            Text(stringResource(R.string.mobile_connect_to_your_computer_or_server), style = MaterialTheme.typography.titleMedium)
            Text(stringResource(R.string.mobile_ssh_uses_the_login_on_this_phone_a_personal))
            if (saved.isEmpty()) {
                Text(stringResource(R.string.mobile_no_saved_hosts_add_a_computer_to_get_started), style = MaterialTheme.typography.bodyMedium)
            } else {
                RemoteField(uiResources.getString(R.string.mobile_search_hosts_or_groups), query) { query = it }
                if (matches.isEmpty()) Text(stringResource(R.string.mobile_no_matching_hosts_or_groups))
                matches.forEach { host ->
                    FilterChip(selected = selectedId == host.id, onClick = { selectedId = host.id; error = null }, label = { Text(host.choiceLabel) })
                    if (host.group.isNotBlank()) Text(host.group, style = MaterialTheme.typography.labelSmall)
                }
                selected?.let { connection ->
                    Text(connection.endpoint, style = MaterialTheme.typography.bodyMedium)
                    Text(connection.pathLabel, style = MaterialTheme.typography.bodySmall)
                    PrimaryButton(onClick = { connect(connection, false) }, enabled = workspace.sessions.size < 8, modifier = Modifier.fillMaxWidth()) {
                        Text(if (connection.sessionId.isBlank()) uiResources.getString(R.string.mobile_connect_and_list_sessions) else uiResources.getString(R.string.mobile_connect_and_preview_task))
                    }
                    OutlinedButton(
                        onClick = { loadTouchSessions(connection) },
                        enabled = !touchBusy,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text(
                            if (touchBusy) (if (isEn) "Loading persistent sessions…" else "正在读取持久会话…")
                            else if (isEn) "Manage sessions (touch UI)" else "触控管理持久会话（历史 / 接管 / 结束）"
                        )
                    }
                    touchNotice?.let { msg ->
                        Text(msg, color = AccentColor, style = MaterialTheme.typography.bodySmall)
                    }
                    touchError?.let { msg ->
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(msg, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                            QuietButton(onClick = { connect(connection, false) }, enabled = workspace.sessions.size < 8) {
                                Text(if (isEn) "Open interactive SSH terminal instead" else "改用交互式 SSH 终端")
                            }
                        }
                    }
                    touchSessions?.let { items ->
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                QuietButton(
                                    onClick = { loadTouchSessions(connection) },
                                    enabled = !touchBusy,
                                ) { Text(if (isEn) "Refresh" else "刷新") }
                                QuietButton(
                                    onClick = {
                                        scope.launch {
                                            touchBusy = true
                                            touchError = null
                                            val created = runCatching { store.prepare(connection) }.fold(
                                                onSuccess = { cfg -> SshSessionManager.createSession(workspace.runtime, connection, cfg, "Shell", isEn) },
                                                onFailure = { Result.failure(it) },
                                            )
                                            touchBusy = false
                                            created.onSuccess { info -> attachPersistentSession(connection, info) }
                                                .onFailure { err -> touchError = err.message }
                                        }
                                    },
                                    enabled = !touchBusy && workspace.sessions.size < 8,
                                ) { Text(if (isEn) "New persistent session" else "新建持久会话") }
                            }
                            if (items.isEmpty()) {
                                Text(
                                    if (isEn) "No persistent sessions on this host yet." else "此主机上暂无持久会话。",
                                    style = MaterialTheme.typography.bodySmall,
                                )
                            } else {
                                items.forEach { item ->
                                    ElevatedCard(modifier = Modifier.fillMaxWidth()) {
                                        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                            Text(
                                                "${item.name} · ${if (item.running) (if (isEn) "Running" else "运行中") else (if (isEn) "Ended" else "已结束")}",
                                                style = MaterialTheme.typography.titleSmall,
                                            )
                                            Text(
                                                "${item.controllerLabel(isEn)} · ${item.id.take(8)}",
                                                style = MaterialTheme.typography.bodySmall,
                                                color = MutedColor,
                                            )
                                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                                if (item.running) {
                                                    PrimaryButton(
                                                        onClick = { touchTakeoverTarget = connection to item },
                                                        enabled = !touchBusy && workspace.sessions.size < 8,
                                                    ) { Text(if (isEn) "Take over" else "接管") }
                                                }
                                                QuietButton(
                                                    onClick = {
                                                        scope.launch {
                                                            touchBusy = true
                                                            touchError = null
                                                            val hist = runCatching { store.prepare(connection) }.fold(
                                                                onSuccess = { cfg -> SshSessionManager.fetchHistory(workspace.runtime, connection, cfg, item.id, isEn) },
                                                                onFailure = { Result.failure(it) },
                                                            )
                                                            touchBusy = false
                                                            hist.onSuccess { text -> touchHistory = item to text }
                                                                .onFailure { err -> touchError = err.message }
                                                        }
                                                    },
                                                    enabled = !touchBusy,
                                                ) { Text(if (isEn) "History" else "历史") }
                                                if (item.running) {
                                                    QuietButton(
                                                        onClick = { touchEndTarget = connection to item },
                                                        enabled = !touchBusy,
                                                        colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error),
                                                    ) { Text(if (isEn) "End…" else "结束…") }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                    if (connection.sessionId.isNotBlank()) Text(stringResource(R.string.mobile_task) + connection.sessionId, style = MaterialTheme.typography.bodySmall)
                    if (dev.termove.android.BuildConfig.BUNDLED_AGENTS) {
                        Text(stringResource(R.string.mobile_codex_history_and_sign_in_belong_to_the_target), style = MaterialTheme.typography.bodySmall)
                        QuietButton(onClick = { connect(connection, false, codexHistory = true) }, enabled = workspace.sessions.size < 8) { Text(stringResource(R.string.mobile_continue_a_codex_chat_on_this_host)) }
                    }
                    QuietButton(onClick = {
                        val share = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, SessionLink.encode(connection))
                        context.startActivity(Intent.createChooser(share, "分享 SSH 连接地址"))
                    }) { Text(stringResource(R.string.mobile_share_connection_address)) }
                    Row {
                        QuietButton(onClick = { startEditing(connection); error = null }) { Text(stringResource(R.string.mobile_edit_connection)) }
                        QuietButton(onClick = { connect(connection, true) }, enabled = workspace.sessions.size < 8) { Text(stringResource(R.string.mobile_test_connection)) }
                        QuietButton(onClick = { remove = true }) { Text(stringResource(R.string.mobile_remove)) }
                    }
                }
            }
            QuietButton(onClick = { startEditing(RemoteConnection()); error = null }) { Text(stringResource(R.string.mobile_add_connection)) }
            QuietButton(onClick = { showImport = !showImport }) { Text(stringResource(R.string.mobile_import_connection_link)) }
            QuietButton(onClick = { relaySeed = ""; workspace.relay.panelOpen = true; relay = true }) { Text(stringResource(R.string.mobile_connect_to_personal_relay)) }
            if (showImport) {
                RemoteField(uiResources.getString(R.string.mobile_termove_connection_link), importText) { importText = it }
                QuietButton(onClick = { reviewLink(importText) }) { Text(stringResource(R.string.mobile_preview_connection)) }
            }
            HorizontalDivider()
            QuietButton(onClick = { tailscale = true }) { Text(stringResource(R.string.mobile_use_my_tailscale)) }
            QuietButton(onClick = { help = !help }) { Text(if (help) uiResources.getString(R.string.mobile_hide_connection_help) else uiResources.getString(R.string.mobile_connection_help)) }
            HostArchivePanel(saved, pendingHosts, { pendingHosts = ArrayList(it) }) { connection -> startEditing(connection); error = null }
            if (help) {
                QuietButton(onClick = {
                    runCatching { onEnsureService(); workspace.createCommand("pkg install ssh", "安装 SSH"); onTerminal() }.onFailure { error = it.message }
                }, enabled = workspace.sessions.size < 8) { Text(stringResource(R.string.mobile_install_ssh_tools)) }
                Text(stringResource(R.string.mobile_the_host_needs_a_recent_termove_helper_connect_to), style = MaterialTheme.typography.bodySmall)
                Text(stringResource(R.string.mobile_verify_the_host_fingerprint_enter_credentials_in_the_terminal), style = MaterialTheme.typography.bodySmall)
            }
        } else {
            Text(if (saved.any { it.id == draft.id }) uiResources.getString(R.string.mobile_edit_connection) else uiResources.getString(R.string.mobile_add_connection), style = MaterialTheme.typography.titleMedium)
            RemoteChoice(stringResource(R.string.mobile_connection_method), draft.mode, listOf("direct" to "直接 SSH 到远端主机", "jump" to "经我的 Mac / 跳板机连接远端", "mac" to "SSH 到 Mac，接管 Mac 本机任务")) {
                draft = draft.copy(mode = it)
            }
            if (saved.isNotEmpty()) {
                RemoteChoice(uiResources.getString(R.string.mobile_target_host), targetId, listOf("" to "手动填写主机") + saved.map { it.id to it.choiceLabel }) { id ->
                    targetId = id
                    saved.firstOrNull { it.id == id }?.let { draft = draft.withTarget(it) }
                }
            }
            if (targetId.isEmpty()) {
                RemoteField(if (draft.mode == "mac") uiResources.getString(R.string.mobile_mac_address_or_tailscale_ip) else uiResources.getString(R.string.mobile_target_host_address), draft.host) { draft = draft.copy(host = it.trim()) }
                RemoteField(uiResources.getString(R.string.mobile_target_ssh_username), draft.user) { draft = draft.copy(user = it.trim()) }
                Text(stringResource(R.string.mobile_you_can_change_the_target_ssh_user_sign_in),style=MaterialTheme.typography.bodySmall)
                QuietButton(onClick = { jumpKey = false; importKey.launch(arrayOf("*/*")) }) {
                    Text(if (draft.identity.isBlank()) uiResources.getString(R.string.mobile_choose_target_ssh_identity_optional) else uiResources.getString(R.string.mobile_change_target_ssh_identity))
                }
                if (draft.identity.isNotBlank()) Text("已选择：${File(draft.identity).name}", style = MaterialTheme.typography.bodySmall)
            } else Text(draft.endpoint, style = MaterialTheme.typography.bodyMedium)
            if (draft.mode == "jump") {
                HorizontalDivider()
                val jumps = saved.filter { it.mode != "jump" }
                RemoteChoice("Mac / 跳板机", jumpId, listOf("" to "手动填写跳板机") + jumps.map { it.id to it.choiceLabel }) { id ->
                    jumpId = id
                    jumps.firstOrNull { it.id == id }?.let { draft = draft.withJump(it) }
                }
                if (jumpId.isEmpty()) {
                    RemoteField(uiResources.getString(R.string.mobile_mac_host_or_tailscale_ip), draft.jumpHost) { draft = draft.copy(jumpHost = it.trim()) }
                    RemoteField(uiResources.getString(R.string.mobile_mac_ssh_username), draft.jumpUser) { draft = draft.copy(jumpUser = it.trim()) }
                    QuietButton(onClick = { jumpKey = true; importKey.launch(arrayOf("*/*")) }) {
                        Text(if (draft.jumpIdentity.isBlank()) uiResources.getString(R.string.mobile_choose_jump_host_ssh_identity_optional) else uiResources.getString(R.string.mobile_change_jump_host_ssh_identity))
                    }
                    if (draft.jumpIdentity.isNotBlank()) Text("已选择：${File(draft.jumpIdentity).name}", style = MaterialTheme.typography.bodySmall)
                } else Text("${draft.jumpUser}@${draft.jumpHost}:${draft.jumpPort}", style = MaterialTheme.typography.bodyMedium)
                Text(stringResource(R.string.mobile_enable_remote_login_and_forwarding_on_the_mac_the), style = MaterialTheme.typography.bodySmall)
            }
            QuietButton(onClick = { advanced = !advanced }) { Text(if (advanced) uiResources.getString(R.string.mobile_hide_advanced_options) else uiResources.getString(R.string.mobile_advanced_options_names_ports_and_key_paths)) }
            if (advanced) {
                RemoteField(uiResources.getString(R.string.mobile_connection_name_optional), draft.name) { draft = draft.copy(name = it) }
                RemoteField(uiResources.getString(R.string.mobile_host_group_optional), draft.group) { draft = draft.copy(group = it) }
                RemoteChoice("目标主机系统", draft.platform, listOf("posix" to "macOS / Linux", "windows" to "Windows")) { draft = draft.copy(platform = it) }
                RemoteField(uiResources.getString(R.string.mobile_target_port), draft.port) { draft = draft.copy(port = it) }
                RemoteField(uiResources.getString(R.string.mobile_target_identity_file_optional), draft.identity) { draft = draft.copy(identity = it) }
                if (draft.mode == "jump") {
                    RemoteField(uiResources.getString(R.string.mobile_jump_host_port), draft.jumpPort) { draft = draft.copy(jumpPort = it) }
                    RemoteField(uiResources.getString(R.string.mobile_jump_host_identity_file_optional), draft.jumpIdentity) { draft = draft.copy(jumpIdentity = it) }
                }
            }
            if (draft.sessionId.isNotBlank()) {
                Text(stringResource(R.string.mobile_linked_task) + draft.sessionId + "。使用本机 SSH 凭据验证后可先预览，再决定是否接管。")
                QuietButton(onClick = { draft = draft.copy(sessionId = "") }) { Text(stringResource(R.string.mobile_unlink_task)) }
            }
            Text(stringResource(R.string.mobile_ssh_defaults_to_port_22_passwords_and_passphrases_are), style = MaterialTheme.typography.bodySmall)
            PrimaryButton(onClick = {
                runCatching {
                    store.save(draft); saved = store.load(); selectedId = draft.id; editing = false; error = null
                    pendingHosts = ArrayList(pendingHosts.filterNot { it.id == draft.id })
                }.onFailure { error = it.message }
            }, modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.mobile_save_connection)) }
            QuietButton(onClick = { discard = true }) { Text(stringResource(R.string.mobile_cancel)) }
        }
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        Spacer(Modifier.height(32.dp))
    }
    touchHistory?.let { (item, text) ->
        AlertDialog(
            onDismissRequest = { touchHistory = null },
            title = { Text("${item.name} · ${if (isEn) "History" else "会话历史"}") },
            text = {
                Text(
                    text.ifBlank { if (isEn) "(No output captured yet)" else "（暂无历史输出）" },
                    modifier = Modifier.heightIn(max = 360.dp).verticalScroll(rememberScrollState()),
                    fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace,
                    style = MaterialTheme.typography.bodySmall,
                )
            },
            confirmButton = {
                QuietButton(onClick = { touchHistory = null }) {
                    Text(if (isEn) "Close" else "关闭")
                }
            },
        )
    }
    touchTakeoverTarget?.let { (conn, item) ->
        AlertDialog(
            onDismissRequest = { touchTakeoverTarget = null },
            title = { Text(if (isEn) "Take over \"${item.name}\"?" else "接管持久会话「${item.name}」？") },
            text = {
                Text(
                    if (isEn) {
                        "Current controller: ${item.controllerLabel(true)}. Taking over transfers control to this phone; the previous controller will not reclaim it automatically."
                    } else {
                        "当前控制状态：${item.controllerLabel(false)}。接管后将由本机控制，原设备不会自动抢回。"
                    }
                )
            },
            confirmButton = {
                PrimaryButton(onClick = {
                    touchTakeoverTarget = null
                    attachPersistentSession(conn, item)
                }) { Text(if (isEn) "Take over" else "确认接管") }
            },
            dismissButton = {
                QuietButton(onClick = { touchTakeoverTarget = null }) {
                    Text(stringResource(R.string.mobile_cancel))
                }
            },
        )
    }
    touchEndTarget?.let { (conn, item) ->
        AlertDialog(
            onDismissRequest = { touchEndTarget = null },
            title = { Text(if (isEn) "End persistent session \"${item.name}\"?" else "确认结束持久会话「${item.name}」？") },
            text = {
                Text(
                    if (isEn) {
                        "Session ID: ${item.id}. This terminates the shell and running processes inside this session on ${conn.label} and cannot be undone."
                    } else {
                        "会话 ID：${item.id}。此操作将终止主机 ${conn.label} 上该会话的 Shell 与运行中进程且不可撤销。"
                    }
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        touchEndTarget = null
                        scope.launch {
                            touchBusy = true
                            touchError = null
                            val ended = runCatching { store.prepare(conn) }.fold(
                                onSuccess = { cfg -> SshSessionManager.endSession(workspace.runtime, conn, cfg, item.id, isEn) },
                                onFailure = { Result.failure(it) },
                            )
                            touchBusy = false
                            ended.onSuccess {
                                touchNotice = if (isEn) "Ended session \"${item.name}\"." else "已结束会话「${item.name}」。"
                                loadTouchSessions(conn)
                            }.onFailure { err ->
                                touchError = err.message ?: if (isEn) "Failed to end session." else "结束会话失败。"
                            }
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                ) { Text(if (isEn) "End session" else "确认结束") }
            },
            dismissButton = {
                QuietButton(onClick = { touchEndTarget = null }) {
                    Text(stringResource(R.string.mobile_cancel))
                }
            },
        )
    }
    if (remove && selected != null) AlertDialog(onDismissRequest = { remove = false }, title = { Text("移除 ${selected.label}？") },
        text = { Text(stringResource(R.string.mobile_this_removes_the_saved_connection_host_tasks_and_private)) },
        confirmButton = { QuietButton(onClick = {
            runCatching { store.delete(selected); saved = store.load(); selectedId = saved.lastOrNull()?.id.orEmpty() }.onFailure { error = it.message }
            remove = false
        }) { Text(stringResource(R.string.mobile_remove_connection)) } }, dismissButton = { QuietButton(onClick = { remove = false }) { Text(stringResource(R.string.mobile_cancel)) } })
    if (tailscale) AlertDialog(onDismissRequest = { tailscale = false }, title = { Text(stringResource(R.string.mobile_use_your_own_tailscale)) }, text = {
        Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(stringResource(R.string.mobile_step_1_install_tailscale_on_your_phone_and_mac_sign))
            Text(stringResource(R.string.mobile_step_2_connect_in_tailscale_and_accept_the_android_vpn))
            Text(stringResource(R.string.mobile_step_3_return_to_termove_and_enter_the_mac_tailscale))
            Text(stringResource(R.string.mobile_termove_never_receives_your_tailscale_password_test_ssh_to))
        }
    }, confirmButton = { PrimaryButton(onClick = {
        runCatching {
            val intent = context.packageManager.getLaunchIntentForPackage("com.tailscale.ipn") ?: Intent(Intent.ACTION_VIEW, Uri.parse("https://tailscale.com/download/android"))
            context.startActivity(intent)
        }.onFailure { error = "无法打开 Tailscale，请手动安装或打开官方应用。" }
    }) { Text(stringResource(R.string.mobile_install_or_open_tailscale)) } }, dismissButton = { QuietButton(onClick = { tailscale = false }) { Text(stringResource(R.string.mobile_back_to_connection_test)) } })
}
