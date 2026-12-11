package dev.termove.android.ui

import androidx.compose.ui.res.stringResource
import dev.termove.android.R

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import dev.termove.android.ai.AiProvider
import dev.termove.android.terminal.TerminalWorkspace

@Composable
fun AccountsDialog(workspace: TerminalWorkspace, onDismiss: () -> Unit) {
    val uiResources = androidx.compose.ui.platform.LocalContext.current.resources
    val agents = workspace.agents
    val account = agents?.account
    val context = LocalContext.current
    var key by remember { mutableStateOf("") }
    LaunchedEffect(account?.signedIn) { if (account?.signedIn == true) key = "" }
    var models by remember { mutableStateOf(false) }
    var modelProvider by remember { mutableStateOf<AiProvider?>(null) }
    var codexSettings by remember { mutableStateOf(false) }
    var logout by remember { mutableStateOf(false) }
    LaunchedEffect(account) { account?.let { if (it.connected) it.refreshAccount() else it.connect() } }
    DisposableEffect(Unit) { onDispose { agents?.refreshAccounts() } }
    if (!codexSettings && !models) FullPage(stringResource(R.string.mobile_accounts), onDismiss) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState())) {
            if (account != null) {
                SectionLabel(uiResources.getString(R.string.mobile_coding_tools))
                ServiceRow("Codex", if(account.signedIn) (if(account.accountType == "apiKey") uiResources.getString(R.string.mobile_key_saved) else uiResources.getString(R.string.mobile_signed_in)) else uiResources.getString(R.string.mobile_signed_out), uiResources.getString(R.string.mobile_manage_codex_account_and_interface), "terminal") { codexSettings=true }
            }
            SectionLabel(stringResource(R.string.mobile_api_provider))
            AiProvider.entries.forEach { provider ->
                val profile = workspace.suggestions.settings.profile(provider)
                ServiceRow(provider.label, if(profile.hasKey) uiResources.getString(R.string.mobile_key_saved) else uiResources.getString(R.string.mobile_not_configured), uiResources.getString(R.string.mobile_configure)) { modelProvider=provider; models=true }
            }
            QuietButton(onClick={ modelProvider=null; models=true }, modifier=Modifier.padding(16.dp)) { Text(stringResource(R.string.mobile_configure_model_and_key)) }
        }
    }
    if (codexSettings && account != null) FullPage(uiResources.getString(R.string.mobile_codex_account_and_interface), { codexSettings = false; agents.refreshAccounts() }, uiResources.getString(R.string.mobile_back_to_accounts)) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {

                Text("Codex · " + if (account.signedIn) (if (account.accountType == "apiKey") uiResources.getString(R.string.mobile_key_saved) else uiResources.getString(R.string.mobile_signed_in)) else uiResources.getString(R.string.mobile_signed_out))
                if (account.signedIn && account.accountEmail.isNotBlank()) Text(account.accountEmail)
                if (!account.connected) QuietButton(onClick = { account.connect() }, enabled = !account.connecting) { Text(stringResource(R.string.mobile_connect_to_codex)) }
                if (account.signedIn) QuietButton(onClick = { logout = true }) { Text(stringResource(R.string.mobile_sign_out_of_codex)) }
                else {
                    PrimaryButton(onClick = account::login, enabled = account.connected) { Text(stringResource(R.string.mobile_sign_in_with_chatgpt)) }
                    account.loginCode?.let { code ->
                        Text(stringResource(R.string.mobile_copy_the_device_code_open_the_sign_in_page))
                        val clipboard = context.getSystemService(android.content.ClipboardManager::class.java)
                        QuietButton(onClick = { clipboard.setPrimaryClip(android.content.ClipData.newPlainText("Codex", code)) }) { Text(stringResource(R.string.mobile_copy_device_code)) }
                        SelectionContainer { Text(code, style = MaterialTheme.typography.headlineSmall) }
                        QuietButton(onClick = { account.loginUrl?.let { url -> runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }.onFailure { clipboard.setPrimaryClip(android.content.ClipData.newPlainText("Codex", url)); android.widget.Toast.makeText(context, uiResources.getString(R.string.mobile_sign_in_link_copied_open_it_in_a_browser), android.widget.Toast.LENGTH_LONG).show() } } }) { Text(stringResource(R.string.mobile_open_sign_in_page)) }
                        QuietButton(onClick = account::cancelLogin) { Text(stringResource(R.string.mobile_cancel_sign_in)) }
                    }
                    OutlinedTextField(key, { key = it }, label = { Text("Codex API Key") }, visualTransformation = PasswordVisualTransformation(), singleLine = true)
                    SecondaryButton(onClick = { account.loginWithKey(key.trim()) }, enabled = key.isNotBlank() && account.connected) { Text(stringResource(R.string.mobile_save_codex_key)) }
                }
                QuietButton(onClick = account::refreshAccount, enabled = account.connected) { Text(stringResource(R.string.mobile_refresh_account)) }
                account.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                Text(stringResource(R.string.mobile_open_codex_with))
                listOf("ask" to uiResources.getString(R.string.mobile_ask_every_time), "chat" to uiResources.getString(R.string.mobile_chat_recommended), "terminal" to uiResources.getString(R.string.mobile_terminal_interface)).forEach { (mode, label) ->
                    Row { RadioButton(agents.preferred == mode, { agents.preference(mode) }); QuietButton(onClick = { agents.preference(mode) }) { Text(label) } }
                }
                Text("codex --termove-chat / --termove-terminal", style=MaterialTheme.typography.bodySmall)
                HorizontalDivider()
        }
    }
    if (models) AiSettingsDialog(workspace.suggestions.settings, initialProvider=modelProvider) { models = false }
    if (logout && account != null) AlertDialog(onDismissRequest = { logout = false }, title = { Text(stringResource(R.string.mobile_sign_out_of_codex_2)) }, text = { Text(stringResource(R.string.mobile_this_stops_your_current_codex_chats_and_clears_their)) },
        confirmButton = { PrimaryButton(onClick = {
            agents.sessions.toList().forEach(agents::close); workspace.suggestions.cancel(); account.logout(); logout = false
        }) { Text(stringResource(R.string.mobile_sign_out)) } }, dismissButton = { QuietButton(onClick = { logout = false }) { Text(stringResource(R.string.mobile_cancel)) } })
}
