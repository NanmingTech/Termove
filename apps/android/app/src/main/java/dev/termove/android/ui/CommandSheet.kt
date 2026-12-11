package dev.termove.android.ui

import androidx.compose.ui.res.stringResource
import dev.termove.android.R

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.input.key.*
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.unit.IntSize
import dev.termove.android.terminal.TerminalContext
import dev.termove.android.terminal.TerminalWorkspace

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CommandSheet(workspace: TerminalWorkspace, initialContext: TerminalContext, diagnose: Boolean = false, onDismiss: () -> Unit, onRun: () -> Unit, onAccounts: () -> Unit = {}) {
    val uiResources = androidx.compose.ui.platform.LocalContext.current.resources
    val client = workspace.suggestions
    val context = androidx.compose.ui.platform.LocalContext.current
    val clipboard = context.getSystemService(android.content.ClipboardManager::class.java)
    var snapshot by remember { mutableStateOf(initialContext) }
    var question by remember { mutableStateOf(if (diagnose) "解释刚才命令失败的原因（退出码 ${initialContext.exitCode}），给出修法；如有必要给出待确认的修复命令。" else "") }
    // Publish the initial editor value with the generated command, rather than
    // overwriting a possible user edit from a later effect.
    var editor by remember(client.command) { mutableStateOf(androidx.compose.ui.text.input.TextFieldValue(client.command, androidx.compose.ui.text.TextRange(client.command.length))) }
    val draft = editor.text
    var error by remember { mutableStateOf<String?>(null) }
    val prefs = remember { context.getSharedPreferences("command_editor", android.content.Context.MODE_PRIVATE) }
    var enterRuns by remember { mutableStateOf(prefs.getBoolean("enter_runs", true)) }
    var showContext by remember { mutableStateOf(false) }
    var submitted by remember { mutableStateOf(false) }
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var questionFocused by remember { mutableStateOf(false) }
    val focus = remember { FocusRequester() }
    val draftFocus = remember { FocusRequester() }
    val draftVisibility = remember { BringIntoViewRequester() }
    var draftFocused by remember { mutableStateOf(false) }
    var draftSize by remember { mutableStateOf(IntSize.Zero) }
    val imeBottom = WindowInsets.ime.getBottom(LocalDensity.current)
    DisposableEffect(client) { onDispose { client.cancel() } }
    // Requesting IME focus during the opening animation can move the sheet's anchors
    // while it is still hidden. Wait until the expanded sheet is actually on screen.
    LaunchedEffect(sheetState.currentValue) {
        if (sheetState.currentValue == SheetValue.Expanded && !questionFocused) {
            questionFocused = true
            if (client.command.isBlank()) focus.requestFocus()
        }
    }
    LaunchedEffect(client.command, sheetState.currentValue) {
        if (client.command.isNotBlank() && sheetState.currentValue == SheetValue.Expanded) {
            draftFocus.requestFocus()
        }
    }
    // Focus can precede the IME resize or a multiline edit's new height. Keep
    // the focused editor visible after those layouts, including on small screens.
    LaunchedEffect(draftFocused, draftSize, imeBottom, sheetState.currentValue) {
        if (draftFocused && sheetState.currentValue == SheetValue.Expanded) {
            withFrameNanos { }
            draftVisibility.bringIntoView()
        }
    }
    // Observe prompt changes as well as tab changes while the drawer is open.
    workspace.selected?.revision
    val stale = workspace.contextError(snapshot)
    fun generate() {
        if (client.busy || question.isBlank()) return
        if (diagnose && stale != null) { error = stale; return }
        runCatching { workspace.captureContext() }.fold(onSuccess = {
            snapshot = it; error = null; submitted = false; editor = androidx.compose.ui.text.input.TextFieldValue("")
            client.generate(it, question)
        }, onFailure = { error = it.message })
    }
    fun run() {
        if (submitted || draft.isBlank() || client.command.isBlank() || client.busy) return
        val origin = client.source ?: return
        workspace.runSuggestion(origin, draft).fold(onSuccess = {
            submitted = true; onRun()
        }, onFailure = { error = it.message })
    }
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState) {
        Column(Modifier.semantics { testTagsAsResourceId = true }.testTag("ai-content").fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp)
            .padding(bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(if (diagnose) uiResources.getString(R.string.mobile_ask_ai_explain_error) else uiResources.getString(R.string.mobile_ask_ai_generate_command), style = MaterialTheme.typography.titleLarge)
            Text(if (client.useCodex) uiResources.getString(R.string.mobile_service_local_codex_personal_account) else "服务：${client.settings.profile().endpoint} · 使用个人 API Key", style = MaterialTheme.typography.bodySmall)
            if (workspace.agents != null) Row {
                FilterChip(selected = !client.useCodex, onClick = { client.selectCodex(false) }, label = { Text(stringResource(R.string.mobile_api_provider)) })
                Spacer(Modifier.width(8.dp))
                FilterChip(selected = client.useCodex, onClick = { client.selectCodex(true) }, label = { Text("Codex") })
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement=Arrangement.SpaceBetween) {
                QuietButton(onClick=onAccounts) { TermoveIcon("settings"); Spacer(Modifier.width(8.dp)); Text(if(client.useCodex) uiResources.getString(R.string.mobile_accounts_and_models) else client.settings.selected.label) }
                QuietButton(onClick={ showContext=!showContext }) { Text(if(showContext) uiResources.getString(R.string.mobile_hide_request_context) else uiResources.getString(R.string.mobile_view_request_context)) }
            }
            if (showContext) {
                Text(shortPath(snapshot.cwd, workspace.runtime.home), fontFamily=FontFamily.Monospace, fontSize=12.sp)
                OutlinedTextField(value = snapshot.transcript, onValueChange = {}, readOnly = true,
                    label = { Text(stringResource(R.string.mobile_recent_terminal_output_up_to_12_000_characters)) }, maxLines = 6,
                    modifier = Modifier.fillMaxWidth(), textStyle = LocalTextStyle.current.copy(fontFamily = FontFamily.Monospace, fontSize = 11.sp))
            }
            OutlinedTextField(value = question, onValueChange = { question = it }, enabled = !client.busy,
                label = { Text(if (diagnose) uiResources.getString(R.string.mobile_what_do_you_want_to_know_about_this_error) else uiResources.getString(R.string.mobile_where_do_you_want_to_go_or_what_do)) }, placeholder = { Text(stringResource(R.string.mobile_describe_the_task)) },
                modifier = Modifier.fillMaxWidth().focusRequester(focus).testTag("ai-question"), minLines = 2, maxLines = 4,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send), keyboardActions = KeyboardActions(onSend = { generate() }))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if(client.command.isBlank()) PrimaryButton(onClick={ generate() }, enabled=question.isNotBlank() && !client.busy) { Text(if(client.busy) uiResources.getString(R.string.mobile_generating) else if(diagnose) uiResources.getString(R.string.mobile_diagnose_error) else uiResources.getString(R.string.mobile_generate_command)) }
                else QuietButton(onClick={ generate() }, enabled=question.isNotBlank() && !client.busy) { Text(stringResource(R.string.mobile_generate_again)) }
                if (client.busy) QuietButton(onClick = { client.cancel() }) { Text(stringResource(R.string.mobile_stop_generation)) }
                QuietButton(onClick = onDismiss) { Text(stringResource(R.string.mobile_cancel)) }
            }
            if (client.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
            (error ?: client.error)?.let { Text(it, color = MaterialTheme.colorScheme.error, fontSize = 13.sp) }
            if (client.explanation.isNotBlank()) Text(client.explanation, fontSize = 13.sp)
            if (client.command.isNotBlank()) {
                OutlinedTextField(value = editor, onValueChange = { editor = it },
                    label = { Text(stringResource(R.string.mobile_command_draft)) }, minLines = 3, maxLines = 9,
                    textStyle = LocalTextStyle.current.copy(fontFamily = FontFamily.Monospace, fontSize = 13.sp),
                    modifier = Modifier.fillMaxWidth().focusRequester(draftFocus)
                        .bringIntoViewRequester(draftVisibility).onFocusChanged { draftFocused = it.isFocused }
                        .onSizeChanged { draftSize = it }.testTag("ai-command").onPreviewKeyEvent {
                        if (enterRuns && it.key == Key.Enter && !it.isShiftPressed) {
                            if (it.type == KeyEventType.KeyDown && it.nativeKeyEvent.repeatCount == 0) run()
                            true
                        } else false
                    }, keyboardOptions = KeyboardOptions(imeAction = if (enterRuns) ImeAction.Go else ImeAction.Default, autoCorrectEnabled = false), keyboardActions = KeyboardActions(onGo = { if (enterRuns) run() }))
                if (stale != null) Text(stale, color = MaterialTheme.colorScheme.error, fontSize = 12.sp)
                Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState())) {
                    QuietButton(onClick = {
                        val from = editor.selection.min
                        val inserted = draft.replaceRange(from, editor.selection.max, "\n")
                        editor = androidx.compose.ui.text.input.TextFieldValue(inserted, androidx.compose.ui.text.TextRange(from + 1))
                        draftFocus.requestFocus()
                    }) { Text(stringResource(R.string.mobile_insert_newline)) }
                    QuietButton(onClick = { clipboard.setPrimaryClip(android.content.ClipData.newPlainText("命令", draft)) }) { Text(stringResource(R.string.mobile_copy_command)) }
                    QuietButton(onClick = {
                        workspace.insertDraft(snapshot, draft).onSuccess { onRun() }.onFailure { error = it.message }
                    }, enabled = stale == null && draft.isNotBlank()) { Text(stringResource(R.string.mobile_insert_into_terminal)) }
                }
                Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                    Switch(checked = enterRuns, onCheckedChange = { enterRuns = it; prefs.edit().putBoolean("enter_runs", it).apply() })
                    Text(if (enterRuns) uiResources.getString(R.string.mobile_enter_runs_shift_enter_inserts_a_newline) else uiResources.getString(R.string.mobile_enter_adds_a_newline_tap_run_to_execute), fontSize = 12.sp)
                }
                PrimaryButton(onClick = { run() }, enabled = stale == null && draft.isNotBlank() && !submitted && !client.busy,
                    modifier = Modifier.fillMaxWidth().testTag("ai-run")) { Text(stringResource(R.string.mobile_run_command)) }
            }
        }
    }
}
