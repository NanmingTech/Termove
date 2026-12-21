package dev.termove.android.ui

import androidx.compose.ui.res.stringResource
import dev.termove.android.R

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import dev.termove.android.BuildConfig
import dev.termove.android.UsageStats
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import dev.termove.android.terminal.TerminalWorkspace

@Composable
internal fun SettingsPage(workspace: TerminalWorkspace, onAccounts: () -> Unit, onModels: () -> Unit, onClose: () -> Unit) {
    val uiResources = androidx.compose.ui.platform.LocalContext.current.resources
    val ctx = LocalContext.current
    var languages by remember { mutableStateOf(false) }
    val language = dev.termove.android.AppLanguage.selection(ctx)
    val scroll = rememberScrollState()
    var about by rememberSaveable { mutableStateOf(false) }
    if (about) {
        AboutPage { about = false }
        return
    }
    FullPage(stringResource(R.string.mobile_settings_and_runtime), onClose) {
        Column(Modifier.verticalScroll(scroll)) {
            Box {
                QuietButton(onClick = { languages = true }) { Text("Language · 语言 · " + when (language) { "en" -> "English"; "system" -> stringResource(R.string.mobile_system_language); else -> "简体中文" }) }
                DropdownMenu(languages, { languages = false }) {
                    listOf("zh" to "简体中文", "en" to "English", "system" to stringResource(R.string.mobile_system_language)).forEach { (value, label) ->
                        DropdownMenuItem(text = { Text(label) }, onClick = {
                            languages = false
                            dev.termove.android.AppLanguage.select(ctx, value)
                            var base: android.content.Context = ctx
                            while (base is android.content.ContextWrapper && base !is android.app.Activity) base = base.baseContext
                            (base as? android.app.Activity)?.recreate()
                        })
                    }
                }
            }
            SectionLabel(stringResource(R.string.mobile_services))
            ServiceRow(stringResource(R.string.mobile_accounts), uiResources.getString(R.string.mobile_sign_in_and_services), uiResources.getString(R.string.mobile_open_accounts), onClick=onAccounts)
            ServiceRow(stringResource(R.string.mobile_ai_models), workspace.suggestions.settings.selected.label, uiResources.getString(R.string.mobile_configure_keys_and_models), "settings", onModels)
            SectionLabel(stringResource(R.string.mobile_terminal))
            QuietButton(onClick = {
                ctx.startActivity(android.content.Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, ctx.packageName))
            }) { Text(stringResource(R.string.mobile_terminal_notification_settings)) }
            ListItem(headlineContent={ Text(stringResource(R.string.mobile_runtime_environment)) }, supportingContent={ Text("Bash · Git · ripgrep · curl · Python 3.14 · pip") }, leadingContent={ TermoveIcon("terminal") })
            ListItem(headlineContent={ Text(stringResource(R.string.mobile_installed_packages)) }, supportingContent={ Text(workspace.runtime.installedPackages() + "\n终端输入 pkg search 查看可装工具；pkg reset --yes 全部清掉") }, leadingContent={ TermoveIcon("terminal") })
            ListItem(headlineContent={ Text(stringResource(R.string.mobile_local_files)) }, supportingContent={ Text("~") }, leadingContent={ TermoveIcon("folder") })
            Text("剩余空间 ${android.text.format.Formatter.formatShortFileSize(ctx, workspace.runtime.home.usableSpace)}。可选工具仅支持 Android 用户 0；下载中断后重新执行同一条 pkg install 命令。",
                Modifier.padding(16.dp), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            HorizontalDivider()
            ListItem(
                modifier = Modifier.clickable { about = true },
                headlineContent = { Text(stringResource(R.string.mobile_about)) },
                leadingContent = { TermoveIcon("help") },
                trailingContent = { TermoveIcon("up", modifier = Modifier.rotate(90f)) },
            )
        }
    }
}

@Composable
private fun AboutPage(onClose: () -> Unit) {
    val ctx = LocalContext.current
    val uriHandler = LocalUriHandler.current
    val scroll = rememberScrollState()
    var usageEnabled by remember { mutableStateOf(UsageStats.enabled(ctx)) }
    var licenses by rememberSaveable { mutableStateOf(false) }
    if (licenses) {
        RuntimeLicenses { licenses = false }
        return
    }
    FullPage(stringResource(R.string.mobile_about), onClose) {
        Column(Modifier.verticalScroll(scroll)) {
            ListItem(
                headlineContent = { Text("Termove ${BuildConfig.VERSION_NAME}") },
                supportingContent = { Text(stringResource(R.string.mobile_nanming_tech)) },
            )
            Text(
                stringResource(if (BuildConfig.PUBLISHED_BUILD) R.string.mobile_on_first_open_the_published_app_sends_its_version_platform
                    else R.string.mobile_development_builds_do_not_send_first_open_or_usage_statistics),
                Modifier.padding(16.dp), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            ListItem(
                headlineContent = { Text(stringResource(R.string.mobile_usage_statistics)) },
                supportingContent = { Text(stringResource(R.string.mobile_send_feature_counts_and_usage_time_to_nanming_tech)) },
                trailingContent = {
                    Switch(enabled = BuildConfig.PUBLISHED_BUILD, checked = usageEnabled, onCheckedChange = {
                        UsageStats.enable(ctx, it)
                        usageEnabled = it
                    })
                },
            )
            val isEn = androidx.compose.ui.platform.LocalConfiguration.current.locales[0]?.language == "en"
            val privacyUrl = buildString {
                append("https://termove.nanmingtech.com")
                if (!BuildConfig.BUNDLED_AGENTS) append("/domestic")
                append(if (isEn) "/#privacy" else "/zh#privacy")
            }
            ListItem(
                modifier = Modifier.clickable { uriHandler.openUri(privacyUrl) },
                headlineContent = { Text(stringResource(R.string.mobile_privacy_policy)) },
                trailingContent = { TermoveIcon("up", modifier = Modifier.rotate(90f)) },
            )
            HorizontalDivider()
            ServiceRow(
                stringResource(R.string.mobile_open_source_licenses),
                stringResource(R.string.mobile_termux_terminal_components_and_runtime_software),
                stringResource(R.string.mobile_view_licenses),
                icon = "file",
                onClick = { licenses = true },
            )
        }
    }
}

@Composable
internal fun SectionLabel(title: String) {
    Text(title, Modifier.padding(start=16.dp, top=24.dp, bottom=8.dp), style=MaterialTheme.typography.labelSmall, color=MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
internal fun HelpPage(onClose: () -> Unit) {
    val uiResources = androidx.compose.ui.platform.LocalContext.current.resources
    FullPage(uiResources.getString(R.string.mobile_using_termove), onClose, uiResources.getString(R.string.mobile_ok)) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement=Arrangement.spacedBy(16.dp)) {
            Text(stringResource(R.string.mobile_terminals_and_files), style=MaterialTheme.typography.titleMedium)
            Text(stringResource(R.string.mobile_open_files_with_the_folder_icon_use_navigation_to))
            HorizontalDivider()
            Text(stringResource(R.string.mobile_python_and_optional_tools), style=MaterialTheme.typography.titleMedium)
            Text(stringResource(R.string.mobile_run_python3_script_py_or_pip_install_requests_use))
            HorizontalDivider()
            Text(stringResource(R.string.mobile_keyboard_and_gestures), style=MaterialTheme.typography.titleMedium)
            Text(stringResource(R.string.mobile_long_press_to_copy_pinch_to_change_text_size))
            HorizontalDivider()
            Text(stringResource(R.string.mobile_ask_ai), style=MaterialTheme.typography.titleMedium)
            Text(stringResource(R.string.mobile_configure_your_model_in_accounts_ask_ai_from_the))
            HorizontalDivider()
            Text(stringResource(R.string.mobile_preview_and_save), style=MaterialTheme.typography.titleMedium)
            Text("用 termove-open \"文件路径\" 查看图片、PDF、音视频和文档。文件操作菜单可分享、保存到手机或在其他应用打开。云来源须先确认复制到 Termove，修改不会同步回原文件。")
            HorizontalDivider()
            Text(stringResource(R.string.mobile_sessions_and_data), style=MaterialTheme.typography.titleMedium)
            Text(stringResource(R.string.mobile_switching_apps_or_unfolding_a_device_keeps_sessions_alive))
            Text(stringResource(R.string.mobile_terminal_components_by_termux_gplv3_including_upstream_apache_2), style=MaterialTheme.typography.bodySmall)
        }
    }
}
