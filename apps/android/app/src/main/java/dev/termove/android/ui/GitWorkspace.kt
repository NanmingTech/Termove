package dev.termove.android.ui

import android.annotation.SuppressLint
import android.content.Context
import android.webkit.*
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import dev.termove.android.AppLanguage
import dev.termove.android.BuildConfig
import dev.termove.android.ai.AiClient
import dev.termove.android.ai.AiSettings
import dev.termove.android.remote.*
import dev.termove.android.terminal.TerminalWorkspace
import dev.termove.android.terminal.TermoveRuntime
import kotlinx.coroutines.*
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import kotlin.coroutines.resume

internal class GitTransport(
    private val context: Context,
    private val runtime: TermoveRuntime,
    private val ssh: RemoteConnection? = null,
    private val relay: RelayClient? = null,
    private val session: String = "",
) {
    val host = relay?.origin ?: ssh?.endpoint ?: ""
    private val key = relay?.origin ?: ssh?.let { it.id + ":" + it.endpoint } ?: "local"
    private val vault = DeviceSecrets(context, "git_credentials", "termove.github")
    private suspend fun process(q: JSONObject): JSONObject = coroutineScope {
        val cmd = if (ssh != null) {
            ssh.validate()
            val config = RemoteConnections(context, runtime.home).prepare(ssh)
            val args = "session git " + ssh.sessionId
            val command = if (ssh.platform == "windows") {
                val script = """§p = Join-Path §HOME '.termove/bin/wsh.exe'; if (!(Test-Path §p)) { §p = (Get-Command wsh.exe -ErrorAction Stop).Source }; & §p $args; exit §LASTEXITCODE""".replace('§','$')
                "powershell.exe -NoProfile -EncodedCommand " + java.util.Base64.getEncoder().encodeToString(script.toByteArray(Charsets.UTF_16LE))
            } else """for p in "§HOME/.termove/bin/termove-session" "§HOME/.termove/bin/wsh"; do if [ -x "§p" ]; then exec "§p" $args; fi; done; exec wsh $args""".replace('§','$')
            runtime.command(runtime.executable("bash"), "-c", "exec ssh \"\$@\"", "ssh", "-T", "-o", "BatchMode=yes", "-F", config.path, "termove-target", command)
        } else runtime.command(File(context.applicationInfo.nativeLibraryDir, "libtermove_gitwork.so").path)
        val process = cmd.redirectError(ProcessBuilder.Redirect.to(File("/dev/null"))).start()
        val watchdog = launch(start = CoroutineStart.UNDISPATCHED) {
            try { delay(125_000) } finally { if (process.isAlive) process.destroyForcibly() }
        }
        try {
            process.outputStream.bufferedWriter().use { it.write(q.toString()) }
            val result = process.inputStream.bufferedReader().use { reader ->
                val text = StringBuilder()
                val chunk = CharArray(8192)
                while (true) {
                    val count = reader.read(chunk)
                    if (count < 0) break
                    check(text.length + count <= 8 * 1024 * 1024)
                    text.append(chunk, 0, count)
                }
                text.toString()
            }
            check(process.waitFor() == 0)
            JSONObject(result)
        } finally {
            watchdog.cancel()
            process.destroy()
        }
    }

    suspend fun request(q: JSONObject): JSONObject = withContext(Dispatchers.IO) {
        val op = q.getString("op")
        val account = GitAccount({ vault.read(key) }, { vault.save(key,it) }, { vault.forget(key) })
        account.request(op,q.optString("token"),JSONObject(),{ !it.has("error") }) { action, token ->
            q.put("op",action)
            q.remove("token")
            if (token != null) q.put("token",token)
            relay?.git(session, q) ?: process(q)
        }
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
internal fun GitWorkspace(workspace: TerminalWorkspace, path: String, ssh: RemoteConnection? = null, relay: RelayClient? = null, session: String = "") {
    val context = LocalContext.current
    val zh = AppLanguage.wrap(context).resources.configuration.locales[0].language == "zh"
    val transport = remember(workspace, ssh, relay, session) { GitTransport(context, workspace.runtime, ssh, relay, session) }
    val scope = rememberCoroutineScope()
    var draft by rememberSaveable(path, transport.host, session) { mutableStateOf("") }
    val model = remember { AiSettings(context) }
    val files = setOf("index.html", "workspace.css", "mobile.css", "workspace.js", "mobile.js")
    val origin = "https://git.termove.invalid/"
    key(transport, path, zh) {
        AndroidView(modifier = Modifier.fillMaxSize(), factory = { ctx ->
            WebView(ctx).apply {
                // WebView treats WRAP_CONTENT as an unbounded document. Compose can still
                // measure the view at full size while CSS percentage heights resolve to zero.
                layoutParams = android.view.ViewGroup.LayoutParams(
                    android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                    android.view.ViewGroup.LayoutParams.MATCH_PARENT
                )
                val view = this
                setBackgroundColor(android.graphics.Color.rgb(16, 18, 22))
                settings.javaScriptEnabled = true
                settings.allowFileAccess = false
                settings.allowContentAccess = false
                settings.blockNetworkLoads = true
                webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest) = true
                    override fun shouldInterceptRequest(view: WebView, req: WebResourceRequest): WebResourceResponse {
                        val file = req.url.lastPathSegment
                        if (file !in files || req.url.toString() != origin + file)
                            return WebResourceResponse("text/plain", "UTF-8", null)
                        val mime = when (file!!.substringAfterLast('.')) { "js" -> "application/javascript"; "css" -> "text/css"; else -> "text/html" }
                        return WebResourceResponse(mime, "UTF-8", ctx.assets.open(file))
                    }
                }
                addJavascriptInterface(object {
                    @JavascriptInterface fun request(id: Int, input: String) {
                        scope.launch {
                            val result = runCatching {
                                val q = JSONObject(input)
                                when (q.optString("op")) {
                                    "settings" -> {
                                        val providers = withContext(Dispatchers.IO) {
                                            val list = mutableListOf<String>()
                                            if (model.configured()) list.add(model.profile().model)
                                            if (BuildConfig.BUNDLED_AGENTS) list.add("Codex")
                                            list
                                        }
                                        JSONObject().put("host", transport.host.ifEmpty { if (zh) "本机" else "This device" })
                                            .put("cwd", path.ifBlank { if (transport.host.isEmpty()) workspace.runtime.home.path else "" })
                                            .put("confirmWrites", transport.host.isNotEmpty()).put("zh", zh)
                                            .put("ai", JSONArray(providers)).put("draft",draft)
                                    }
                                    "draft" -> { draft = q.optString("value"); JSONObject() }
                                    "generate" -> {
                                        val instruction = if (zh) "只输出简体中文 Git 提交说明。" else "Return only an English Git commit message."
                                        val diff = q.getString("message").take(32000)
                                        val value = if (q.getString("name") == "Codex" && BuildConfig.BUNDLED_AGENTS) {
                                            suspendCancellableCoroutine { continuation ->
                                                val client = dev.termove.android.codex.CommandSuggester(ctx)
                                                continuation.invokeOnCancellation { view.post { client.cancel() } }
                                                client.commitDraft(instruction, diff) { text -> if (continuation.isActive) continuation.resume(text.orEmpty()) }
                                            }
                                        } else withContext(Dispatchers.IO) {
                                            AiClient().complete(model.credentials(),JSONArray().put(AiClient.message("system",instruction)).put(AiClient.message("user",diff)))
                                        }
                                        if (value.isBlank()) JSONObject().put("error","ai") else JSONObject().put("data",value)
                                    }
                                    else -> transport.request(q)
                                }
                            }.getOrElse { failure ->
                                val code = when (failure) {
                                    is CancellationException -> throw failure
                                    is javax.net.ssl.SSLException -> "tls"
                                    is java.security.GeneralSecurityException -> "credential"
                                    is java.net.SocketException, is java.net.SocketTimeoutException, is java.net.UnknownHostException -> "network"
                                    else -> if (input.contains("\"generate\"")) "ai" else "unavailable"
                                }
                                JSONObject().put("error", code)
                            }
                            view.evaluateJavascript("receiveGit($id,JSON.parse(" + JSONObject.quote(result.toString()) + "))", null)
                        }
                    }
                }, "TermoveGit")
                loadUrl(origin + "index.html")
            }
        }, onRelease = { it.removeJavascriptInterface("TermoveGit"); it.destroy() })
    }
}
