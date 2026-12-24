package dev.termove.android.ui

import androidx.compose.ui.res.stringResource
import dev.termove.android.R

import android.content.ClipboardManager
import android.content.Context
import android.graphics.Typeface
import android.view.KeyEvent
import android.view.inputmethod.InputMethodManager
import androidx.compose.ui.platform.LocalDensity
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeoutOrNull
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.PointerType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import com.termux.terminal.KeyHandler
import com.termux.view.TerminalView
import dev.termove.android.remote.RemoteConnections
import dev.termove.android.remote.SshSessionManager
import dev.termove.android.terminal.TerminalContext
import dev.termove.android.terminal.TerminalWorkspace
import kotlinx.coroutines.launch
import kotlin.math.abs

private val Canvas = WorkspaceColor
private val Panel = SurfaceColor
private val Accent = AccentColor
private val Muted = MutedColor

// Observe before AndroidView handles the event. Leave taps, scrolling, selection
// and pinch gestures with TerminalView, including a scroll that later turns right.
private fun Modifier.swipeToOpenDrawer(
    enabled: Boolean,
    open: () -> Unit,
    selecting: () -> Boolean,
): Modifier = if (!enabled) this else pointerInput(Unit) {
    awaitEachGesture {
        val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
        if (down.type != PointerType.Touch || selecting()) return@awaitEachGesture
        var dragging = false
        while (true) {
            val change = awaitPointerEvent(PointerEventPass.Initial).changes.singleOrNull() ?: break
            if (change.id != down.id || change.isConsumed || selecting()) break
            val delta = change.position - down.position
            if (!dragging) {
                if (change.uptimeMillis - down.uptimeMillis >= viewConfiguration.longPressTimeoutMillis) break
                if (delta.getDistance() < viewConfiguration.touchSlop) {
                    if (!change.pressed) break
                    continue
                }
                if (delta.x <= abs(delta.y)) break
                dragging = true
            }
            change.consume()
            if (delta.x >= 48.dp.toPx() && delta.x > abs(delta.y) * 1.5f) {
                open()
                break
            }
            if (!change.pressed) break
        }
    }
}

@Composable
fun TerminalScreen(
    workspace: TerminalWorkspace?,
    onNewSession: () -> Unit,
    onAiSettings: () -> Unit,
    onConversation: (dev.termove.android.codex.CodexSession) -> Unit = {},
    onRemoteList: () -> Unit = {},
    runtimeProgress: String = "正在连接终端…",
    onOpenDrawer: (() -> Unit)? = null,
) {
    val uiResources = androidx.compose.ui.platform.LocalContext.current.resources
    val context = LocalContext.current
    val input = remember { InputState(context) }
    val preferences = remember { context.getSharedPreferences("terminal_appearance", Context.MODE_PRIVATE) }
    var vimOrder by remember { mutableStateOf(preferences.getBoolean("vim_order", true)) }
    var terminalView by remember { mutableStateOf<TerminalView?>(null) }
    var aiContext by remember { mutableStateOf<TerminalContext?>(null) }
    val density = LocalDensity.current
    val hostIme = WindowInsets.ime
    var waitingForKeyboard by remember { mutableStateOf(false) }
    LaunchedEffect(aiContext, waitingForKeyboard) {
        if (aiContext != null && waitingForKeyboard) {
            // Finish the terminal window's IME animation before the sheet measures
            // its anchors and requests focus in its own window.
            withTimeoutOrNull(1000) {
                snapshotFlow { hostIme.getBottom(density) }.first { it == 0 }
            }
            waitingForKeyboard = false
        }
    }
    DisposableEffect(aiContext != null) {
        dev.termove.android.UsageStats.aiSheet(aiContext != null)
        onDispose { dev.termove.android.UsageStats.aiSheet(false) }
    }
    var diagnose by remember { mutableStateOf(false) }
    var needsAi by remember { mutableStateOf(false) }
    var aiError by remember { mutableStateOf<String?>(null) }
    var pasteExpanded by remember { mutableStateOf(false) }
    var search by remember { mutableStateOf<String?>(null) }
    var pasteText by remember { mutableStateOf<String?>(null) }
    var confirmEndRemoteTask by remember { mutableStateOf(false) }
    var remoteActionNotice by remember { mutableStateOf<String?>(null) }
    var remoteActionError by remember { mutableStateOf<String?>(null) }
    var remoteHistoryText by remember { mutableStateOf<String?>(null) }
    var remoteActionBusy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val selected = workspace?.selected
    LaunchedEffect(selected?.terminal?.mHandle) {
        input.control = false
        aiError = null
        remoteActionNotice = null
        remoteActionError = null
        remoteHistoryText = null
        confirmEndRemoteTask = false
        if (aiContext?.sessionId != selected?.terminal?.mHandle) aiContext = null
    }
    fun previewPaste() {
        val clip = (context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).primaryClip
        pasteExpanded = false
        pasteText = clip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(context)?.toString()
    }
    DisposableEffect(workspace) {
        val callback: () -> Unit = { previewPaste() }
        workspace?.requestPaste = callback
        onDispose { if (workspace?.requestPaste === callback) workspace.requestPaste = null }
    }

    val currentOnOpenDrawer by rememberUpdatedState(onOpenDrawer)
    TermoveTheme {
        Surface(Modifier.fillMaxSize(), color = Canvas) {
            Column(Modifier.fillMaxSize().safeDrawingPadding().imePadding()) {
                val viewport = Modifier.weight(1f).fillMaxWidth().swipeToOpenDrawer(
                    enabled = onOpenDrawer != null,
                    open = { currentOnOpenDrawer?.invoke() },
                    selecting = { terminalView?.isSelectingText == true },
                )
                if (selected != null) {
                    val revision = selected.revision
                    AndroidView(
                        modifier = viewport.padding(horizontal = 12.dp),
                        factory = { ctx ->
                            TerminalView(ctx, null).apply {
                                setTerminalViewClient(TerminalInput(this, input))
                                setTextSize((input.fontSize * resources.displayMetrics.scaledDensity).toInt())
                                setTypeface(Typeface.MONOSPACE)
                                setBackgroundColor(android.graphics.Color.rgb(16, 18, 22))
                                isFocusableInTouchMode = true
                                contentDescription = "Terminal input and output"
                                terminalView = this
                            }
                        },
                        update = { view ->
                            revision
                            val pixels = (input.fontSize * view.resources.displayMetrics.scaledDensity).toInt()
                            if (view.tag != pixels) {
                                view.setTextSize(pixels)
                                view.tag = pixels
                            }
                            if (view.currentSession !== selected.terminal) {
                                workspace?.sessions?.firstOrNull { it.terminal === view.currentSession }?.readingRow = view.topRow
                                view.attachSession(selected.terminal)
                                view.setTopRow(selected.readingRow.coerceIn(-(selected.terminal.emulator?.screen?.activeTranscriptRows ?: 0), 0))
                                // The first update can run before AndroidView is attached. Focus after mounting,
                                // so typing immediately after "open terminal here" goes to the shell.
                                view.post {
                                    if (aiContext == null && view.isAttachedToWindow && view.currentSession === selected.terminal) view.requestFocus()
                                }
                            }
                            view.onScreenUpdated(view.topRow < 0)
                        },
                        onRelease = { view -> workspace?.sessions?.firstOrNull { it.terminal === view.currentSession }?.readingRow = view.topRow; terminalView = null },
                    )
                    if (!selected.running) Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("终端已退出 · ${selected.terminal.exitStatus}")
                        QuietButton(onClick = { workspace?.close(selected) }) { Text(stringResource(R.string.mobile_remove_ended_terminal)) }
                    }
                    if (selected.remote && !selected.running) QuietButton(onClick = onRemoteList) { Text(stringResource(R.string.mobile_back_to_remote_connections)) }
                    if ((workspace?.sessions?.size ?: 0) >= 8) Text(stringResource(R.string.mobile_all_8_terminal_slots_are_in_use_close_one))
                } else {
                    Box(viewport, contentAlignment = Alignment.Center) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp)) {
                            TermoveIcon("terminal", modifier=Modifier.size(48.dp))
                            Text(if (workspace == null) runtimeProgress else uiResources.getString(R.string.mobile_no_open_terminals), color = Muted)
                            if (workspace == null) CircularProgressIndicator()
                            if (workspace != null) PrimaryButton(onClick = onNewSession) { Text(stringResource(R.string.mobile_new_terminal)) }
                        }
                    }
                }
                workspace?.agents?.sessions?.filter { it.origin === selected }?.forEach { conversation ->
                    QuietButton(onClick = { onConversation(conversation) }, modifier = Modifier.fillMaxWidth()) { TermoveIcon("chat"); Spacer(Modifier.width(8.dp)); Text("${conversation.label} · 返回对话", fontSize=12.sp) }
                }
                (aiError ?: selected?.commandError)?.let { message ->
                    Text(message, color = MaterialTheme.colorScheme.error, fontSize = 12.sp, modifier = Modifier.padding(horizontal = 16.dp))
                }
                fun openAi(explain: Boolean) {
                    if (workspace != null) {
                        val personal = workspace.suggestions.settings.configured()
                        val codex = workspace.agents != null && (workspace.agents.account.signedIn || java.io.File(workspace.runtime.config, "auth.json").isFile)
                        if (!personal && !codex) { needsAi = true; return }
                        if (codex && !personal && !workspace.suggestions.useCodex) workspace.suggestions.selectCodex(true)
                        if (personal && !codex && workspace.suggestions.useCodex) workspace.suggestions.selectCodex(false)
                    }
                    runCatching { requireNotNull(workspace).captureContext() }.fold(onSuccess = { captured ->
                        waitingForKeyboard = hostIme.getBottom(density) > 0
                        terminalView?.let { view ->
                            context.getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(view.windowToken, 0)
                            view.clearFocus()
                        }
                        aiContext = captured
                        diagnose = explain
                        aiError = null
                    },
                        onFailure = { aiError = it.message })
                }
                if (selected?.promptReady == true && selected.lastExitCode?.let { it != 0 && it != 130 } == true) {
                    QuietButton(onClick = { openAi(true) }, modifier = Modifier.fillMaxWidth()) {
                        Text("退出码 ${selected.lastExitCode} · 让 AI 看看")
                    }
                }
                if (selected?.terminal?.emulator?.isAlternateBufferActive != true) QuietButton(onClick = { openAi(false) }, enabled = selected?.running == true,
                    modifier = Modifier.padding(horizontal = 8.dp)) { TermoveIcon("chat"); Spacer(Modifier.width(8.dp)); Text(stringResource(R.string.mobile_ask_ai_for_a_command), fontSize=12.sp) }
                remoteActionNotice?.let { notice ->
                    Text(
                        notice,
                        color = Accent,
                        fontSize = 12.sp,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 2.dp),
                    )
                }
                remoteActionError?.let { err ->
                    Text(
                        err,
                        color = MaterialTheme.colorScheme.error,
                        fontSize = 12.sp,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 2.dp),
                    )
                }
                if (selected?.remote == true && selected.running) {
                    val isEn = androidx.compose.ui.platform.LocalConfiguration.current.locales[0]?.language == "en"
                    val attachedHost = selected.attachedHost
                    val attachedSessionId = selected.attachedSessionId
                    val verifiedPersistent = selected.isPersistentAttach && attachedHost != null && attachedSessionId != null
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    Row(
                        Modifier.fillMaxWidth().background(Panel).horizontalScroll(rememberScrollState()).padding(horizontal = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        if (verifiedPersistent) {
                            Text(
                                selected.attachedSessionName ?: attachedSessionId!!.take(8),
                                fontSize = 11.sp,
                                color = Muted,
                                modifier = Modifier.padding(horizontal = 4.dp),
                            )
                            QuietButton(
                                onClick = {
                                    // Close only the local SSH client: sessioncmd/attach handles SIGHUP/EOF
                                    // cleanly and detaches without injecting control bytes into the remote PTY.
                                    workspace?.close(selected)
                                    onRemoteList()
                                },
                                enabled = !remoteActionBusy,
                            ) {
                                Text(if (isEn) "Disconnect (keep running)" else "仅断开（保留任务）", fontSize = 12.sp)
                            }
                            QuietButton(
                                onClick = {
                                    if (workspace == null) return@QuietButton
                                    scope.launch {
                                        remoteActionBusy = true
                                        remoteActionError = null
                                        val store = RemoteConnections(context, workspace.runtime.home)
                                        val res = runCatching { store.prepare(attachedHost!!) }.fold(
                                            onSuccess = { cfg -> SshSessionManager.fetchHistory(workspace.runtime, attachedHost!!, cfg, attachedSessionId!!, isEn) },
                                            onFailure = { Result.failure(it) },
                                        )
                                        remoteActionBusy = false
                                        res.onSuccess { text -> remoteHistoryText = text }
                                            .onFailure { err -> remoteActionError = err.message }
                                    }
                                },
                                enabled = !remoteActionBusy,
                            ) {
                                Text(if (isEn) "History" else "历史", fontSize = 12.sp)
                            }
                            QuietButton(
                                onClick = { confirmEndRemoteTask = true },
                                enabled = !remoteActionBusy,
                                colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error),
                            ) {
                                Text(if (isEn) "End task…" else "结束任务…", fontSize = 12.sp)
                            }
                        }
                        QuietButton(onClick = { onRemoteList() }) {
                            Text(if (isEn) "Hosts & Sessions" else "主机与会话", fontSize = 12.sp)
                        }
                    }
                }
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                Row(Modifier.fillMaxWidth().background(Panel).horizontalScroll(rememberScrollState()), verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.mobile_swipe), fontSize = 10.sp, color = Muted)
                    KeyButton("查找", enabled = selected != null) { search = "" }
                    KeyButton("Ctrl", selected = input.control, enabled = selected?.running == true) { input.control = !input.control }
                    val arrows = listOf("←" to KeyEvent.KEYCODE_DPAD_LEFT, "↓" to KeyEvent.KEYCODE_DPAD_DOWN,
                        "↑" to KeyEvent.KEYCODE_DPAD_UP, "→" to KeyEvent.KEYCODE_DPAD_RIGHT)
                    val order = if (vimOrder) arrows else listOf(arrows[2], arrows[1], arrows[0], arrows[3])
                    (listOf("Esc" to KeyEvent.KEYCODE_ESCAPE, "Tab" to KeyEvent.KEYCODE_TAB) + order).forEach { (label, key) ->
                        KeyButton(label, enabled = selected?.running == true) {
                            terminalView?.handleKeyCode(key, if (input.control) KeyHandler.KEYMOD_CTRL else 0)
                            input.control = false
                        }
                    }
                    KeyButton("Ctrl+]") { selected?.terminal?.write("\u001d") }
                    KeyButton("按键顺序") {
                        vimOrder = !vimOrder
                        preferences.edit().putBoolean("vim_order", vimOrder).apply()
                    }
                    KeyButton("Home") { selected?.terminal?.write("\u001b[H") }
                    KeyButton("End") { selected?.terminal?.write("\u001b[F") }
                    KeyButton("回到底部") { terminalView?.setTopRow(0); terminalView?.invalidate() }
                    KeyButton("^C", enabled = selected?.running == true) { selected?.terminal?.write("\u0003"); input.control = false }
                    KeyButton("Paste", enabled = selected?.running == true) {
                        previewPaste()
                    }
                    KeyButton("Keys", enabled = selected?.running == true) {
                        terminalView?.let { view ->
                            view.requestFocus()
                            val keyboard = context.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
                            keyboard.showSoftInput(view, InputMethodManager.SHOW_IMPLICIT)
                        }
                    }
                }
            }
        }
        aiContext?.let { snapshot ->
            if (workspace != null && !waitingForKeyboard) CommandSheet(workspace, snapshot, diagnose = diagnose, onAccounts = onAiSettings, onDismiss = { aiContext = null }, onRun = {
                aiContext = null
                terminalView?.requestFocus()
            })
        }
        if (needsAi) AlertDialog(onDismissRequest = { needsAi = false }, title = { Text(stringResource(R.string.mobile_set_up_an_ai_model)) },
            text = { Text(if (workspace?.agents != null) uiResources.getString(R.string.mobile_your_terminal_is_ready_to_use_ai_sign_in_to) else uiResources.getString(R.string.mobile_you_can_use_the_terminal_now_to_generate_commands)) },
            confirmButton = { PrimaryButton(onClick = { needsAi = false; onAiSettings() }) { Text(stringResource(R.string.mobile_open_settings)) } },
            dismissButton = { QuietButton(onClick = { needsAi = false }) { Text(stringResource(R.string.mobile_cancel)) } })
        search?.let { query ->
            val transcript = selected?.terminal?.emulator?.screen?.transcriptText.orEmpty()
            AlertDialog(onDismissRequest = { search = null }, title = { Text(stringResource(R.string.mobile_find_in_terminal_output)) },
                text = { Column {
                    OutlinedTextField(query, { search = it }, label = { Text(stringResource(R.string.mobile_search_text)) }, singleLine = true)
                    if (query.isNotBlank()) Text(transcript.lineSequence().filter { it.contains(query, true) }.take(100).joinToString("\n").ifEmpty { uiResources.getString(R.string.mobile_no_matching_output) }, Modifier.verticalScroll(rememberScrollState()))
                } }, confirmButton = { QuietButton(onClick = { search = null }) { Text(stringResource(R.string.mobile_back_to_terminal)) } })
        }
        pasteText?.let { text ->
            AlertDialog(onDismissRequest = { pasteText = null }, title = { Text("粘贴到 ${selected?.label ?: uiResources.getString(R.string.mobile_terminal)}？") },
                text = { Column {
                    Text(stringResource(R.string.mobile_newlines_may_execute_commands), color = Muted, fontSize = 12.sp)
                    Spacer(Modifier.height(12.dp))
                    val lines = text.lines()
                    val summary = lines.take(10).joinToString("\n").take(1000)
                    val trailing = if (text.endsWith("\n") || text.endsWith("\r")) R.string.mobile_ends_in_a_newline else R.string.mobile_no_trailing_newline
                    Text(stringResource(R.string.mobile_lines_2_d_characters_3_s, lines.size, text.length, stringResource(trailing)))
                    Text(if (pasteExpanded) text else summary, Modifier.heightIn(max=280.dp).verticalScroll(rememberScrollState()), fontFamily = FontFamily.Monospace)
                    if (summary.length < text.length) QuietButton(onClick = { pasteExpanded = !pasteExpanded }) { Text(if (pasteExpanded) uiResources.getString(R.string.mobile_collapse_full_text) else stringResource(R.string.mobile_paste_remaining, lines.size - summary.lines().size, text.length - summary.length)) }
                    if (selected?.promptReady == true) QuietButton(onClick = {
                        workspace?.let { w -> runCatching { w.insertDraft(w.captureContext(), text).getOrThrow() }
                            .onSuccess { pasteText = null }.onFailure { aiError = it.message } }
                    }) { Text(stringResource(R.string.mobile_insert_in_bash_without_running)) }
                } },
                confirmButton = { PrimaryButton(onClick = {
                    if (selected?.running == true) selected.terminal.emulator?.paste(text)
                    pasteText = null
                }) { Text(stringResource(R.string.mobile_paste)) } },
                dismissButton = { QuietButton(onClick = { pasteText = null }) { Text(stringResource(R.string.mobile_cancel)) } })
        }
        remoteHistoryText?.let { hist ->
            val isEn = androidx.compose.ui.platform.LocalConfiguration.current.locales[0]?.language == "en"
            AlertDialog(
                onDismissRequest = { remoteHistoryText = null },
                title = { Text("${selected?.attachedSessionName ?: ""} · ${if (isEn) "History" else "会话历史"}") },
                text = {
                    Text(
                        hist.ifBlank { if (isEn) "(No output captured yet)" else "（暂无历史输出）" },
                        modifier = Modifier.heightIn(max = 360.dp).verticalScroll(rememberScrollState()),
                        fontFamily = FontFamily.Monospace,
                        fontSize = 12.sp,
                    )
                },
                confirmButton = {
                    QuietButton(onClick = { remoteHistoryText = null }) {
                        Text(if (isEn) "Close" else "关闭")
                    }
                },
            )
        }
        if (confirmEndRemoteTask && selected?.isPersistentAttach == true && selected.attachedHost != null && selected.attachedSessionId != null) {
            val isEn = androidx.compose.ui.platform.LocalConfiguration.current.locales[0]?.language == "en"
            val host = selected.attachedHost!!
            val targetId = selected.attachedSessionId!!
            val targetName = selected.attachedSessionName ?: targetId.take(8)
            AlertDialog(
                onDismissRequest = { confirmEndRemoteTask = false },
                title = { Text(if (isEn) "End persistent session \"$targetName\"?" else "确认结束持久会话「$targetName」？") },
                text = {
                    Text(
                        if (isEn) {
                            "Target session ID: $targetId on ${host.label}. This ends the persistent session directly through the session host (never injecting text into active programs). To keep the task running, cancel and tap Disconnect."
                        } else {
                            "目标会话 ID：$targetId（主机 ${host.label}）。此操作通过会话宿主精确终止该任务（不会向终端盲发命令）。若想保留任务继续运行，请点取消并选择「仅断开」。"
                        }
                    )
                },
                confirmButton = {
                    Button(
                        onClick = {
                            confirmEndRemoteTask = false
                            if (workspace == null) return@Button
                            scope.launch {
                                remoteActionBusy = true
                                remoteActionError = null
                                remoteActionNotice = null
                                val store = RemoteConnections(context, workspace.runtime.home)
                                val res = runCatching { store.prepare(host) }.fold(
                                    onSuccess = { cfg -> SshSessionManager.endSession(workspace.runtime, host, cfg, targetId, isEn) },
                                    onFailure = { Result.failure(it) },
                                )
                                remoteActionBusy = false
                                res.onSuccess {
                                    remoteActionNotice = if (isEn) "Confirmed: session \"$targetName\" ended on host." else "已确认：主机上的会话「$targetName」已结束。"
                                }.onFailure { err ->
                                    remoteActionError = err.message ?: if (isEn) "Could not confirm ending session." else "无法确认结束会话，请检查连接状态。"
                                }
                            }
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                    ) {
                        Text(if (isEn) "End session" else "确认结束会话")
                    }
                },
                dismissButton = {
                    QuietButton(onClick = { confirmEndRemoteTask = false }) {
                        Text(stringResource(R.string.mobile_cancel))
                    }
                },
            )
        }
    }
}

@Composable
private fun KeyButton(label: String, selected: Boolean = false, enabled: Boolean = true, action: () -> Unit) {
    QuietButton(onClick = action, enabled = enabled, modifier = Modifier.height(48.dp).widthIn(min = 48.dp),
        contentPadding = PaddingValues(horizontal = 10.dp), shape = RoundedCornerShape(8.dp),
        colors = ButtonDefaults.textButtonColors(contentColor = if (selected) Canvas else MaterialTheme.colorScheme.onSurface,
            containerColor = if (selected) Accent else Color.Transparent)) {
        Text(label, fontSize = 12.sp, fontFamily = FontFamily.Monospace)
    }
}
