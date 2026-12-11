package dev.termove.android

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.time.LocalDate
import java.time.ZoneOffset
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

/** Only UTC daily totals and a locally generated installation ID enter the report. */
internal object UsageStats {
    private val handler = Handler(Looper.getMainLooper())
    private val sending = AtomicBoolean()
    private var context: Context? = null
    private var started = false
    private var lastTick = 0L
    private var lastInput = 0L
    private var nextUpload = 0L
    private var page = "terminal"
    private var aiSheet = false
    private fun prefs(ctx: Context) = ctx.getSharedPreferences("termove_usage", Context.MODE_PRIVATE)
    fun enabled(ctx: Context) = prefs(ctx).getBoolean("enabled", false)

    fun enable(ctx: Context, on: Boolean) {
        val edit = prefs(ctx).edit().clear().putBoolean("enabled", on)
        if (on) edit.putString("install", UUID.randomUUID().toString())
        edit.apply()
        lastTick = SystemClock.elapsedRealtime()
        lastInput = lastTick
        nextUpload = 0
        if (on && started) countFeature()
    }

    fun resume(ctx: Context) {
        if (!BuildConfig.PUBLISHED_BUILD || started) return
        context = ctx.applicationContext
        started = true
        lastTick = SystemClock.elapsedRealtime()
        lastInput = lastTick
        countFeature()
        handler.postDelayed(ticker, 15000)
    }

    fun pause() {
        if (!started) return
        tick()
        started = false
        handler.removeCallbacks(ticker)
        context?.let(::flush)
    }

    fun input() {
        if (!started) return
        val now = SystemClock.elapsedRealtime()
        if (now - lastInput >= 60000) tick()
        lastInput = now
    }

    fun page(name: String) {
        if (page == name) return
        tick()
        page = name
        if (started) countFeature()
    }

    fun aiSheet(open: Boolean) {
        if (aiSheet == open) return
        tick()
        aiSheet = open
        if (open && started) countFeature()
    }

    private fun countFeature() {
        val feature = if (aiSheet) "ai" else page
        if (feature in setOf("terminal", "ssh", "files", "ai")) add(feature, 1)
    }

    internal fun activeMillis(start: Long, end: Long, input: Long): Long =
        (minOf(end, input + 60000) - start).coerceIn(0, (end - start).coerceAtLeast(0))

    private fun tick() {
        if (!started) return
        val now = SystemClock.elapsedRealtime()
        val active = activeMillis(lastTick, now, lastInput)
        add("foreground_seconds", now - lastTick)
        add("active_seconds", active)
        val feature = if (aiSheet) "ai" else page
        if (feature in setOf("ai", "terminal", "ssh", "files")) add("${feature}_seconds", active)
        lastTick = now
    }

    private val ticker = object : Runnable {
        override fun run() {
            if (!started) return
            tick()
            val now = SystemClock.elapsedRealtime()
            if (now >= nextUpload) {
                context?.let(::flush)
                nextUpload = now + 300000
            }
            handler.postDelayed(this, 15000)
        }
    }

    private fun add(metric: String, amount: Long) {
        val ctx = context ?: return
        if (amount <= 0 || !enabled(ctx)) return
        val store = prefs(ctx)
        val edition = if (BuildConfig.BUNDLED_AGENTS) "international" else "domestic"
        val key = "${LocalDate.now(ZoneOffset.UTC)}|${BuildConfig.VERSION_NAME}|$edition|$metric"
        store.edit().putLong(key, store.getLong(key, 0) + amount).apply()
    }

    private fun flush(ctx: Context) {
        val store = prefs(ctx)
        val install = store.getString("install", null) ?: return
        if (!sending.compareAndSet(false, true)) return
        thread(name = "termove-usage", isDaemon = true) {
            try {
                reportPending(store, BuildConfig.PUBLISHED_BUILD, install, { send(it) }) { key, value ->
                    handler.post {
                        if (store.getString("install", null) == install) store.edit().putLong("sent/$key", value).apply()
                    }
                }
            } catch (_: java.io.IOException) {
                // Next foreground interval retries the same cumulative counters.
            } finally {
                sending.set(false)
            }
        }
    }

    internal fun reportPending(
        store: android.content.SharedPreferences,
        published: Boolean,
        install: String,
        send: (JSONObject) -> Boolean,
        onSent: (String, Long) -> Unit,
    ) {
        if (!published || !store.getBoolean("enabled", false)) return
        val oldest = LocalDate.now(ZoneOffset.UTC).minusDays(7).toString()
        for ((key, raw) in store.all) {
            if (store.getString("install", null) != install) break
            if (raw !is Long || key.startsWith("sent/")) continue
            val parts = key.split('|')
            if (parts.size != 4) continue
            val (day, version, edition, metric) = parts
            if (day < oldest) {
                store.edit().remove(key).remove("sent/$key").apply()
                continue
            }
            val value = if (metric.endsWith("_seconds")) raw / 1000 else raw
            if (value <= store.getLong("sent/$key", 0)) continue
            val point = JSONObject().put("install", install).put("day", day).put("version", version)
                .put("platform", "android").put("edition", edition).put("metric", metric).put("value", value)
            if (!send(point)) break
            onSent(key, value)
        }
    }

    internal fun send(point: JSONObject, open: (URL) -> HttpURLConnection = { it.openConnection() as HttpURLConnection }): Boolean {
        val connection = open(URL("https://termove.nanmingtech.com/api/usage"))
        try {
            val bytes = point.toString().toByteArray(Charsets.UTF_8)
            connection.requestMethod = "POST"
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 5000
            connection.readTimeout = 5000
            connection.doOutput = true
            connection.setRequestProperty("User-Agent", "Termove")
            connection.setRequestProperty("Content-Type", "application/json")
            connection.setFixedLengthStreamingMode(bytes.size)
            connection.outputStream.use { it.write(bytes) }
            return connection.responseCode == 204
        } finally {
            connection.disconnect()
        }
    }
}
