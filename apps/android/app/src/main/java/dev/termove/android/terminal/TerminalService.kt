package dev.termove.android.terminal

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.Binder
import android.os.IBinder
import dev.termove.android.MainActivity
import dev.termove.android.R
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.collect
import androidx.compose.runtime.snapshotFlow

class TerminalService : Service() {
    inner class LocalBinder : Binder() { val service get() = this@TerminalService }
    lateinit var workspace: TerminalWorkspace
        private set
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var foreground = false
    private var initialized = false
    private var destroyed = false
    private var preparing = false
    var progress = ""; private set
    var onProgress: ((String) -> Unit)? = null
    var ready: ((TerminalWorkspace?, String?) -> Unit)? = null
    var prepareError: String? = null
        private set
    val prepared get() = if (::workspace.isInitialized) workspace else null

    fun prepareWorkspace() {
        if (preparing || prepared != null) return
        preparing = true
        prepareError = null
        Thread {
            val main = Handler(Looper.getMainLooper())
            val result = runCatching { TermoveRuntime(this).apply { prepare { description -> main.post { progress = description; if (!destroyed) onProgress?.invoke(description) } } } }
            Handler(Looper.getMainLooper()).post {
                if (destroyed) return@post
                preparing = false
                result.onSuccess { runtime ->
                    workspace = TerminalWorkspace(this, preparedRuntime = runtime) { if (foreground) updateNotification() }
                    openInitialSession()
                    scope.launch { snapshotFlow { workspace.agents?.sessions?.size ?: 0 }.collect { if (foreground) updateNotification() } }
                }.onFailure { prepareError = it.localizedMessage ?: dev.termove.android.AppLanguage.wrap(this).getString(R.string.mobile_unable_to_prepare_runtime) }
                ready?.invoke(prepared, prepareError)
            }
        }.apply { name = "termove-runtime-setup"; start() }
    }

    fun openInitialSession() {
        if (initialized) return
        initialized = true
        workspace.create()
    }

    override fun onCreate() {
        super.onCreate()
        progress = dev.termove.android.AppLanguage.wrap(this).getString(R.string.mobile_checking_terminal_runtime)
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL, dev.termove.android.AppLanguage.wrap(this).getString(dev.termove.android.R.string.mobile_terminal_sessions), NotificationManager.IMPORTANCE_LOW)
        )
        prepareWorkspace()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            prepared?.closeAll()
            foreground = false
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }
        foreground = true
        startForeground(NOTIFICATION_ID, notification())
        return START_NOT_STICKY
    }

    override fun onBind(intent: Intent): IBinder = LocalBinder()
    override fun onDestroy() {
        foreground = false
        destroyed = true
        scope.cancel()
        ready = null
        onProgress = null
        prepared?.closeAll()
        prepared?.files?.close()
        super.onDestroy()
    }

    private fun updateNotification() {
        getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, notification())
    }

    private fun notification(): Notification {
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val stop = PendingIntent.getActivity(this, 1, Intent(this, MainActivity::class.java).setAction(CONFIRM_STOP), PendingIntent.FLAG_IMMUTABLE)
        val strings = dev.termove.android.AppLanguage.wrap(this)
        val running = prepared?.sessions?.count { it.terminal.isRunning && !it.remote } ?: 0
        val ssh = prepared?.sessions?.count { it.terminal.isRunning && it.remote } ?: 0
        val chats = prepared?.agents?.sessions?.size ?: 0
        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_terminal_notification)
            .setContentTitle(strings.getString(R.string.mobile_notification_summary, running, chats, ssh))
            .setContentText(strings.getString(R.string.mobile_tap_to_return_disconnecting_your_phone_leaves_host_tasks))
            .setContentIntent(open)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .addAction(Notification.Action.Builder(null, strings.getString(R.string.mobile_close_all_local_sessions_2), stop).build())
            .build()
    }

    companion object {
        private const val CHANNEL = "terminal_sessions"
        private const val NOTIFICATION_ID = 1
        const val CONFIRM_STOP = "dev.termove.mobile.CONFIRM_STOP"
        const val ACTION_STOP = "dev.termove.mobile.STOP_SESSIONS"
    }
}
