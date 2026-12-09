package dev.termove.android.ui

import android.content.Intent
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
import dev.termove.android.terminal.TerminalWorkspace
import java.io.File
import java.util.UUID

@Composable
private fun RemoteField(label: String, value: String, update: (String) -> Unit) {
    OutlinedTextField(value, update, label = { Text(label) }, singleLine = true, modifier = Modifier.fillMaxWidth())
}

@Composable
private fun RemoteChoice(label: String, value: String, choices: List<Pair<String, String>>, select: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(label, style = MaterialTheme.typography.labelLarge)
        Box {
            OutlinedButton(onClick = { open = true }, modifier = Modifier.fillMaxWidth().semantics { contentDescription = label }) {
                Text(choices.firstOrNull { it.first == value }?.second ?: "请选择", modifier = Modifier.weight(1f))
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
internal fun RemoteConnectionsPage(workspace: TerminalWorkspace, onTerminal: () -> Unit) {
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
    val selected = saved.firstOrNull { it.id == selectedId }
    fun startEditing(connection: RemoteConnection) {
        draft = connection; targetId = ""; jumpId = ""; advanced = false; editing = true
    }
    var error by remember { mutableStateOf<String?>(null) }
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
    fun connect(connection: RemoteConnection, test: Boolean) {
        runCatching {
            connection.validate()
            store.save(connection); saved = store.load()
            workspace.createCommand(connection.script(store.prepare(connection), test), "${if (test) "检查" else "SSH"} · ${connection.label}", remote = true)
            onTerminal()
        }.onFailure { error = it.message }
    }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (!editing) {
            Text("连接自己的电脑或服务器", style = MaterialTheme.typography.titleMedium)
            Text("选择已保存的连接，继续主机上的任务。")
            if (saved.isEmpty()) {
                Text("还没有连接，先添加一台主机。之后直接选择即可。", style = MaterialTheme.typography.bodyMedium)
            } else {
                RemoteChoice("选择连接", selectedId, saved.map { it.id to it.choiceLabel }) {
                    selectedId = it; error = null
                }
                selected?.let { connection ->
                    Text(connection.endpoint, style = MaterialTheme.typography.bodyMedium)
                    Text(connection.pathLabel, style = MaterialTheme.typography.bodySmall)
                    PrimaryButton(onClick = { connect(connection, false) }, enabled = workspace.sessions.size < 8, modifier = Modifier.fillMaxWidth()) {
                        Text("连接并查看会话")
                    }
                    Row {
                        QuietButton(onClick = { startEditing(connection); error = null }) { Text("编辑连接") }
                        QuietButton(onClick = { connect(connection, true) }, enabled = workspace.sessions.size < 8) { Text("测试连接") }
                        QuietButton(onClick = { remove = true }) { Text("移除") }
                    }
                }
            }
            QuietButton(onClick = { startEditing(RemoteConnection()); error = null }) { Text("添加连接") }
            HorizontalDivider()
            QuietButton(onClick = { tailscale = true }) { Text("使用我的 Tailscale") }
            QuietButton(onClick = { help = !help }) { Text(if (help) "收起连接帮助" else "首次使用与连接帮助") }
            if (help) {
                QuietButton(onClick = {
                    runCatching { workspace.createCommand("pkg install ssh", "安装 SSH"); onTerminal() }.onFailure { error = it.message }
                }, enabled = workspace.sessions.size < 8) { Text("安装 SSH 工具") }
                Text("目标主机需有新版 Termove：服务器先用桌面连接一次；Mac 本机在桌面 Cross-device sessions 创建持久会话，并开启系统远程登录。", style = MaterialTheme.typography.bodySmall)
                Text("首次连接请核对指纹，密码和私钥口令在终端输入。连接后按编号接管，n 新建，h 编号看历史，k 编号结束任务。Ctrl + ] 后按 d 断开，关闭手机终端也只断开连接。", style = MaterialTheme.typography.bodySmall)
            }
        } else {
            Text(if (saved.any { it.id == draft.id }) "编辑连接" else "添加连接", style = MaterialTheme.typography.titleMedium)
            RemoteChoice("连接方式", draft.mode, listOf("direct" to "直接 SSH 到远端主机", "jump" to "经我的 Mac / 跳板机连接远端", "mac" to "SSH 到 Mac，接管 Mac 本机任务")) {
                draft = draft.copy(mode = it)
            }
            if (saved.isNotEmpty()) {
                RemoteChoice("目标主机", targetId, listOf("" to "手动填写主机") + saved.map { it.id to it.choiceLabel }) { id ->
                    targetId = id
                    saved.firstOrNull { it.id == id }?.let { draft = draft.withTarget(it) }
                }
            }
            if (targetId.isEmpty()) {
                RemoteField(if (draft.mode == "mac") "Mac 的地址 / Tailscale IP" else "目标主机地址", draft.host) { draft = draft.copy(host = it.trim()) }
                RemoteField("目标主机的 SSH 用户名", draft.user) { draft = draft.copy(user = it.trim()) }
                QuietButton(onClick = { jumpKey = false; importKey.launch(arrayOf("*/*")) }) {
                    Text(if (draft.identity.isBlank()) "选择目标私钥（可选）" else "更换目标私钥")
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
                    RemoteField("Mac 地址 / Tailscale IP", draft.jumpHost) { draft = draft.copy(jumpHost = it.trim()) }
                    RemoteField("Mac 的 SSH 用户名", draft.jumpUser) { draft = draft.copy(jumpUser = it.trim()) }
                    QuietButton(onClick = { jumpKey = true; importKey.launch(arrayOf("*/*")) }) {
                        Text(if (draft.jumpIdentity.isBlank()) "选择跳板私钥（可选）" else "更换跳板私钥")
                    }
                    if (draft.jumpIdentity.isNotBlank()) Text("已选择：${File(draft.jumpIdentity).name}", style = MaterialTheme.typography.bodySmall)
                } else Text("${draft.jumpUser}@${draft.jumpHost}:${draft.jumpPort}", style = MaterialTheme.typography.bodyMedium)
                Text("Mac 需开启远程登录并允许转发；目标主机仍需自己的登录权限。", style = MaterialTheme.typography.bodySmall)
            }
            QuietButton(onClick = { advanced = !advanced }) { Text(if (advanced) "收起高级选项" else "高级选项 · 名称、端口与密钥路径") }
            if (advanced) {
                RemoteField("连接名称（可选）", draft.name) { draft = draft.copy(name = it) }
                RemoteField("目标端口", draft.port) { draft = draft.copy(port = it) }
                RemoteField("目标密钥文件（可选）", draft.identity) { draft = draft.copy(identity = it) }
                if (draft.mode == "jump") {
                    RemoteField("跳板端口", draft.jumpPort) { draft = draft.copy(jumpPort = it) }
                    RemoteField("跳板密钥文件（可选）", draft.jumpIdentity) { draft = draft.copy(jumpIdentity = it) }
                }
            }
            Text("默认 SSH 端口为 22。密码和私钥口令连接时再输入，不保存。", style = MaterialTheme.typography.bodySmall)
            PrimaryButton(onClick = {
                runCatching {
                    store.save(draft); saved = store.load(); selectedId = draft.id; editing = false; error = null
                }.onFailure { error = it.message }
            }, modifier = Modifier.fillMaxWidth()) { Text("保存连接") }
            QuietButton(onClick = { editing = false; error = null }) { Text("取消") }
        }
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        Spacer(Modifier.height(32.dp))
    }
    if (remove && selected != null) AlertDialog(onDismissRequest = { remove = false }, title = { Text("移除 ${selected.label}？") },
        text = { Text("仅移除这条保存的连接，主机上的任务和私钥文件不会删除。") },
        confirmButton = { QuietButton(onClick = {
            runCatching { store.delete(selected); saved = store.load(); selectedId = saved.lastOrNull()?.id.orEmpty() }.onFailure { error = it.message }
            remove = false
        }) { Text("移除连接") } }, dismissButton = { QuietButton(onClick = { remove = false }) { Text("取消") } })
    if (tailscale) AlertDialog(onDismissRequest = { tailscale = false }, title = { Text("使用自己的 Tailscale") }, text = {
        Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("1. 手机和 Mac 安装官方 Tailscale，登录自己的账号，加入同一个网络并允许设备互访。")
            Text("2. 在 Tailscale 中开启连接，并接受安卓系统 VPN 提示。已有其他 VPN 时可能需要先断开。")
            Text("3. 返回 Termove，选择已保存的 Mac 连接；首次添加时使用它的 Tailscale IP 或域名，再点测试连接。Tailscale 登录不代替 SSH 授权。")
            Text("Termove 不接收 Tailscale 密码；是否连通以实际 SSH 连接结果为准。")
        }
    }, confirmButton = { PrimaryButton(onClick = {
        runCatching {
            val intent = context.packageManager.getLaunchIntentForPackage("com.tailscale.ipn") ?: Intent(Intent.ACTION_VIEW, Uri.parse("https://tailscale.com/download/android"))
            context.startActivity(intent)
        }.onFailure { error = "无法打开 Tailscale，请手动安装或打开官方应用。" }
    }) { Text("安装 / 打开 Tailscale") } }, dismissButton = { QuietButton(onClick = { tailscale = false }) { Text("返回检查连接") } })
}
