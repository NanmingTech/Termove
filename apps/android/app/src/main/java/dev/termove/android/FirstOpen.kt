package dev.termove.android

import android.content.Context
import android.content.SharedPreferences
import java.net.ConnectException
import java.net.HttpURLConnection
import java.net.URL
import java.net.UnknownHostException
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

internal object FirstOpen {
    private val busy = AtomicBoolean()

    fun report(context: Context) {
        if (!BuildConfig.PUBLISHED_BUILD) return
        if (!busy.compareAndSet(false, true)) return
        thread(name = "first-open", isDaemon = true) {
            try {
                val prefs = context.getSharedPreferences("first_open", Context.MODE_PRIVATE)
                sendIfNew(prefs, { newInstallPath(context) }, BuildConfig.PUBLISHED_BUILD) { send(it) }
            } catch (_: Exception) {
                // Startup and the terminal work offline.
            } finally {
                busy.set(false)
            }
        }
    }

    private fun newInstallPath(context: Context): String? {
        @Suppress("DEPRECATION")
        val info = context.packageManager.getPackageInfo(context.packageName, 0)
        if (info.firstInstallTime != info.lastUpdateTime) return null
        val edition = if (BuildConfig.BUNDLED_AGENTS) "international" else "domestic"
        return "${BuildConfig.VERSION_NAME}/android/$edition"
    }

    internal fun sendIfNew(prefs: SharedPreferences, newInstallPath: () -> String?, published: Boolean, send: (String) -> Boolean) {
        if (!published || prefs.getBoolean("done", false)) return
        val path = prefs.getString("pending", null) ?: newInstallPath()
        if (path == null) {
            prefs.edit().putBoolean("done", true).commit()
            return
        }
        // Claim before sending. A lost reply must not count the installation twice.
        if (!prefs.edit().putString("pending", path).putBoolean("done", true).commit()) return
        if (!send(path)) prefs.edit().putBoolean("done", false).commit()
    }

    // False means no event was recorded and the next foreground launch can retry.
    internal fun send(path: String, open: (URL) -> HttpURLConnection = { it.openConnection() as HttpURLConnection }): Boolean {
        val connection = open(URL("https://termove.nanmingtech.com/api/first-open/$path"))
        try {
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 5000
            connection.readTimeout = 5000
            connection.requestMethod = "POST"
            connection.setRequestProperty("User-Agent", "Termove")
            connection.setRequestProperty("Cookie", "")
            connection.doOutput = true
            connection.setFixedLengthStreamingMode(0)
            connection.outputStream.use { }
            return connection.responseCode !in setOf(404, 503)
        } catch (e: java.io.IOException) {
            return e !is UnknownHostException && e !is ConnectException
        } finally {
            connection.disconnect()
        }
    }
}
