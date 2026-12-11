package dev.termove.android.ui

import androidx.compose.ui.res.stringResource
import dev.termove.android.R

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.interaction.collectIsDraggedAsState
import androidx.compose.foundation.background
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.termove.android.codex.CodexController
import java.io.File
import java.text.DateFormat
import java.util.Date

@Composable
fun CodexScreen(client: CodexController, onTerminal: () -> Unit, onAccounts: () -> Unit, onClose: () -> Unit, onOpenFile: (File) -> Unit, onHistory: (String) -> Unit) {
    val uiResources = androidx.compose.ui.platform.LocalContext.current.resources
    val input = client.draft
    var closing by remember { mutableStateOf(false) }
    var historyOpen by remember { mutableStateOf(false) }
    val list = rememberLazyListState()
    LaunchedEffect(client) { if (client.connected) client.refreshAccount() }
    var followOutput by remember(client) { mutableStateOf(true) }
    val dragged by list.interactionSource.collectIsDraggedAsState()
    LaunchedEffect(dragged) {
        if (dragged) followOutput = false
        else if (!list.canScrollForward) followOutput = true
    }
    LaunchedEffect(client.messages.size, client.messages.lastOrNull()?.text?.length) {
        if (followOutput && client.messages.isNotEmpty()) list.scrollToItem(client.messages.lastIndex)
    }
    Column(Modifier.fillMaxSize().imePadding().navigationBarsPadding()) {
        Row(Modifier.fillMaxWidth().padding(horizontal=8.dp), verticalAlignment = Alignment.CenterVertically) {
            ToolIcon("terminal", uiResources.getString(R.string.mobile_return_to_terminal), onClick=onTerminal)
            Text(when { client.connecting -> uiResources.getString(R.string.mobile_connecting); !client.connected -> uiResources.getString(R.string.mobile_disconnected); !client.signedIn -> uiResources.getString(R.string.mobile_signed_out); client.approvals.isNotEmpty() -> uiResources.getString(R.string.mobile_waiting_for_approval_1_d, client.approvals.size); else -> client.status }, Modifier.weight(1f), style=MaterialTheme.typography.bodySmall, color=MaterialTheme.colorScheme.onSurfaceVariant, maxLines=1, overflow=TextOverflow.Ellipsis)
            ToolIcon("history", stringResource(R.string.mobile_chat_history), client.connected) { historyOpen = true; client.loadHistory() }
            ToolIcon("account", stringResource(R.string.mobile_accounts), onClick=onAccounts)
            ToolIcon("close", stringResource(R.string.mobile_end_chat_2)) { closing = true }
        }
        if (client.messages.isEmpty()) {
            Column(Modifier.weight(1f).fillMaxWidth().padding(32.dp), verticalArrangement=Arrangement.Center, horizontalAlignment=Alignment.CenterHorizontally) {
                TermoveIcon("terminal", modifier=Modifier.size(48.dp))
                Spacer(Modifier.height(24.dp))
                Text(stringResource(R.string.mobile_work_on_a_project_with_codex), style=MaterialTheme.typography.titleLarge)
                Spacer(Modifier.height(16.dp))
                Column(Modifier.widthIn(max=240.dp), verticalArrangement=Arrangement.spacedBy(12.dp)) {
                    listOf("folder" to "项目文件", "terminal" to "命令与输出", "file" to "代码改动").forEach { (icon, title) ->
                        Row(verticalAlignment=Alignment.CenterVertically, horizontalArrangement=Arrangement.spacedBy(12.dp)) {
                            TermoveIcon(icon); Text(title, color=MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
                Spacer(Modifier.height(24.dp))
                if (!client.connected) PrimaryButton(onClick={ client.connect() }, enabled=!client.connecting) { Text(stringResource(R.string.mobile_connect_to_codex)) }
                else if (!client.signedIn) PrimaryButton(onClick=onAccounts) { Text(stringResource(R.string.mobile_sign_in_through_accounts)) }
                else Text(stringResource(R.string.mobile_enter_a_task_to_start), color=MaterialTheme.colorScheme.onSurfaceVariant)
            }
        } else LazyColumn(Modifier.weight(1f).fillMaxWidth(), state = list, contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(20.dp)) {
            items(client.messages, key = { it.id }) { message ->
                val tool = message.role in listOf("命令", "文件修改", "工具输出")
                Column(Modifier.fillMaxWidth(), horizontalAlignment=Alignment.CenterHorizontally) {
                    Surface(Modifier.widthIn(max=760.dp).fillMaxWidth(), color=if(tool) MaterialTheme.colorScheme.surface else MaterialTheme.colorScheme.background,
                        shape=MaterialTheme.shapes.extraSmall) {
                        Column(Modifier.padding(if(tool) 12.dp else 0.dp), verticalArrangement=Arrangement.spacedBy(8.dp)) {
                            Row(verticalAlignment=Alignment.CenterVertically, horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                                if(tool) TermoveIcon(if(message.role == "文件修改") "file" else "terminal")
                                Text(message.role, style=MaterialTheme.typography.labelSmall, color=MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            MessageFiles(message, client.workingDirectory, client.runtime.home, onOpenFile)
                        }
                    }
                }
            }
        }
        if (client.messages.isNotEmpty() && !client.connected) QuietButton(onClick={ client.connect() }, enabled=!client.connecting) { Text(stringResource(R.string.mobile_connect_to_codex)) }
        if (client.connected && !client.signedIn && client.messages.isNotEmpty()) QuietButton(onClick=onAccounts) { Text(stringResource(R.string.mobile_sign_in_through_accounts)) }
        if (client.connected && client.signedIn && !client.busy && client.lastThreadId != null && client.threadId == null)
            QuietButton(onClick={ client.resume() }) { Text(stringResource(R.string.mobile_retry_opening_history)) }
        client.error?.let { Text(it, Modifier.heightIn(max = 100.dp).verticalScroll(rememberScrollState()).padding(12.dp), color = MaterialTheme.colorScheme.error) }
        if (client.error != null && client.threadId == null && !client.busy) QuietButton(onClick = client::newConversation) { Text(stringResource(R.string.mobile_keep_history_and_start_a_new_chat)) }
        if (client.busy) QuietButton(onClick = client::interrupt) { Text(if (client.status.startsWith("正在停止")) uiResources.getString(R.string.mobile_stopping_alt) else uiResources.getString(R.string.mobile_stop)) }
        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(input, { client.draft = it }, modifier = Modifier.weight(1f), placeholder = { Text(stringResource(R.string.mobile_give_codex_a_task)) }, maxLines = 4)
            PrimaryButton(onClick = { client.send(input); client.draft = "" }, enabled = input.isNotBlank() && client.signedIn && client.connected && !client.busy &&
                (client.lastThreadId == null || client.threadId != null)) { Text(stringResource(R.string.mobile_send)) }
        }
    }
    if (historyOpen) AlertDialog(onDismissRequest = { historyOpen = false }, title = { Text(stringResource(R.string.mobile_chat_history)) }, text = {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            LazyColumn(Modifier.fillMaxWidth().heightIn(max = 360.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(client.history, key = { it.id }) { entry ->
                    OutlinedCard(onClick = { historyOpen = false; onHistory(entry.id) }, modifier = Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(entry.title, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            Text(if (entry.updatedAt > 0) DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT).format(Date(entry.updatedAt * 1000)) else uiResources.getString(R.string.mobile_last_update_unknown),
                                style = MaterialTheme.typography.labelSmall)
                            Text(shortPath(entry.cwd, client.runtime.home), style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }
                if (client.historyCursor != null) item {
                    QuietButton(onClick = { client.loadHistory(more = true) }, enabled = !client.historyLoading) { Text(stringResource(R.string.mobile_load_older_chats)) }
                }
            }
            if (client.historyLoading) Text(stringResource(R.string.mobile_loading))
            else if (client.history.isEmpty() && client.historyError == null) Text(stringResource(R.string.mobile_no_previous_chats))
            client.historyError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        }
    }, confirmButton = { PrimaryButton(onClick = { historyOpen = false }) { Text(stringResource(R.string.mobile_close)) } },
        dismissButton = { QuietButton(onClick = { client.loadHistory() }, enabled = client.connected && !client.historyLoading) { Text(stringResource(R.string.mobile_refresh)) } })
    client.approvals.firstOrNull()?.let { approval ->
        AlertDialog(onDismissRequest = {}, title = { Text(approval.title) }, text = {
            SelectionContainer { Text(shortPathsInText(approval.detail, client.runtime.home), Modifier.heightIn(max = 320.dp).verticalScroll(rememberScrollState()), fontFamily=FontFamily.Monospace) }
        }, confirmButton = { PrimaryButton(onClick = { client.answerApproval(approval, true) }) { Text(stringResource(R.string.mobile_allow_once)) } },
            dismissButton = { QuietButton(onClick = { client.answerApproval(approval, false) }) { Text(stringResource(R.string.mobile_deny)) } })
    }
    if (closing) AlertDialog(onDismissRequest = { closing = false }, title = { Text(stringResource(R.string.mobile_end_chat)) }, text = { Text(stringResource(R.string.mobile_tasks_in_this_chat_will_stop_your_files_and)) },
        confirmButton = { PrimaryButton(onClick = onClose) { Text(stringResource(R.string.mobile_end_chat_2)) } }, dismissButton = { QuietButton(onClick = { closing = false }) { Text(stringResource(R.string.mobile_keep)) } })
}
