package dev.termove.android.ui

import android.content.ClipboardManager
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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import dev.termove.android.R
import dev.termove.android.remote.RelayAddress
import dev.termove.android.terminal.TerminalWorkspace

@Composable
internal fun PersonalRelayPanel(
    workspace: TerminalWorkspace,
    seed: String,
    seedNonce: Int = 0,
    close: () -> Unit,
) {
    val uiResources = LocalContext.current.resources
    val ctx = LocalContext.current
    val focus = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    val previewPosition = remember { BringIntoViewRequester() }
    val relay = workspace.relay
    var git by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf(false) }
    var relayView by remember { mutableStateOf<RelayTerminal?>(null) }

    LaunchedEffect(Unit) {
        relay.refreshAddresses()
    }
    LaunchedEffect(seed, seedNonce) {
        if (seed.isNotEmpty()) {
            relay.applySeed(seed, if (seedNonce == 0) seed.hashCode() else seedNonce)
        }
    }
    DisposableEffect(Unit) {
        onDispose {
            relayView = null
        }
    }
    BackHandler {
        if (relay.socket != null) {
            relayView = null
            relay.detach()
            relay.message = "已断开，任务继续留在主机。"
        } else {
            relay.close()
            close()
        }
    }

    if (relay.showFiles && relay.client != null) {
        BackHandler {
            relay.showFiles = false
            workspace.clearFileCwds("relay:")
        }
        FilesWorkspace(
            workspace = workspace,
            path = "",
            relay = relay.client,
            session = relay.selected?.id.orEmpty(),
            onInsertPath = if (relay.socket != null) {
                { text ->
                    relay.send(text)
                    relay.showFiles = false
                    workspace.clearFileCwds("relay:")
                    true
                }
            } else null,
        )
        return
    }
    if (git && relay.client != null && relay.selected != null) {
        BackHandler { git = false }
        GitWorkspace(workspace, "", relay = relay.client, session = relay.selected!!.id)
        return
    }
    val stored = relay.stored
    Column(
        Modifier.fillMaxSize().imePadding().navigationBarsPadding().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(9.dp),
    ) {
        Text(stringResource(R.string.mobile_personal_relay_device), style = MaterialTheme.typography.titleMedium)
        if (relay.client != null) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                QuietButton(onClick = { relay.showFiles = true }) { Text(stringResource(R.string.mobile_files)) }
                if (relay.selected?.running == true) {
                    QuietButton(onClick = { git = true }) { Text("Git") }
                }
            }
        }
        if (relay.socket == null) {
            Text(stringResource(R.string.mobile_use_the_individual_credential_enrolled_for_this_phone_the))
            if (relay.addresses.isNotEmpty()) {
                Text(stringResource(R.string.mobile_saved_relays))
                relay.addresses.forEach { item ->
                    QuietButton(onClick = { relay.reset(item) }, enabled = !relay.busy) { Text(item) }
                }
            }
            OutlinedTextField(
                relay.address,
                { relay.reset(it) },
                label = { Text(stringResource(R.string.mobile_relay_https_address)) },
                singleLine = true,
                enabled = !relay.busy,
                modifier = Modifier.fillMaxWidth(),
            )
            if (relay.target.isNotEmpty()) Text(stringResource(R.string.mobile_paired_task) + relay.target)
            OutlinedTextField(
                relay.typed,
                { relay.typed = it },
                label = {
                    Text(
                        if (stored) uiResources.getString(R.string.mobile_saved_credential_enter_a_new_value_to_replace_it)
                        else uiResources.getString(R.string.mobile_credential_for_this_device)
                    )
                },
                singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                keyboardOptions =
                    KeyboardOptions(
                        keyboardType = KeyboardType.Password,
                        autoCorrectEnabled = false,
                    ),
                enabled = !relay.busy,
                modifier = Modifier.fillMaxWidth(),
            )
            PrimaryButton(
                onClick = {
                    keyboard?.hide()
                    focus.clearFocus()
                    relay.connect()
                },
                enabled = !relay.busy && relay.address.isNotBlank() && (relay.typed.isNotBlank() || stored),
            ) {
                Text(
                    if (relay.client == null) uiResources.getString(R.string.mobile_verify_and_list_sessions)
                    else uiResources.getString(R.string.mobile_refresh_sessions)
                )
            }
            if (stored) {
                QuietButton(onClick = { relay.forget = true }, enabled = !relay.busy) {
                    Text(stringResource(R.string.mobile_remove_credential_from_this_phone))
                }
            }
            val gitVault = remember { dev.termove.android.remote.DeviceSecrets(ctx, "git_credentials", "termove.github") }
            val gitOrigin = runCatching { RelayAddress.origin(relay.address) }.getOrNull()
            var removedGit by remember(relay.address, git) { mutableStateOf(false) }
            if (!removedGit && gitOrigin != null && gitOrigin in gitVault.keys()) {
                QuietButton(onClick = { gitVault.forget(gitOrigin); removedGit = true }) {
                    Text(stringResource(dev.termove.android.R.string.git_clear))
                }
            }
            relay.tasks.forEach { task ->
                val isEn = androidx.compose.ui.platform.LocalConfiguration.current.locales[0]?.language == "en"
                val controllerText =
                    when {
                        task.controller.isNotBlank() && !task.controller.equals("unknown", ignoreCase = true) -> task.controller
                        else -> if (isEn) "No active controller" else "当前无控制设备"
                    }
                QuietButton(onClick = { relay.showPreview(task) }, enabled = !relay.busy) {
                    Text(
                        task.name +
                            " · " +
                            (if (task.running) (if (isEn) "Running" else "运行中") else (if (isEn) "Ended" else "已结束")) +
                            " · " +
                            controllerText
                    )
                }
            }
            val currentSelected = relay.selected
            val currentPreview = relay.preview
            if (currentPreview != null && currentSelected != null) {
                LaunchedEffect(currentSelected.id, currentPreview) { previewPosition.bringIntoView() }
                Text(
                    "预览 · " + currentSelected.name,
                    modifier = Modifier.bringIntoViewRequester(previewPosition),
                )
                Text(
                    currentPreview.takeLast(12000),
                    fontFamily = FontFamily.Monospace,
                    modifier = Modifier.heightIn(max = 220.dp).verticalScroll(rememberScrollState()),
                )
                if (currentSelected.running) {
                    PrimaryButton(onClick = { relay.attach() }, enabled = !relay.busy) {
                        Text(stringResource(R.string.mobile_take_control_and_disconnect_the_previous_controller))
                    }
                }
            }
        } else {
            val isEn = androidx.compose.ui.platform.LocalConfiguration.current.locales[0]?.language == "en"
            Text((relay.selected?.name ?: uiResources.getString(R.string.mobile_session)) + " · " + relay.address)
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                QuietButton(onClick = { relay.loadHistory() }) {
                    Text(stringResource(R.string.mobile_view_host_scrollback))
                }
                QuietButton(
                    onClick = {
                        relayView = null
                        relay.detach()
                        relay.message =
                            if (isEn) "Disconnected only — task keeps running on host."
                            else "已仅断开连接，任务继续在主机运行。"
                    }
                ) {
                    Text(if (isEn) "Disconnect (keep running)" else "仅断开（任务继续运行）")
                }
            }
            AndroidView(
                factory = {
                    RelayTerminal(it, workspace).also { view ->
                        relayView = view
                    }
                },
                update = { view ->
                    relayView = view
                    view.input = relay::send
                    view.pastePreview = relay::openPastePreview
                    view.resized = relay::sendResize
                    view.frame(relay.frame)
                },
                modifier =
                    Modifier.fillMaxWidth()
                        .height(
                            (androidx.compose.ui.platform.LocalConfiguration.current.screenHeightDp * .63f)
                                .dp
                                .coerceAtLeast(220.dp)
                        ),
            )
            QuietButton(onClick = { relay.loadHistory() }) {
                Text(stringResource(R.string.mobile_view_host_scrollback))
            }
            OutlinedTextField(
                relay.command,
                { next ->
                    if (shouldPreviewRelayImeText(next)) {
                        relay.command = ""
                        relay.openPastePreview(next)
                    } else {
                        relay.command = next
                    }
                },
                label = { Text(stringResource(R.string.mobile_terminal_input)) },
                singleLine = true,
                enabled = !relay.busy,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                keyboardActions =
                    KeyboardActions(
                        onSend = {
                            relay.send(relay.command + "\r")
                            relay.command = ""
                        }
                    ),
                modifier = Modifier.fillMaxWidth(),
            )
            Row {
                QuietButton(
                    onClick = {
                        relay.send(relay.command + "\r")
                        relay.command = ""
                    },
                    enabled = !relay.busy,
                ) {
                    Text(stringResource(R.string.mobile_send_2))
                }
                QuietButton(
                    onClick = {
                        val clip = ctx.getSystemService(ClipboardManager::class.java)?.primaryClip
                        val clipText = clip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(ctx)?.toString()
                        if (!clipText.isNullOrEmpty()) relay.openPastePreview(clipText)
                    },
                    enabled = !relay.busy,
                ) {
                    Text("Paste")
                }
                QuietButton(onClick = { relay.send("\u0003") }, enabled = !relay.busy) { Text("Ctrl+C") }
                QuietButton(onClick = { relay.send("\u001b") }, enabled = !relay.busy) { Text("Esc") }
                QuietButton(onClick = { relay.send("\t") }, enabled = !relay.busy) { Text("Tab") }
            }
            Row {
                listOf("↑" to 'A', "↓" to 'B', "←" to 'D', "→" to 'C').forEach { (label, direction) ->
                    QuietButton(
                        onClick = { relay.send(relayView?.arrowSequence(direction) ?: "\u001b[$direction") },
                        enabled = !relay.busy,
                    ) {
                        Text(label)
                    }
                }
            }
            QuietButton(
                onClick = {
                    relayView = null
                    relay.detach()
                    relay.message = "已断开，任务继续留在主机。"
                }
            ) {
                Text(stringResource(R.string.mobile_disconnect_and_release_control))
            }
        }
        if (relay.message.isNotEmpty()) Text(relay.message)
        QuietButton(
            onClick = {
                relayView = null
                relay.close()
                close()
            }
        ) {
            Text(stringResource(R.string.mobile_back_to_remote_connections))
        }
    }
    relay.pasteText?.let { text ->
        AlertDialog(
            onDismissRequest = { relay.pasteText = null },
            title = { Text("粘贴到 ${relay.selected?.name ?: uiResources.getString(R.string.mobile_session)}？") },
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
                        if (relay.pasteExpanded) text else summary,
                        Modifier.heightIn(max = 280.dp).verticalScroll(rememberScrollState()),
                        fontFamily = FontFamily.Monospace,
                    )
                    if (summary.length < text.length) {
                        QuietButton(onClick = { relay.pasteExpanded = !relay.pasteExpanded }) {
                            Text(
                                if (relay.pasteExpanded) uiResources.getString(R.string.mobile_collapse_full_text)
                                else stringResource(R.string.mobile_paste_remaining, lines.size - summary.lines().size, text.length - summary.length)
                            )
                        }
                    }
                }
            },
            confirmButton = {
                PrimaryButton(
                    onClick = {
                        if (relay.socket != null) {
                            val activeView = relayView
                            if (activeView != null) {
                                activeView.paste(text)
                            } else {
                                relay.send(sanitizeRelayPasteFallback(text))
                            }
                        }
                        relay.pasteText = null
                    }
                ) {
                    Text(stringResource(R.string.mobile_paste))
                }
            },
            dismissButton = {
                QuietButton(onClick = { relay.pasteText = null }) {
                    Text(stringResource(R.string.mobile_cancel))
                }
            },
        )
    }
    relay.history?.let { text ->
        AlertDialog(
            onDismissRequest = { relay.history = null },
            title = { Text(stringResource(R.string.mobile_host_scrollback)) },
            text = {
                androidx.compose.foundation.text.selection.SelectionContainer {
                    Text(text, Modifier.verticalScroll(rememberScrollState()))
                }
            },
            confirmButton = {
                QuietButton(onClick = { relay.history = null }) {
                    Text(stringResource(R.string.mobile_back_to_live_terminal))
                }
            },
        )
    }
    if (relay.forget) {
        AlertDialog(
            onDismissRequest = { relay.forget = false },
            title = { Text(stringResource(R.string.mobile_remove_the_saved_credential)) },
            text = { Text(stringResource(R.string.mobile_to_revoke_access_on_the_host_revoke_this_device)) },
            confirmButton = {
                TextButton(onClick = { relay.forgetCurrentOrigin() }) {
                    Text(stringResource(R.string.mobile_remove))
                }
            },
            dismissButton = {
                TextButton(onClick = { relay.forget = false }) {
                    Text(stringResource(R.string.mobile_cancel))
                }
            },
        )
    }
}
