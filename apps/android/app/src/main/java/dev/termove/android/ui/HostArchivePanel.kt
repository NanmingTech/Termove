package dev.termove.android.ui

import androidx.compose.ui.res.stringResource
import dev.termove.android.R

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import dev.termove.android.remote.HostArchive
import dev.termove.android.remote.RemoteConnection
import java.io.ByteArrayOutputStream
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
internal fun HostArchivePanel(hosts: List<RemoteConnection>, imported: List<RemoteConnection>, setImported: (List<RemoteConnection>) -> Unit, review: (RemoteConnection) -> Unit) {
    val uiResources = androidx.compose.ui.platform.LocalContext.current.resources
    var open by rememberSaveable { mutableStateOf(imported.isNotEmpty()) }
    LaunchedEffect(imported.isNotEmpty()) {
        if (imported.isNotEmpty()) open = true
    }
    QuietButton(onClick = { open = !open }) { Text(stringResource(R.string.mobile_encrypted_host_backup)) }
    if (!open) return
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var exporting by rememberSaveable { mutableStateOf(imported.isEmpty()) }
    var password by rememberSaveable { mutableStateOf("") }
    var pickedList by rememberSaveable { mutableStateOf(arrayListOf<String>()) }
    var confirmation by rememberSaveable { mutableStateOf("") }
    var message by rememberSaveable { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    val validIds = hosts.map { it.id }.toSet()
    val activePicked = pickedList.filter { it in validIds }.toSet()
    fun transfer(uri: Uri?, save: Boolean) {
        if (uri == null) return
        val pass = password
        val selected = hosts.filter { it.id in activePicked }
        busy = true; message = ""; setImported(emptyList())
        scope.launch {
            try {
                if (save) {
                    withContext(Dispatchers.IO) {
                        val data = HostArchive.encrypt(selected, pass)
                        requireNotNull(context.contentResolver.openOutputStream(uri,"wt")).bufferedWriter().use { it.write(data) }
                    }
                    message = "已保存加密备份"
                } else {
                    val decoded = withContext(Dispatchers.IO) {
                        val bytes = ByteArrayOutputStream()
                        requireNotNull(context.contentResolver.openInputStream(uri)).use { input ->
                            val buffer = ByteArray(8192)
                            while (true) {
                                val n = input.read(buffer)
                                if (n < 0) break
                                require(bytes.size() + n <= HostArchive.maxBytes) { "备份文件过大" }
                                bytes.write(buffer,0,n)
                            }
                        }
                        HostArchive.decrypt(bytes.toString("UTF-8"),pass)
                    }
                    setImported(decoded)
                    message = "逐台预览并保存，未处理的主机会留在这里"
                }
                password = ""; confirmation = ""
            } catch (e: Exception) { message = e.message ?: "无法打开备份" } finally { busy = false }
        }
    }
    val create = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { transfer(it,true) }
    val select = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { transfer(it,false) }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row {
            FilterChip(selected=exporting, enabled=!busy, onClick={exporting=true;password="";confirmation="";message=""}, label={Text(stringResource(R.string.mobile_export))})
            Spacer(Modifier.width(8.dp))
            FilterChip(selected=!exporting, enabled=!busy, onClick={exporting=false;password="";confirmation="";message=""}, label={Text(stringResource(R.string.mobile_import))})
        }
        if (exporting) {
            Text(stringResource(R.string.mobile_select_hosts_to_export_the_backup_includes_addresses_and))
            hosts.forEach { host ->
                Row(verticalAlignment=androidx.compose.ui.Alignment.CenterVertically) {
                    Checkbox(
                        checked = host.id in activePicked,
                        enabled = !busy,
                        onCheckedChange = { checked ->
                            val next = if (checked) activePicked + host.id else activePicked - host.id
                            pickedList = ArrayList(next)
                        },
                    )
                    Text(host.choiceLabel)
                }
            }
        }
        OutlinedTextField(password,{password=it},label={Text(if(exporting) uiResources.getString(R.string.mobile_backup_passphrase_at_least_12_characters) else uiResources.getString(R.string.mobile_backup_passphrase))}, singleLine=true,
            visualTransformation=PasswordVisualTransformation(), keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Password, autoCorrectEnabled=false),
            enabled=!busy, modifier=Modifier.fillMaxWidth())
        if (exporting) OutlinedTextField(confirmation, { confirmation = it }, label = { Text(stringResource(R.string.mobile_confirm_backup_passphrase)) },
            singleLine = true, visualTransformation = PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth())
        OutlinedButton(enabled=!busy && if(exporting) activePicked.isNotEmpty() && password.length>=12 && confirmation == password else password.isNotEmpty(),
            onClick={if(exporting) create.launch("termove-hosts.json") else select.launch(arrayOf("application/json","text/plain","application/octet-stream"))}) {
            Text(if (busy) uiResources.getString(R.string.mobile_working) else if(exporting) uiResources.getString(R.string.mobile_save_encrypted_backup) else uiResources.getString(R.string.mobile_choose_and_unlock_file))
        }
        if(message.isNotEmpty()) Text(message)
        imported.forEach { host -> QuietButton(onClick={review(host)}) { Text(stringResource(R.string.mobile_preview) + host.choiceLabel) } }
    }
}
