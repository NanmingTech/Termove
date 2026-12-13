package dev.termove.android

import androidx.compose.ui.res.stringResource
import dev.termove.android.R

import android.Manifest
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.IBinder
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.*
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import dev.termove.android.terminal.TerminalService
import dev.termove.android.terminal.TerminalWorkspace
import dev.termove.android.ui.TermoveScreen

class MainActivity : ComponentActivity() {
    override fun attachBaseContext(base: Context) = super.attachBaseContext(AppLanguage.wrap(base))

    var workspace by mutableStateOf<TerminalWorkspace?>(null)
        private set
    private var pendingSessionLink by mutableStateOf<String?>(null)
    private var bound = false
    private var service: TerminalService? = null
    private var progress by mutableStateOf("正在检查终端运行环境…")
    private var runtimeError by mutableStateOf<String?>(null)
    private var askNotifications by mutableStateOf(false)
    private var confirmStop by mutableStateOf(false)
    private val notificationPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) {}
    private val updateProgress: (String) -> Unit = { progress = it }
    private val updateWorkspace: (TerminalWorkspace?, String?) -> Unit = { result, error ->
        workspace = result
        runtimeError = error
    }
    private val connection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName, binder: IBinder) {
            val connected = (binder as TerminalService.LocalBinder).service
            service = connected
            progress = connected.progress
            connected.onProgress = updateProgress
            connected.ready = updateWorkspace
            workspace = connected.prepared
            runtimeError = connected.prepareError
        }
        override fun onServiceDisconnected(name: ComponentName) { workspace = null }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.rgb(16, 18, 22)),
        )
        confirmStop = savedInstanceState?.getBoolean("confirmStop") ?: (intent.action == TerminalService.CONFIRM_STOP)
        pendingSessionLink =
            if (savedInstanceState != null) savedInstanceState.getString("pendingSessionLink")
            else if (intent.action == Intent.ACTION_VIEW) intent.dataString
            else null
        startTerminalService()
        bound = bindService(Intent(this, TerminalService::class.java), connection, Context.BIND_AUTO_CREATE)
        val permissionPrefs = getSharedPreferences("ui_permissions", MODE_PRIVATE)
        if (savedInstanceState == null && !permissionPrefs.getBoolean("notificationAsked", false) && Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            askNotifications = true
        }
        setContent {
            TermoveScreen(
                workspace,
                onNewSession = { startTerminalService(); workspace?.create() },
                sessionLink = pendingSessionLink,
                consumeLink = { pendingSessionLink = null },
                runtimeProgress = progress,
                onEnsureService = ::startTerminalService,
            )
            if (runtimeError != null) AlertDialog(onDismissRequest = {}, title = { Text(stringResource(R.string.mobile_runtime_setup_failed)) },
                text = { Text(runtimeError.orEmpty()) }, confirmButton = { TextButton(onClick = {
                    runtimeError = null
                    service?.prepareWorkspace()
                }) { Text(stringResource(R.string.mobile_retry)) } })
            if (workspace != null && askNotifications && !confirmStop) {
                fun dismiss() {
                    askNotifications = false
                    permissionPrefs.edit().putBoolean("notificationAsked", true).apply()
                }
                AlertDialog(onDismissRequest = ::dismiss, title = { Text(stringResource(R.string.mobile_return_to_the_terminal_from_notifications)) },
                    text = { Text(stringResource(R.string.mobile_use_the_notification_to_view_local_terminals_and_return)) },
                    confirmButton = { TextButton(onClick = { dismiss(); notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS) }) { Text(stringResource(R.string.mobile_set_up_terminal_notifications)) } },
                    dismissButton = { TextButton(onClick = ::dismiss) { Text(stringResource(R.string.mobile_skip_for_now)) } })
            }
            if (confirmStop) AlertDialog(onDismissRequest = { confirmStop = false }, title = { Text(stringResource(R.string.mobile_close_all_local_sessions)) },
                text = { Text(stringResource(R.string.mobile_end_local_scope, workspace?.sessions?.size ?: 0, workspace?.agents?.sessions?.size ?: 0)) },
                confirmButton = { TextButton(enabled = workspace != null, onClick = {
                    confirmStop = false
                    startService(Intent(this, TerminalService::class.java).setAction(TerminalService.ACTION_STOP))
                }) { Text(stringResource(R.string.mobile_close_all)) } }, dismissButton = { TextButton(onClick = { confirmStop = false }) { Text(stringResource(R.string.mobile_keep_sessions)) } })
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putBoolean("confirmStop", confirmStop)
        outState.putString("pendingSessionLink", pendingSessionLink)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (intent.action == TerminalService.CONFIRM_STOP) confirmStop = true
        if (intent.action == Intent.ACTION_VIEW) pendingSessionLink = intent.dataString
    }

    private fun startTerminalService() {
        ContextCompat.startForegroundService(this, Intent(this, TerminalService::class.java))
    }

    override fun onResume() {
        super.onResume()
        FirstOpen.report(applicationContext)
        UsageStats.resume(applicationContext)
        workspace?.files?.refreshStorage()
        workspace?.agents?.let { agents ->
            if (agents.account.connected) agents.account.refreshAccount()
            agents.refreshAccounts()
        }
    }

    override fun onUserInteraction() {
        super.onUserInteraction()
        UsageStats.input()
    }

    override fun onPause() {
        UsageStats.pause()
        super.onPause()
    }

    override fun onDestroy() {
        service?.let { connected ->
            if (connected.ready === updateWorkspace) connected.ready = null
            if (connected.onProgress === updateProgress) connected.onProgress = null
        }
        if (bound) unbindService(connection)
        workspace = null
        super.onDestroy()
    }
}
