package dev.termove.android.ui

import androidx.compose.ui.res.stringResource
import dev.termove.android.R

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import dev.termove.android.ai.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.json.JSONArray

@Composable
fun AiSettingsDialog(store: AiSettings, initialProvider: AiProvider? = null, onDismiss: () -> Unit) {
    val uiResources = androidx.compose.ui.platform.LocalContext.current.resources
    var provider by remember { mutableStateOf(initialProvider ?: store.selected) }
    var endpoint by remember { mutableStateOf(store.profile(initialProvider ?: store.selected).endpoint) }
    var model by remember { mutableStateOf(store.profile(initialProvider ?: store.selected).model) }
    var hasKey by remember { mutableStateOf(store.profile(initialProvider ?: store.selected).hasKey) }
    var key by remember { mutableStateOf("") }
    var providerMenu by remember { mutableStateOf(false) }
    var modelMenu by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf<String?>(null) }
    var testing by remember { mutableStateOf(false) }
    var active by remember { mutableStateOf<AiClient?>(null) }
    val scope = rememberCoroutineScope()
    DisposableEffect(Unit) { onDispose { active?.cancel(); key = "" } }
    var pendingLeave by remember { mutableStateOf<(() -> Unit)?>(null) }
    fun leave(action: () -> Unit) {
        val profile = store.profile(provider)
        if (key.isNotEmpty() || endpoint != profile.endpoint || model != profile.model) pendingLeave = action else action()
    }
    pendingLeave?.let { next ->
        AlertDialog(onDismissRequest = { pendingLeave = null }, title = { Text(stringResource(R.string.mobile_unsaved_changes)) },
            text = { Text(stringResource(R.string.mobile_continue_editing_and_save_your_changes_or_discard_this)) },
            confirmButton = { QuietButton(onClick = { pendingLeave = null }) { Text(stringResource(R.string.mobile_keep_editing)) } },
            dismissButton = { QuietButton(onClick = { pendingLeave = null; next() }) { Text(stringResource(R.string.mobile_discard_edits)) } })
    }
    FullPage(stringResource(R.string.mobile_ai_models), { leave(onDismiss) }) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            SectionLabel(stringResource(R.string.mobile_provider_and_endpoint))
            Box {
                SecondaryButton(onClick = { providerMenu = true }, enabled = !testing) { Text(provider.label) }
                DropdownMenu(providerMenu, { providerMenu = false }) {
                    AiProvider.entries.forEach { item -> DropdownMenuItem(text = { Text(item.label) }, onClick = {
                        providerMenu = false
                        leave { provider = item; val profile = store.profile(item)
                        endpoint = profile.endpoint; model = profile.model; hasKey = profile.hasKey
                        key = ""; message = null }
                    }) }
                }
            }
            OutlinedTextField(endpoint, { endpoint = it; message = null }, enabled = !testing, singleLine = true,
                label = { Text(stringResource(R.string.mobile_endpoint_https)) }, modifier = Modifier.fillMaxWidth())
            Text(stringResource(R.string.mobile_base_url_or_chat_completions), style = MaterialTheme.typography.bodySmall)
            OutlinedTextField(model, { model = it; message = null }, enabled = !testing, singleLine = true,
                label = { Text(stringResource(R.string.mobile_model_name)) }, modifier = Modifier.fillMaxWidth())
            if (provider.models.isNotEmpty()) Box {
                QuietButton(onClick = { modelMenu = true }, enabled = !testing) { Text(stringResource(R.string.mobile_choose_model)) }
                DropdownMenu(modelMenu, { modelMenu = false }) {
                    provider.models.forEach { item -> DropdownMenuItem(text = { Text(item) }, onClick = { model = item; modelMenu = false; message = null }) }
                }
            }
            OutlinedTextField(key, { key = it; message = null }, enabled = !testing, singleLine = true,
                visualTransformation = PasswordVisualTransformation(), label = { Text(if (hasKey) uiResources.getString(R.string.mobile_key_saved_leave_blank_to_keep_enter_a_value_to) else "API Key") },
                modifier = Modifier.fillMaxWidth())
            if (hasKey) QuietButton(onClick = {
                runCatching { store.deleteKey(provider) }.fold(onSuccess = { hasKey = false; key = ""; message = "已删除本机 Key。" }, onFailure = { message = it.message })
            }, enabled = !testing) { Text(stringResource(R.string.mobile_delete_saved_key)) }
            var privacy by remember { mutableStateOf(false) }
            QuietButton(onClick={ privacy=!privacy }) { Text(stringResource(R.string.mobile_key_and_context_privacy)) }
            if(privacy) Text(stringResource(R.string.mobile_keys_are_encrypted_on_this_device_and_bound_to), style=MaterialTheme.typography.bodySmall)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                PrimaryButton(onClick = {
                    runCatching { store.save(provider, endpoint, model, key) }.fold(onSuccess = {
                        key = ""; hasKey = true; message = "已保存，终端 AI 将使用此模型。"
                    }, onFailure = { message = it.message ?: "保存失败，请重试。" })
                }, enabled = !testing) { Text(stringResource(R.string.mobile_save)) }
                SecondaryButton(onClick = {
                    val credentials = runCatching { store.credentials(provider, endpoint, model, key) }.getOrElse { message = it.message; return@SecondaryButton }
                    val client = AiClient(); active = client; testing = true; message = null
                    scope.launch {
                        try {
                            withTimeout(120_000) {
                                withContext(Dispatchers.IO) { client.complete(credentials, JSONArray().put(AiClient.message("user", "Reply OK."))) }
                            }
                            message = "连接成功。当前填写的配置可用；修改后请点保存。"
                        } catch (e: Exception) {
                            message = (e as? AiFailure)?.message ?: "测试超时或已取消，请检查网络后重试。"
                        } finally { client.cancel(); active = null; testing = false }
                    }
                }, enabled = !testing) { Text(if (testing) uiResources.getString(R.string.mobile_testing) else uiResources.getString(R.string.mobile_test_connection)) }
            }
            if (testing) { LinearProgressIndicator(Modifier.fillMaxWidth()); QuietButton(onClick = { active?.cancel() }) { Text(stringResource(R.string.mobile_cancel_connection_test)) } }
            message?.let { Text(it) }
        }
    }
}
