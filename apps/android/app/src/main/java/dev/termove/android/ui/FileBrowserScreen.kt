package dev.termove.android.ui

import androidx.compose.ui.res.stringResource
import dev.termove.android.R

import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.compose.ui.platform.LocalContext
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.termove.android.files.FileBrowserController
import dev.termove.android.files.FileEntry
import dev.termove.android.remote.RelayProfiles
import dev.termove.android.remote.RemoteConnection
import dev.termove.android.remote.RemoteConnections
import dev.termove.android.terminal.TerminalWorkspace
import java.io.File

private fun entryDetails(entry: FileEntry): String {
    val size = if (entry.directory) "文件夹" else formatSize(entry.size)
    return if (entry.modified > 0L) size + " · " + java.text.DateFormat.getDateInstance().format(java.util.Date(entry.modified)) else size
}

@Composable
fun FileBrowserScreen(
    workspace: TerminalWorkspace,
    onTerminal: () -> Unit,
    onGit: (File) -> Unit,
    navigationEnabled: Boolean = true,
    onEnsureService: () -> Unit = {},
    onOpenRemoteSsh: ((RemoteConnection) -> Unit)? = null,
    onOpenRemoteRelay: ((String) -> Unit)? = null,
) {
    val uiResources = androidx.compose.ui.platform.LocalContext.current.resources
    val isEnglish = androidx.compose.ui.platform.LocalConfiguration.current.locales[0]?.language == "en"
    val browser = workspace.files
    val context = LocalContext.current
    var pathInput by remember { mutableStateOf<String?>(null) }
    var menu by remember { mutableStateOf(false) }
    var grid by rememberSaveable { mutableStateOf(false) }
    var storageHelp by rememberSaveable { mutableStateOf(false) }
    var search by rememberSaveable { mutableStateOf<String?>(null) }
    var sort by rememberSaveable { mutableStateOf("name") }
    val sortByModified = sort == "modified" || sort == "最近修改"
    var edit by remember { mutableStateOf<String?>(null) }
    var editSource by remember { mutableStateOf<FileEntry?>(null) }
    var newName by remember { mutableStateOf("") }
    var folderActions by remember { mutableStateOf<FileEntry?>(null) }
    val folderPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri -> uri?.let(browser::authorize) }
    val filePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> uri?.let(browser::chooseFile) }
    val storageSettings = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { browser.refreshStorage() }
    val current = browser.current
    BackHandler(enabled = navigationEnabled && (browser.selected != null || !browser.showingLocations)) {
        when {
            browser.selected != null -> browser.dismissSelection()
            browser.path.size > 1 -> browser.up()
            else -> browser.showLocations()
        }
    }
    fun terminal(file: File, newSession: Boolean) {
        runCatching {
            onEnsureService()
            if (newSession || workspace.selected == null) workspace.create(file)
            else workspace.changeDirectory(file).getOrThrow()
        }.fold(onSuccess = { onTerminal() }, onFailure = { browser.report(it.message ?: if (isEnglish) "Unable to open terminal." else "无法打开终端。") })
    }
    fun pathLabel(index: Int, entry: FileEntry): String = when {
        index != 0 -> entry.name
        entry.local && entry.file.canonicalFile == browser.home.canonicalFile -> "~"
        entry.local -> browser.storageLocations.firstOrNull { it.root.canonicalFile == entry.file.canonicalFile }?.label ?: entry.name
        else -> entry.name
    }
    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
        Column(Modifier.fillMaxSize().navigationBarsPadding()) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                if (browser.showingLocations) Text(stringResource(R.string.mobile_locations), Modifier.weight(1f).padding(8.dp), style = MaterialTheme.typography.titleMedium)
                else {
                    QuietButton(onClick = { browser.showLocations() }) { Text(stringResource(R.string.mobile_locations)) }
                    val scroll = rememberScrollState()
                    LaunchedEffect(browser.path, scroll.maxValue) { scroll.scrollTo(scroll.maxValue) }
                    Row(Modifier.weight(1f).horizontalScroll(scroll), verticalAlignment = Alignment.CenterVertically) {
                        browser.path.forEachIndexed { index, entry ->
                            Text("/", color = MaterialTheme.colorScheme.onSurfaceVariant)
                            QuietButton(onClick = { browser.goTo(index) }, enabled = !browser.loading) {
                                Text(pathLabel(index, entry), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 160.dp))
                            }
                        }
                    }
                }
                if (!browser.showingLocations) ToolIcon(if(grid) "list" else "grid", if(grid) uiResources.getString(R.string.mobile_show_list) else uiResources.getString(R.string.mobile_show_grid)) { grid=!grid }
                Box {
                    ToolIcon("more", uiResources.getString(R.string.mobile_file_options)) { menu = true }
                    DropdownMenu(menu, onDismissRequest = { menu = false }) {
                        if (current != null) DropdownMenuItem(text = { Text("Git") }, onClick = {
                            menu = false
                            if (current.local) onGit(current.file) else browser.report(uiResources.getString(R.string.git_import))
                        })
                        DropdownMenuItem(text = { Text(stringResource(R.string.mobile_enter_path)) }, onClick = { menu = false; pathInput = shortPath(current?.takeIf { it.local }?.file?.path ?: browser.home.path, browser.home) })
                        if (!browser.showingLocations) {
                            DropdownMenuItem(text = { Text(stringResource(R.string.mobile_search_files)) }, onClick = { menu = false; search = "" })
                            val sortPrefix = if (isEnglish) "Sort" else "排序"
                            val sortLabel = if (sortByModified) uiResources.getString(R.string.mobile_last_modified) else uiResources.getString(R.string.mobile_name)
                            DropdownMenuItem(text = { Text("$sortPrefix · $sortLabel") }, onClick = { menu = false; sort = if (sortByModified) "name" else "modified" })
                            if (current?.local == true && current.file.canWrite()) for (action in listOf("新建文件", "新建文件夹")) {
                                DropdownMenuItem(text = { Text(action) }, onClick = { menu = false; editSource = null; newName = ""; edit = action })
                            }
                            DropdownMenuItem(text = { Text(stringResource(R.string.mobile_refresh)) }, onClick = { menu = false; browser.refreshStorage(force = true) })
                            DropdownMenuItem(text = { Text(if (browser.showHidden) uiResources.getString(R.string.mobile_hide_hidden_files) else uiResources.getString(R.string.mobile_show_hidden_files)) }, onClick = { menu = false; browser.showHidden = !browser.showHidden })
                            if (current?.local == true) {
                                DropdownMenuItem(text = { Text(stringResource(R.string.mobile_copy_full_path)) }, onClick = { menu = false; context.getSystemService(android.content.ClipboardManager::class.java).setPrimaryClip(android.content.ClipData.newPlainText(uiResources.getString(R.string.mobile_path), current.file.path)); browser.report(uiResources.getString(R.string.mobile_full_path_copied)) })
                                DropdownMenuItem(text = { Text(stringResource(R.string.mobile_show_full_path)) }, onClick = { menu = false; browser.report(current.file.path) })
                                DropdownMenuItem(text = { Text(stringResource(R.string.mobile_switch_current_terminal_to_this_folder)) }, onClick = { menu = false; browser.current?.takeIf { it.local && !browser.loading && browser.error == null }?.let { terminal(it.file, false) } })
                            }
                        }
                        DropdownMenuItem(text = { Text(stringResource(R.string.mobile_phone_storage_permission)) }, onClick = { menu = false; storageHelp = true })
                    }
                }
            }
            if (!browser.showingLocations) Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(browser.locationLabel(), Modifier.weight(1f), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                ToolIcon("up", uiResources.getString(R.string.mobile_parent_folder)) { if (browser.path.size > 1) browser.up() else browser.showLocations() }
            }
            browser.notice?.let { notice ->
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(notice, Modifier.weight(1f), fontSize = 12.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    QuietButton(onClick = { browser.clearNotice() }) { Text(stringResource(R.string.mobile_collapse)) }
                }
            }
            if (browser.importBusy) Column(Modifier.padding(horizontal = 16.dp)) {
                LinearProgressIndicator(Modifier.fillMaxWidth())
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("${if (browser.cancelling) uiResources.getString(R.string.mobile_cancelling) else uiResources.getString(R.string.mobile_copying)} · ${browser.progress?.entries ?: 0} 项 · ${browser.progress?.name.orEmpty()} · ${formatSize(browser.progress?.bytes)}", Modifier.weight(1f), fontSize = 12.sp)
                    QuietButton(onClick = { browser.cancelImport() }, enabled = !browser.cancelling) { Text(stringResource(R.string.mobile_cancel_import)) }
                }
            }
            if (!browser.showingLocations && browser.moreEntries) QuietButton(onClick = browser::more) { Text("已浏览 ${browser.entries.size} 项 · 加载更多") }
            if (!browser.showingLocations && search != null) OutlinedTextField(search.orEmpty(), { search = it }, label = { Text(stringResource(R.string.mobile_search_loaded_files)) },
                singleLine = true, trailingIcon = { QuietButton(onClick = { search = null }) { Text(stringResource(R.string.mobile_close)) } })
            val savedSshHosts = remember(browser.showingLocations) { RemoteConnections(context, browser.home).load() }
            val savedRelayOrigins = remember(browser.showingLocations) { RelayProfiles(context.applicationContext).addresses() }
            if (browser.showingLocations) LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                item {
                    LocationCard("手机存储", if (browser.storageAllowed) "已授权" else "未授权") {
                        if (browser.storageAllowed) {
                            browser.storageLocations.firstOrNull()?.let { browser.openLocal(it.root) } ?: browser.report("未发现可用的手机存储。")
                        } else storageHelp = true
                    }
                }
                if (browser.storageAllowed) items(browser.storageLocations.filter { it.volumeId != "primary" }, key = { it.volumeId }) { location ->
                    LocationCard(location.label, "存储卡或 USB · 原文件") { browser.openLocal(location.root) }
                }
                item { LocationCard("Termove 文件", "本机") { browser.openLocal(browser.home) } }
                if (savedSshHosts.isNotEmpty() || savedRelayOrigins.isNotEmpty()) {
                    item {
                        HorizontalDivider(Modifier.padding(vertical = 8.dp))
                        Text(stringResource(R.string.mobile_remote_hosts), style = MaterialTheme.typography.titleSmall)
                    }
                    items(savedSshHosts, key = { "ssh-${it.id}" }) { host ->
                        val platformBadge = if (host.platform == "windows") "Windows · SSH" else "${uiResources.getString(R.string.mobile_ssh_host)} · ${host.endpoint}"
                        LocationCard(host.label, platformBadge) {
                            onOpenRemoteSsh?.invoke(host)
                        }
                    }
                    items(savedRelayOrigins, key = { "relay-$it" }) { origin ->
                        LocationCard(origin.removePrefix("https://"), stringResource(R.string.mobile_personal_relay)) {
                            onOpenRemoteRelay?.invoke(origin)
                        }
                    }
                }
                item {
                    HorizontalDivider(Modifier.padding(vertical = 8.dp))
                    Text(stringResource(R.string.mobile_other_sources), style = MaterialTheme.typography.titleSmall)
                }
                items(browser.grants, key = { it.uri.toString() }) { grant ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f).clickable { browser.openGrant(grant) }.padding(vertical = 12.dp)) {
                            Text(grant.name)
                            Text("系统授权来源${if (grant.persistent) "" else " · 临时"}", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        QuietButton(onClick = { browser.forget(grant); browser.showLocations() }, modifier = Modifier.semantics { contentDescription = "移除文件夹入口 ${grant.name}" }) { Text(stringResource(R.string.mobile_remove)) }
                    }
                }
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        SecondaryButton(onClick = { folderPicker.launch(null) }, modifier = Modifier.weight(1f)) { Text(stringResource(R.string.mobile_add_source)) }
                        QuietButton(onClick = { filePicker.launch(arrayOf("*/*")) }, modifier = Modifier.weight(1f)) { Text(stringResource(R.string.mobile_choose_file)) }
                    }
                }
            } else {
                Box(Modifier.weight(1f).fillMaxWidth()) {
                    when {
                        browser.loading -> CircularProgressIndicator(Modifier.align(Alignment.Center))
                        browser.error != null -> Column(Modifier.align(Alignment.Center).padding(24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            Text(browser.error!!, color = MaterialTheme.colorScheme.error)
                            Text(stringResource(R.string.mobile_unavailable_folders_are_never_copied_automatically), fontSize = 12.sp)
                            if (current?.local == true && browser.locationLabel().startsWith("手机存储")) QuietButton(onClick = { storageHelp = true }) { Text(stringResource(R.string.mobile_check_storage_permission)) }
                            QuietButton(onClick = { browser.showLocations() }) { Text(stringResource(R.string.mobile_back_to_locations)) }
                        }
                        else -> {
                            val filtered = browser.entries.filter { (browser.showHidden || !it.name.startsWith('.')) && it.name.contains(search.orEmpty(), true) }
                            val shown = if (sortByModified) filtered.sortedByDescending { it.modified } else filtered
                            if (shown.isEmpty()) Text(if (!search.isNullOrEmpty()) uiResources.getString(R.string.mobile_no_matching_files) else if (browser.entries.isNotEmpty()) uiResources.getString(R.string.mobile_only_hidden_files_here_show_them_from_the_menu) else uiResources.getString(R.string.mobile_this_folder_is_empty), Modifier.align(Alignment.Center), color = MaterialTheme.colorScheme.onSurfaceVariant)
                            if (grid) LazyVerticalGrid(GridCells.Adaptive(148.dp), Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp),
                                horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                                items(shown, key = { it.uri.toString() }) { entry ->
                                    Surface(color=MaterialTheme.colorScheme.surface, shape=MaterialTheme.shapes.small) {
                                        Column {
                                            Column(Modifier.fillMaxWidth().clickable { browser.enter(entry) }.padding(16.dp), verticalArrangement=Arrangement.spacedBy(8.dp)) {
                                                FileGlyph(entry.directory)
                                                Text(entry.name, maxLines=2, overflow=TextOverflow.Ellipsis)
                                                Text(entryDetails(entry), style=MaterialTheme.typography.bodySmall, color=MaterialTheme.colorScheme.onSurfaceVariant)
                                            }
                                            QuietButton(onClick={ folderActions=entry }, modifier=Modifier.semantics { contentDescription= if(entry.directory) "文件夹 ${entry.name} 的操作" else "文件 ${entry.name} 的操作" }) { Text(stringResource(R.string.mobile_actions)) }
                                        }
                                    }
                                }
                            } else LazyColumn(Modifier.fillMaxSize(), contentPadding=PaddingValues(horizontal=8.dp)) {
                                items(shown, key={ it.uri.toString() }) { entry ->
                                    Row(Modifier.fillMaxWidth().heightIn(min=64.dp).clickable { browser.enter(entry) }.padding(start=12.dp, end=4.dp), verticalAlignment=Alignment.CenterVertically, horizontalArrangement=Arrangement.spacedBy(16.dp)) {
                                        FileGlyph(entry.directory)
                                        Column(Modifier.weight(1f).padding(vertical=12.dp)) {
                                            Text(entry.name, maxLines=2, overflow=TextOverflow.Ellipsis)
                                            Text(entryDetails(entry), style=MaterialTheme.typography.bodySmall, color=MaterialTheme.colorScheme.onSurfaceVariant)
                                        }
                                        ToolIcon("more", if(entry.directory) "文件夹 ${entry.name} 的操作" else "文件 ${entry.name} 的操作") { folderActions=entry }
                                    }
                                    HorizontalDivider(Modifier.padding(start=52.dp, end=8.dp))
                                }
                            }
                        }
                    }
                }
                if (current != null && !browser.loading && browser.error == null) {
                    HorizontalDivider()
                    if (current.local) Row(Modifier.fillMaxWidth().padding(12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        PrimaryButton(onClick = { browser.current?.takeIf { it.local && !browser.loading && browser.error == null }?.let { terminal(it.file, true) } }, modifier = Modifier.semantics { contentDescription = uiResources.getString(R.string.mobile_open_terminal_in_current_folder) }) { TermoveIcon("terminal", tint=MaterialTheme.colorScheme.onPrimary); Spacer(Modifier.width(8.dp)); Text(stringResource(R.string.mobile_open_terminal)) }
                    } else Row(Modifier.fillMaxWidth().padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(stringResource(R.string.mobile_copy_this_source_into_termove_before_running_commands_here), Modifier.weight(1f), fontSize = 12.sp)
                        QuietButton(onClick = { browser.requestImport(current) }, enabled = !browser.importBusy) { Text(stringResource(R.string.mobile_copy_to_termove)) }
                    }
                }
            }
        }
    }
    if (storageHelp) AlertDialog(onDismissRequest = { storageHelp = false }, title = { Text(stringResource(R.string.mobile_access_phone_storage)) }, text = {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(if (browser.phoneStorage.supported) uiResources.getString(R.string.mobile_allow_access_to_all_files_in_system_settings_to_open) else uiResources.getString(R.string.mobile_direct_storage_access_requires_android_11_or_later_use_termove))
            Text(stringResource(R.string.mobile_this_permission_also_applies_to_terminals_you_run_in), fontSize = 13.sp)
        }
    }, confirmButton = { if (browser.phoneStorage.supported) PrimaryButton(onClick = {
        storageHelp = false
        runCatching { storageSettings.launch(Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:${context.packageName}"))) }
            .onFailure { browser.report("无法打开授权页，请从系统设置中打开 Termove 的所有文件访问权限。") }
    }) { Text(stringResource(R.string.mobile_open_system_settings)) } }, dismissButton = { QuietButton(onClick = { storageHelp = false }) { Text(stringResource(R.string.mobile_skip_permission)) } })
    edit?.let { action ->
        AlertDialog(onDismissRequest = { edit = null }, title = { Text(action) }, text = { Column {
            Text(current?.file?.path.orEmpty())
            OutlinedTextField(newName, { newName = it }, label = { Text(stringResource(R.string.mobile_name)) }, singleLine = true)
        } }, confirmButton = { QuietButton(enabled = current != null && newName.isNotBlank(), onClick = {
            current?.let { browser.editEntry(it, editSource, newName, action == "新建文件夹") }; edit = null
        }) { Text(stringResource(R.string.mobile_save)) } }, dismissButton = { QuietButton(onClick = { edit = null }) { Text(stringResource(R.string.mobile_cancel)) } })
    }
    folderActions?.let { entry ->
        AlertDialog(onDismissRequest = { folderActions = null }, title = { Text(entry.name) }, text = { Column {
            QuietButton(onClick = { context.getSystemService(android.content.ClipboardManager::class.java).setPrimaryClip(android.content.ClipData.newPlainText(uiResources.getString(R.string.mobile_locations), if(entry.local) entry.file.path else entry.uri.toString())); folderActions = null }) { Text(stringResource(R.string.mobile_copy_path)) }
            if (entry.local && current?.file?.canWrite() == true) QuietButton(onClick = { editSource = entry; newName = entry.name; folderActions = null; edit = uiResources.getString(R.string.mobile_rename) }) { Text(stringResource(R.string.mobile_rename)) }
        } }, confirmButton = {
            if (entry.local && !entry.directory) { QuietButton(onClick = { folderActions = null; browser.enter(entry) }) { Text(stringResource(R.string.mobile_view_file)) } }
            else if (entry.local) Row {
                QuietButton(onClick = { folderActions = null; onGit(entry.file) }) { Text("Git") }
                PrimaryButton(onClick = { folderActions = null; terminal(entry.file, true) }, modifier = Modifier.semantics { contentDescription = uiResources.getString(R.string.mobile_open_terminal_in_selected_folder) }) { Text(stringResource(R.string.mobile_open_terminal)) }
            } else PrimaryButton(onClick = { folderActions = null; browser.requestImport(entry) }, modifier = Modifier.semantics { contentDescription = uiResources.getString(R.string.mobile_copy_selected_folder) }) { Text(stringResource(R.string.mobile_copy_to_termove)) }
        }, dismissButton = { QuietButton(onClick = { folderActions = null }) { Text(stringResource(R.string.mobile_cancel)) } })
    }
    browser.pendingImport?.let { folder ->
        AlertDialog(onDismissRequest = browser::dismissImport, title = { Text(stringResource(R.string.mobile_copy_to_termove_2)) }, text = {
            Column {
                Text(stringResource(R.string.mobile_copy_details, folder.name))
                browser.previousCopy?.let { copy ->
                    Text(shortPath(copy.path, browser.home))
                    QuietButton(onClick = browser::openPreviousCopy) { Text(stringResource(R.string.mobile_open_previous_copy)) }
                }
            }
        }, confirmButton = { PrimaryButton(onClick = { browser.import(folder) }, enabled = !browser.importBusy) { Text(stringResource(R.string.mobile_copy_and_open)) } },
            dismissButton = { QuietButton(onClick = browser::dismissImport) { Text(stringResource(R.string.mobile_cancel)) } })
    }
    pathInput?.let { value ->
        AlertDialog(onDismissRequest = { pathInput = null }, title = { Text(stringResource(R.string.mobile_open_local_path)) },
            text = { OutlinedTextField(value = value, onValueChange = { pathInput = it }, singleLine = true, label = { Text(stringResource(R.string.mobile_absolute_path_or_folder)) }) },
            confirmButton = { PrimaryButton(onClick = {
                val input = value.trim()
                val file = when { input == "~" -> browser.home; input.startsWith("~/") -> File(browser.home, input.removePrefix("~/")); else -> File(input) }
                if (!file.isAbsolute) browser.report("请输入绝对路径，或使用 ~/ 开头。") else browser.openLocal(file)
                pathInput = null
            }) { Text(stringResource(R.string.mobile_open)) } }, dismissButton = { QuietButton(onClick = { pathInput = null }) { Text(stringResource(R.string.mobile_cancel)) } })
    }

}


@Composable
private fun LocationCard(title: String, subtitle: String, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick=onClick).padding(vertical=16.dp), verticalAlignment=Alignment.CenterVertically, horizontalArrangement=Arrangement.spacedBy(16.dp)) {
        TermoveIcon("folder")
        Text(title, Modifier.weight(1f))
        Text(subtitle, style=MaterialTheme.typography.bodySmall, color=MaterialTheme.colorScheme.onSurfaceVariant)
    }
    HorizontalDivider()
}

@Composable
private fun FileGlyph(folder: Boolean) { TermoveIcon(if(folder) "folder" else "file", if(folder) "文件夹" else "文件") }

internal fun formatSize(size: Long?): String = when {
    size == null -> "大小未知"
    size < 1024 -> "$size B"
    size < 1024 * 1024 -> "%.1f KiB".format(size / 1024.0)
    else -> "%.1f MiB".format(size / (1024.0 * 1024))
}
