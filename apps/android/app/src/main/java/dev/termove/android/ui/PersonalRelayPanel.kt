package dev.termove.android.ui

import androidx.compose.ui.res.stringResource
import dev.termove.android.R

import android.content.ClipboardManager
import android.os.Handler
import android.os.Looper
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import dev.termove.android.remote.*
import dev.termove.android.terminal.TerminalWorkspace
import java.util.concurrent.atomic.AtomicLong
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject

@Composable
internal fun PersonalRelayPanel(workspace: TerminalWorkspace, seed: String, close: () -> Unit) {
    val uiResources = androidx.compose.ui.platform.LocalContext.current.resources
    val ctx = LocalContext.current
    val focus = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    val previewPosition = remember { BringIntoViewRequester() }
    val profiles = remember { RelayProfiles(ctx) }
    val scope = rememberCoroutineScope()
    val epoch = remember { AtomicLong() }
    val main = remember { Handler(Looper.getMainLooper()) }
    var addresses by remember { mutableStateOf(profiles.addresses()) }
    var address by remember { mutableStateOf("") }
    var target by remember { mutableStateOf("") }
    var typed by remember { mutableStateOf("") }
    var client by remember { mutableStateOf<RelayClient?>(null) }
    var tasks by remember { mutableStateOf(emptyList<RelayTask>()) }
    var selected by remember { mutableStateOf<RelayTask?>(null) }
    var preview by remember { mutableStateOf<String?>(null) }
    var socket by remember { mutableStateOf<WebSocket?>(null) }
    var frame by remember { mutableStateOf("") }
    var command by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    var history by remember { mutableStateOf<String?>(null) }
    var forget by remember { mutableStateOf(false) }
    var pasteText by remember { mutableStateOf<String?>(null) }
    var pasteExpanded by remember { mutableStateOf(false) }
    var relayView by remember { mutableStateOf<RelayTerminal?>(null) }
    fun openPastePreview(value: String) {
        if (value.isNotEmpty()) {
            pasteExpanded = false
            pasteText = value
        }
    }
    fun detach() {
        epoch.incrementAndGet()
        socket?.send("""{"op":"detach"}""")
        socket?.close(1000, "detach")
        socket = null
        relayView = null
        pasteText = null
        pasteExpanded = false
        frame = ""
        command = ""
        busy = false
    }
    fun reset(value: String, id: String = "") {
        detach()
        address = value
        target = id
        typed = ""
        client = null
        tasks = emptyList()
        selected = null
        preview = null
        forget = false
        message = ""
    }
    LaunchedEffect(seed) {
        if (seed.isNotEmpty())
            runCatching { RelayAddress.parse(seed) }
                .onSuccess { reset(it.origin, it.task) }
                .onFailure { message = it.message ?: "无效的中继链接" }
    }
    DisposableEffect(Unit) {
        onDispose {
            epoch.incrementAndGet()
            socket?.cancel()
        }
    }
    BackHandler {
        if (socket != null) {
            detach()
            message = "已断开，任务继续留在主机。"
        } else close()
    }
    fun showPreview(task: RelayTask) {
        val current = client ?: return
        val version = epoch.incrementAndGet()
        busy = true
        selected = task
        preview = null
        message = ""
        scope.launch {
            try {
                val text = withContext(Dispatchers.IO) { current.preview(task.id) }
                if (epoch.get() == version) preview = text
            } catch (e: Exception) {
                if (epoch.get() == version) message = e.message ?: "无法预览"
            } finally {
                if (epoch.get() == version) busy = false
            }
        }
    }
    fun connect() {
        keyboard?.hide()
        focus.clearFocus()
        val version = epoch.incrementAndGet()
        val source = address
        val credential = typed
        busy = true
        message = ""
        client = null
        selected = null
        preview = null
        tasks = emptyList()
        scope.launch {
            try {
                val (connected, list) =
                    withContext(Dispatchers.IO) {
                        val origin = RelayAddress.origin(source)
                        val token =
                            credential.ifEmpty {
                                profiles.read(origin)
                                    ?: throw IllegalArgumentException("请先输入此中继为本设备单独生成的凭据")
                            }
                        val relay = RelayClient(origin, token)
                        val result = relay.sessions()
                        if (credential.isNotEmpty() && epoch.get() == version)
                            profiles.save(origin, credential)
                        relay to result
                    }
                if (epoch.get() != version) return@launch
                client = connected
                address = connected.origin
                typed = ""
                addresses = profiles.addresses()
                tasks = list
                if (target.isNotEmpty()) {
                    val found = list.find { it.id == target }
                    if (found != null) showPreview(found) else message = "指定任务已结束或未列出，请从会话列表选择。"
                } else if (list.isEmpty()) message = "此主机还没有持久会话。"
            } catch (e: Exception) {
                if (epoch.get() == version) message = e.message ?: "连接失败"
            } finally {
                if (epoch.get() == version) busy = false
            }
        }
    }
    fun attach() {
        val current = client ?: return
        val task = selected ?: return
        val version = epoch.incrementAndGet()
        var attached = false
        busy = true
        message = "正在接管…"
        val listener =
            object : WebSocketListener() {
                override fun onMessage(webSocket: WebSocket, text: String) {
                    if (text.length > RelayClient.maxFrame) {
                        webSocket.close(1009, "frame too large")
                        return
                    }
                    val event = runCatching { JSONObject(text) }.getOrNull() ?: return
                    main.post {
                        if (epoch.get() != version) return@post
                        when (event.optString("type")) {
                            "attached",
                            "frame" -> {
                                attached = true
                                busy = false
                                frame = event.optString("data")
                                message = "已接管"
                            }
                            "ended" -> {
                                detach()
                                message = "任务已结束。"
                            }
                        }
                    }
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    main.post {
                        if (epoch.get() == version) {
                            detach()
                            preview = null
                            message =
                                if (response?.code == 401) "设备凭据无效或已撤销"
                                else if (attached) "连接已断开，请刷新核对网络和授权。" else "无法接管，请检查主机连接及设备授权。"
                        }
                    }
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    main.post {
                        if (epoch.get() == version) {
                            detach()
                            preview = null
                            message = "已断开，请刷新核对当前控制设备和授权。"
                        }
                    }
                }
            }
        socket = current.attach(task.id, 80, 24, listener)
    }
    fun send(value: String) {
        if (value.toByteArray(Charsets.UTF_8).size > 32768) {
            message = "输入过长"
            return
        }
        if (socket?.send(JSONObject().put("op", "input").put("data", value).toString()) != true)
            message = "未能发送输入。"
    }
    val stored = runCatching { RelayAddress.origin(address) in addresses }.getOrDefault(false)
    Column(
        Modifier.fillMaxSize().imePadding().navigationBarsPadding().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(9.dp),
    ) {
        Text(stringResource(R.string.mobile_personal_relay_device), style = MaterialTheme.typography.titleMedium)
        if (socket == null) {
            Text(stringResource(R.string.mobile_use_the_individual_credential_enrolled_for_this_phone_the))
            if (addresses.isNotEmpty()) {
                Text(stringResource(R.string.mobile_saved_relays))
                addresses.forEach { item ->
                    QuietButton(onClick = { reset(item) }, enabled = !busy) { Text(item) }
                }
            }
            OutlinedTextField(
                address,
                { reset(it) },
                label = { Text(stringResource(R.string.mobile_relay_https_address)) },
                singleLine = true,
                enabled = !busy,
                modifier = Modifier.fillMaxWidth(),
            )
            if (target.isNotEmpty()) Text(stringResource(R.string.mobile_paired_task) + target)
            OutlinedTextField(
                typed,
                { typed = it },
                label = { Text(if (stored) uiResources.getString(R.string.mobile_saved_credential_enter_a_new_value_to_replace_it) else uiResources.getString(R.string.mobile_credential_for_this_device)) },
                singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                keyboardOptions =
                    KeyboardOptions(
                        keyboardType = KeyboardType.Password,
                        autoCorrectEnabled = false,
                    ),
                enabled = !busy,
                modifier = Modifier.fillMaxWidth(),
            )
            PrimaryButton(
                onClick = ::connect,
                enabled = !busy && address.isNotBlank() && (typed.isNotBlank() || stored),
            ) {
                Text(if (client == null) uiResources.getString(R.string.mobile_verify_and_list_sessions) else uiResources.getString(R.string.mobile_refresh_sessions))
            }
            if (stored)
                QuietButton(onClick = { forget = true }, enabled = !busy) { Text(stringResource(R.string.mobile_remove_credential_from_this_phone)) }
            tasks.forEach { task ->
                QuietButton(onClick = { showPreview(task) }, enabled = !busy) {
                    Text(
                        task.name +
                            " · " +
                            (if (task.running) "运行中" else "已结束") +
                            (if (task.controller.isBlank()) "" else " · " + task.controller)
                    )
                }
            }
            if (preview != null && selected != null) {
                LaunchedEffect(selected?.id, preview) { previewPosition.bringIntoView() }
                Text(
                    "预览 · " + selected!!.name,
                    modifier = Modifier.bringIntoViewRequester(previewPosition),
                )
                Text(
                    preview!!.takeLast(12000),
                    fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace,
                    modifier = Modifier.heightIn(max = 220.dp).verticalScroll(rememberScrollState()),
                )
                if (selected!!.running)
                    PrimaryButton(onClick = ::attach, enabled = !busy) { Text(stringResource(R.string.mobile_take_control_and_disconnect_the_previous_controller)) }
            }
        } else {
            Text((selected?.name ?: uiResources.getString(R.string.mobile_session)) + " · " + address)
            AndroidView(
                factory = {
                    RelayTerminal(it, workspace).also { view ->
                        relayView = view
                    }
                },
                update = { view ->
                    relayView = view
                    view.input = ::send
                    view.pastePreview = ::openPastePreview
                    view.resized = { c, r ->
                        socket?.send(
                            JSONObject()
                                .put("op", "resize")
                                .put("cols", c)
                                .put("rows", r)
                                .toString()
                        )
                    }
                    view.frame(frame)
                },
                modifier = Modifier.fillMaxWidth().height((androidx.compose.ui.platform.LocalConfiguration.current.screenHeightDp * .63f).dp.coerceAtLeast(220.dp)),
            )
            QuietButton(onClick = {
                val active = client ?: return@QuietButton
                val id = selected?.id ?: return@QuietButton
                scope.launch {
                    runCatching { withContext(Dispatchers.IO) { active.preview(id) } }
                        .onSuccess { history = it }.onFailure { message = it.message.orEmpty() }
                }
            }) { Text(stringResource(R.string.mobile_view_host_scrollback)) }
            OutlinedTextField(
                command,
                { next ->
                    if (shouldPreviewRelayImeText(next)) {
                        openPastePreview(next)
                    } else {
                        command = next
                    }
                },
                label = { Text(stringResource(R.string.mobile_terminal_input)) },
                singleLine = true,
                enabled = !busy,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                keyboardActions =
                    KeyboardActions(
                        onSend = {
                            send(command + "\r")
                            command = ""
                        }
                    ),
                modifier = Modifier.fillMaxWidth(),
            )
            Row {
                QuietButton(
                    onClick = {
                        send(command + "\r")
                        command = ""
                    },
                    enabled = !busy,
                ) {
                    Text(stringResource(R.string.mobile_send_2))
                }
                QuietButton(
                    onClick = {
                        val clip = ctx.getSystemService(ClipboardManager::class.java)?.primaryClip
                        val clipText = clip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(ctx)?.toString()
                        if (!clipText.isNullOrEmpty()) openPastePreview(clipText)
                    },
                    enabled = !busy,
                ) {
                    Text("Paste")
                }
                QuietButton(onClick = { send("\u0003") }, enabled = !busy) { Text("Ctrl+C") }
                QuietButton(onClick = { send("\u001b") }, enabled = !busy) { Text("Esc") }
                QuietButton(onClick = { send("\t") }, enabled = !busy) { Text("Tab") }
            }
            Row {
                listOf("↑" to "\u001b[A", "↓" to "\u001b[B", "←" to "\u001b[D", "→" to "\u001b[C")
                    .forEach { (label, key) ->
                        QuietButton(onClick = { send(key) }, enabled = !busy) { Text(label) }
                    }
            }
            QuietButton(
                onClick = {
                    detach()
                    message = "已断开，任务继续留在主机。"
                }
            ) {
                Text(stringResource(R.string.mobile_disconnect_and_release_control))
            }
        }
        if (message.isNotEmpty()) Text(message)
        QuietButton(
            onClick = {
                detach()
                close()
            }
        ) {
            Text(stringResource(R.string.mobile_back_to_remote_connections))
        }
    }
    pasteText?.let { text ->
        AlertDialog(
            onDismissRequest = { pasteText = null },
            title = { Text("粘贴到 ${selected?.name ?: uiResources.getString(R.string.mobile_session)}？") },
            text = {
                Column {
                    Text(stringResource(R.string.mobile_newlines_may_execute_commands), color = MutedColor, fontSize = 12.sp)
                    Spacer(Modifier.height(12.dp))
                    val lines = text.lines()
                    val summary = lines.take(10).joinToString("\n").take(1000)
                    val trailing =
                        if (text.endsWith("\n") || text.endsWith("\r")) R.string.mobile_ends_in_a_newline
                        else R.string.mobile_no_trailing_newline
                    Text(stringResource(R.string.mobile_lines_2_d_characters_3_s, lines.size, text.length, stringResource(trailing)))
                    Text(
                        if (pasteExpanded) text else summary,
                        Modifier.heightIn(max = 280.dp).verticalScroll(rememberScrollState()),
                        fontFamily = FontFamily.Monospace,
                    )
                    if (summary.length < text.length) {
                        QuietButton(onClick = { pasteExpanded = !pasteExpanded }) {
                            Text(
                                if (pasteExpanded) uiResources.getString(R.string.mobile_collapse_full_text)
                                else stringResource(R.string.mobile_paste_remaining, lines.size - summary.lines().size, text.length - summary.length)
                            )
                        }
                    }
                }
            },
            confirmButton = {
                PrimaryButton(
                    onClick = {
                        if (socket != null) {
                            val activeView = relayView
                            if (activeView != null) {
                                activeView.paste(text)
                            } else {
                                send(sanitizeRelayPasteFallback(text))
                            }
                        }
                        pasteText = null
                    }
                ) {
                    Text(stringResource(R.string.mobile_paste))
                }
            },
            dismissButton = {
                QuietButton(onClick = { pasteText = null }) {
                    Text(stringResource(R.string.mobile_cancel))
                }
            },
        )
    }
    history?.let { text -> AlertDialog(onDismissRequest = { history = null }, title = { Text(stringResource(R.string.mobile_host_scrollback)) },
        text = { androidx.compose.foundation.text.selection.SelectionContainer { Text(text, Modifier.verticalScroll(rememberScrollState())) } },
        confirmButton = { QuietButton(onClick = { history = null }) { Text(stringResource(R.string.mobile_back_to_live_terminal)) } }) }
    if (forget)
        AlertDialog(
            onDismissRequest = { forget = false },
            title = { Text(stringResource(R.string.mobile_remove_the_saved_credential)) },
            text = { Text(stringResource(R.string.mobile_to_revoke_access_on_the_host_revoke_this_device)) },
            confirmButton = {
                TextButton(
                    onClick = {
                        runCatching { profiles.forget(address) }
                            .onSuccess {
                                addresses = profiles.addresses()
                                reset("")
                            }
                            .onFailure {
                                message = it.message.orEmpty()
                                forget = false
                            }
                    }
                ) {
                    Text(stringResource(R.string.mobile_remove))
                }
            },
            dismissButton = { TextButton(onClick = { forget = false }) { Text(stringResource(R.string.mobile_cancel)) } },
        )
}
