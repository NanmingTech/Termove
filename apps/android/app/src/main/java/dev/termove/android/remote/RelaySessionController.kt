package dev.termove.android.remote

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.util.concurrent.atomic.AtomicLong
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject

class RelaySessionController(
    context: Context,
    private val onClearFilesState: () -> Unit = {},
) {
    private val appContext = context.applicationContext
    private val profiles = RelayProfiles(appContext)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val epoch = AtomicLong()
    private val main = Handler(Looper.getMainLooper())
    private var lastAppliedSeedNonce = 0

    private fun tr(en: String, zh: String): String {
        val lang = dev.termove.android.AppLanguage.selection(appContext)
        val useEn = lang == "en" || (lang == "system" && appContext.resources.configuration.locales[0]?.language == "en")
        return if (useEn) en else zh
    }

    var addresses by mutableStateOf(profiles.addresses())
    var address by mutableStateOf("")
    var target by mutableStateOf("")
    var typed by mutableStateOf("")
    var client by mutableStateOf<RelayClient?>(null)
    var tasks by mutableStateOf(emptyList<RelayTask>())
    var selected by mutableStateOf<RelayTask?>(null)
    var preview by mutableStateOf<String?>(null)
    var socket by mutableStateOf<WebSocket?>(null)
    var frame by mutableStateOf("")
    var command by mutableStateOf("")
    var busy by mutableStateOf(false)
    var message by mutableStateOf("")
    var history by mutableStateOf<String?>(null)
    var forget by mutableStateOf(false)
    var panelOpen by mutableStateOf(false)
    var showFiles by mutableStateOf(false)
    var pasteText by mutableStateOf<String?>(null)
    var pasteExpanded by mutableStateOf(false)

    val stored: Boolean
        get() = runCatching { RelayAddress.origin(address) in addresses }.getOrDefault(false)

    fun refreshAddresses() {
        addresses = profiles.addresses()
    }

    fun applySeed(seed: String, seedNonce: Int) {
        if (seed.isEmpty() || seedNonce == 0 || seedNonce == lastAppliedSeedNonce) return
        lastAppliedSeedNonce = seedNonce
        runCatching { RelayAddress.parse(seed) }
            .onSuccess { reset(it.origin, it.task) }
            .onFailure { message = it.message ?: tr("Invalid relay link", "无效的中继链接") }
    }

    fun openPastePreview(value: String) {
        if (value.isNotEmpty()) {
            pasteExpanded = false
            pasteText = value
        }
    }

    fun detach() {
        epoch.incrementAndGet()
        socket?.send("""{"op":"detach"}""")
        socket?.close(1000, "detach")
        socket = null
        pasteText = null
        pasteExpanded = false
        frame = ""
        command = ""
        busy = false
    }

    fun reset(value: String, id: String = "") {
        detach()
        address = value
        target = id
        typed = ""
        client = null
        tasks = emptyList()
        selected = null
        preview = null
        history = null
        forget = false
        showFiles = false
        onClearFilesState()
        message = ""
    }

    fun close() {
        epoch.incrementAndGet()
        socket?.send("""{"op":"detach"}""")
        socket?.close(1000, "detach")
        socket = null
        pasteText = null
        pasteExpanded = false
        history = null
        panelOpen = false
        showFiles = false
        onClearFilesState()
        frame = ""
        command = ""
        busy = false
    }

    fun showPreview(task: RelayTask) {
        val current = client ?: return
        val version = epoch.incrementAndGet()
        busy = true
        selected = task
        preview = null
        message = ""
        scope.launch {
            try {
                val text = withContext(Dispatchers.IO) { current.preview(task.id) }
                if (epoch.get() == version) preview = text
            } catch (e: Exception) {
                if (epoch.get() == version) message = e.message ?: "无法预览"
            } finally {
                if (epoch.get() == version) busy = false
            }
        }
    }

    fun connect() {
        val version = epoch.incrementAndGet()
        val source = address
        val credential = typed.trim()
        busy = true
        message = ""
        client = null
        selected = null
        preview = null
        tasks = emptyList()
        scope.launch {
            try {
                val (connected, list) =
                    withContext(Dispatchers.IO) {
                        val origin = RelayAddress.origin(source)
                        val token =
                            credential.ifEmpty {
                                profiles.read(origin)
                                    ?: throw IllegalArgumentException("请先输入此中继为本设备单独生成的凭据")
                            }
                        val relay = RelayClient(origin, token)
                        val result = relay.sessions()
                        if (credential.isNotEmpty() && epoch.get() == version) {
                            profiles.save(origin, credential)
                        }
                        relay to result
                    }
                if (epoch.get() != version) return@launch
                client = connected
                address = connected.origin
                typed = ""
                addresses = profiles.addresses()
                tasks = list
                if (target.isNotEmpty()) {
                    val found = list.find { it.id == target }
                    if (found != null) showPreview(found) else message = "指定任务已结束或未列出，请从会话列表选择。"
                } else if (list.isEmpty()) {
                    message = "此主机还没有持久会话。"
                }
            } catch (e: Exception) {
                if (epoch.get() == version) message = e.message ?: "连接失败"
            } finally {
                if (epoch.get() == version) busy = false
            }
        }
    }

    fun attach(initialCols: Int = 80, initialRows: Int = 24) {
        val current = client ?: return
        val task = selected ?: return
        val version = epoch.incrementAndGet()
        var attached = false
        busy = true
        message = tr("Taking control…", "正在接管…")
        val listener =
            object : WebSocketListener() {
                override fun onMessage(webSocket: WebSocket, text: String) {
                    if (text.length > RelayClient.maxFrame) {
                        webSocket.close(1009, "frame too large")
                        return
                    }
                    val event = runCatching { JSONObject(text) }.getOrNull() ?: return
                    main.post {
                        if (epoch.get() != version) return@post
                        when (event.optString("type")) {
                            "attached",
                            "frame" -> {
                                attached = true
                                busy = false
                                frame = event.optString("data")
                                message = tr("In control", "已接管")
                            }
                            "ended" -> {
                                detach()
                                message = tr("Session ended.", "任务已结束。")
                            }
                        }
                    }
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    main.post {
                        if (epoch.get() == version) {
                            detach()
                            preview = null
                            message =
                                if (response?.code == 401) tr("Device credential invalid or revoked", "设备凭据无效或已撤销")
                                else if (attached) tr("Disconnected. Refresh to check network and authorization.", "连接已断开，请刷新核对网络和授权。")
                                else tr("Unable to take control. Check host connection and device authorization.", "无法接管，请检查主机连接及设备授权。")
                        }
                    }
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    main.post {
                        if (epoch.get() == version) {
                            detach()
                            preview = null
                            message = when (code) {
                                4001 -> tr("Device credential revoked by host.", "设备凭据已被主机撤销。")
                                4002 -> tr("Another device took over this session.", "另一台设备已接管该会话。")
                                else -> tr("Disconnected. Refresh to check the current controller and authorization.", "已断开，请刷新核对当前控制设备和授权。")
                            }
                        }
                    }
                }
            }
        socket = current.attach(task.id, initialCols, initialRows, listener)
    }

    fun loadHistory() {
        val active = client ?: return
        val id = selected?.id ?: return
        scope.launch {
            runCatching { withContext(Dispatchers.IO) { active.preview(id) } }
                .onSuccess { history = it }
                .onFailure { message = it.message.orEmpty() }
        }
    }

    fun send(value: String) {
        if (value.toByteArray(Charsets.UTF_8).size > 32768) {
            message = tr("Input is too long", "输入过长")
            return
        }
        if (socket?.send(JSONObject().put("op", "input").put("data", value).toString()) != true) {
            message = tr("Failed to send input.", "未能发送输入。")
        }
    }

    fun sendResize(cols: Int, rows: Int) {
        socket?.send(
            JSONObject()
                .put("op", "resize")
                .put("cols", cols)
                .put("rows", rows)
                .toString()
        )
    }

    fun forgetCurrentOrigin() {
        runCatching { profiles.forget(address) }
            .onSuccess {
                addresses = profiles.addresses()
                reset("")
            }
            .onFailure {
                message = it.message.orEmpty()
                forget = false
            }
    }
}
