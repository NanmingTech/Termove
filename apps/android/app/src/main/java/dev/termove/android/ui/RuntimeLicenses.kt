package dev.termove.android.ui

import dev.termove.android.R
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@Composable
internal fun RuntimeLicenses(close: () -> Unit) {
    val uiResources = androidx.compose.ui.platform.LocalContext.current.resources
    val assets = LocalContext.current.assets
    var paths by remember { mutableStateOf(emptyList<String>()) }
    var selected by remember { mutableStateOf<String?>(null) }
    var body by remember { mutableStateOf("") }
    LaunchedEffect(Unit) {
        paths = withContext(Dispatchers.IO) {
            fun collect(path: String): List<String> {
                val children = assets.list(path).orEmpty().sorted()
                return if (children.isEmpty()) listOf(path) else children.flatMap { collect("$path/$it") }
            }
            (collect("licenses") + collect("runtime/licenses")).filter { it != "licenses" && it != "runtime/licenses" }
        }
    }
    LaunchedEffect(selected) {
        body = ""
        selected?.let { path -> body = withContext(Dispatchers.IO) {
            runCatching { assets.open(path).bufferedReader().use { it.readText() } }.getOrElse { uiResources.getString(R.string.mobile_unable_to_open_license) }
        } }
    }
    val back = { if (selected != null) selected = null else close() }
    FullPage(selected?.substringAfterLast('/') ?: uiResources.getString(R.string.mobile_open_source_licenses), back) {
        if (selected == null) LazyColumn { items(paths) { path ->
            TextButton(onClick = { selected = path }) { Text(path.removePrefix("runtime/licenses/").removePrefix("licenses/")) }
        } } else SelectionContainer { Text(body, Modifier.verticalScroll(rememberScrollState()).padding(16.dp)) }
    }
}
