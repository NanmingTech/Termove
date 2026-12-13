package dev.termove.android

import android.content.Context
import android.graphics.Bitmap
import androidx.test.platform.app.InstrumentationRegistry
import android.content.pm.ActivityInfo
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.ui.Modifier
import androidx.test.core.app.ActivityScenario
import dev.termove.android.ui.GitWorkspace
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import androidx.test.core.app.ApplicationProvider
import dev.termove.android.remote.DeviceSecrets
import dev.termove.android.terminal.TermoveRuntime
import dev.termove.android.ui.GitTransport
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.io.File
import java.util.UUID
import java.net.InetAddress
import java.net.ServerSocket
import kotlin.concurrent.thread

class GitIntegrationTest {
    /** Serve the disposable repository using Git's read-only HTTP protocol. */
    private class HttpRepository(private val root: File) : AutoCloseable {
        private val socket = ServerSocket(0, 4, InetAddress.getByName("127.0.0.1"))
        val url = "http://127.0.0.1:" + socket.localPort + "/project.git"
        private val server = thread(isDaemon = true, name = "git-fixture") {
            while (!socket.isClosed) {
                val client = try { socket.accept() } catch (_: java.net.SocketException) { break }
                client.use {
                    it.soTimeout = 3_000
                    val input = it.getInputStream().bufferedReader()
                    val resource = input.readLine()?.substringAfter(' ')?.substringBefore(' ')?.substringBefore('?') ?: ""
                    while (!input.readLine().isNullOrEmpty()) { /* consume request headers */ }
                    val file = File(root,resource.removePrefix("/project.git/")).canonicalFile
                    val exists = resource.startsWith("/project.git/") && file.path.startsWith(root.canonicalPath + "/") && file.isFile
                    val bytes = if (exists) file.readBytes() else byteArrayOf()
                    val status = if (exists) "200 OK" else "404 Not Found"
                    val out = it.getOutputStream()
                    out.write("HTTP/1.1 $status\r\nContent-Type: text/plain\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n".toByteArray())
                    out.write(bytes)
                }
            }
        }
        override fun close() {
            socket.close()
            server.join(4_000)
        }
    }

    private fun webView(view: View): WebView? {
        if (view is WebView) return view
        if (view is ViewGroup) {
            for (i in 0 until view.childCount) webView(view.getChildAt(i))?.let { return it }
        }
        return null
    }

    private fun awaitScript(scenario: ActivityScenario<MainActivity>, script: String) {
        val deadline = SystemClock.elapsedRealtime() + 25_000
        do {
            val latch = CountDownLatch(1)
            var ready = false
            scenario.onActivity { activity ->
                val view = webView(activity.window.decorView)
                if (view == null) latch.countDown()
                else view.evaluateJavascript(script) { result -> ready = result == "true"; latch.countDown() }
            }
            if (latch.await(2, TimeUnit.SECONDS) && ready) return
            SystemClock.sleep(100)
        } while (SystemClock.elapsedRealtime() < deadline)
        val latch = CountDownLatch(1)
        var layout = ""
        scenario.onActivity { activity ->
            webView(activity.window.decorView)?.evaluateJavascript("""
                [innerWidth, innerHeight, ...['html', 'body', 'main', '.scm', '.scm-body',
                 '.scm-sidebar', '.scm-path', '.scm-detail'].map(s => {
                  const e=document.querySelector(s)
                  if (!e) return s
                  const r=e.getBoundingClientRect()
                  return [s, r.x, r.y, r.width, r.height, e.scrollWidth, getComputedStyle(e).display,
                    document.elementFromPoint(r.x+8,r.y+20)?.className]
                })]
            """.trimIndent()) { result -> layout = result; latch.countDown() }
        }
        latch.await(2, TimeUnit.SECONDS)
        fail("Git view did not reach the expected UI state: $script\n$layout")
    }

    private fun capture(scenario: ActivityScenario<MainActivity>, context: Context, name: String) {
        if (InstrumentationRegistry.getArguments().getString("gitScreenshots") != "true") return
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val latch = CountDownLatch(1)
        scenario.onActivity { activity ->
            val view = checkNotNull(webView(activity.window.decorView))
            check(view.isShown && view.width > 0 && view.height > 0)
            view.postVisualStateCallback(1, object : WebView.VisualStateCallback() {
                override fun onComplete(requestId: Long) {
                    view.postOnAnimation { view.postOnAnimation { latch.countDown() } }
                }
            })
        }
        assertTrue("WebView did not paint", latch.await(20, TimeUnit.SECONDS))
        instrumentation.waitForIdleSync()
        SystemClock.sleep(1500)
        val screen = instrumentation.uiAutomation.takeScreenshot()
        File(context.cacheDir, "$name.png").outputStream().use {
            assertTrue(screen.compress(Bitmap.CompressFormat.PNG, 100, it))
        }
        screen.recycle()
    }

    @Test fun packagedWorkspaceShowsBothLanguagesAndKeepsDraftOnRotation() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val original = AppLanguage.selection(context)
        val directory = File(context.cacheDir, UUID.randomUUID().toString()).apply { mkdir() }
        try {
            for ((language,label) in listOf("zh" to "初始化仓库", "en" to "Initialize repository")) {
                val repo = File(directory,"$language/Atlas").apply { mkdirs() }
                File(repo,"welcome.kt").writeText("fun welcome() = \"Hello, Termove!\"\n")
                File(repo, "src").mkdir()
                File(repo, "src/Compass.kt").writeText("data class Compass(val heading: Double)\n")
                File(repo, "README.md").writeText("# Atlas\n")
                AppLanguage.select(context,language)
                ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                    scenario.onActivity { activity ->
                        activity.setContent {
                            Box(Modifier.safeDrawingPadding()) { activity.workspace?.let { GitWorkspace(it,repo.path) } }
                        }
                    }
                    awaitScript(scenario,"Array.from(document.querySelectorAll('button')).some(b => b.textContent === '$label' && (b.click(), true))")
                    awaitScript(scenario,"document.querySelector('.scm-composer')?.hidden === false && !!document.querySelector('.scm-row .scm-path')")
                    awaitScript(scenario, """
                        (() => {
                          const list = document.querySelector('.scm-sidebar')
                          const file = document.querySelector('.scm-path')
                          const rect = file.getBoundingClientRect()
                          return innerHeight > 100 && list.clientWidth === innerWidth &&
                            list.scrollWidth <= innerWidth && rect.width > 40 && rect.height >= 48 &&
                            file.contains(document.elementFromPoint(rect.x + 8, rect.y + 20)) &&
                            !document.querySelector('dialog,details,select')
                        })()
                    """.trimIndent())
                    awaitScript(scenario,"Array.from(document.querySelectorAll('button')).filter(b=>b.offsetWidth).every(b=>b.offsetHeight>=48)")
                    capture(scenario, context, "git-$language-list")
                    awaitScript(scenario,"(document.querySelector('.scm-split .scm-icon').click(),document.querySelectorAll('.scm-popup button').length===4)")
                    awaitScript(scenario,"(document.querySelector('.scm-popup button').click(),true)")
                    awaitScript(scenario,"(document.querySelector('.scm-path[aria-label=\"welcome.kt\"]').click(),true)")
                    awaitScript(scenario,"document.querySelector('.scm-added')?.dataset.after==='1' && (innerWidth>=560 ? document.querySelector('.scm-sidebar').offsetWidth>0 : !document.querySelector('.scm-sidebar').offsetWidth)")
                    capture(scenario, context, "git-$language-diff")
                    awaitScript(scenario,"(document.querySelector('.scm-detailbar button').click(),true)")
                    awaitScript(scenario,"!document.querySelector('.scm-detailbar')")
                    awaitScript(scenario,"(() => { const d=document.querySelector('textarea'); d.value='device draft'; d.dispatchEvent(new Event('input')); return true; })()")
                    scenario.onActivity { it.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE }
                    awaitScript(scenario,"innerWidth > innerHeight && document.querySelector('textarea')?.value === 'device draft'")
                    awaitScript(scenario,"document.querySelector('.scm-sidebar').scrollWidth <= innerWidth")
                    scenario.onActivity { it.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT }
                }
            }
        } finally {
            AppLanguage.select(context,original)
            directory.deleteRecursively()
        }
    }

    @Test fun repositoryWorkflowAndOfflineCredentialClear() = runBlocking {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val runtime = TermoveRuntime(context)
        runtime.prepare()
        val git = GitTransport(context, runtime)
        val dir = File(context.cacheDir, UUID.randomUUID().toString()).apply { mkdir() }
        suspend fun run(op: String, vararg fields: Pair<String,Any>): JSONObject {
            val input = JSONObject().put("op",op).put("cwd",dir.path)
            fields.forEach { (k,v) -> input.put(k,v) }
            return git.request(input)
        }
        suspend fun ok(op: String, vararg fields: Pair<String,Any>): JSONObject {
            val result = run(op,*fields)
            assertFalse(op + " " + result.optString("error"), result.has("error"))
            return result
        }
        try {
            assertFalse(ok("status").getJSONObject("data").has("root"))
            ok("init")
            val file = File(dir,"hello.txt").apply { writeText("First\n") }
            val paths = "paths" to JSONArray(listOf("hello.txt"))
            assertTrue(ok("diff",paths).getString("data").contains("+First"))
            ok("stage",paths); ok("unstage",paths); ok("stage",paths)
            ok("identity","name" to "Device","value" to "device@example.invalid")
            ok("commit","message" to "Initial")
            val info = runtime.command(runtime.executable("bash"), "-c", "exec git -C \"\$1\" update-server-info", "git-fixture", dir.path).start()
            assertEquals("publish repository indexes for the local HTTP fixture", 0, info.waitFor())
            val parent = File(context.cacheDir,UUID.randomUUID().toString()).apply { mkdir() }
            try {
                HttpRepository(File(dir,".git")).use { server ->
                    val clone = git.request(JSONObject().put("op","clone").put("cwd",parent.path)
                        .put("value",server.url).put("name","copy"))
                    assertFalse("clone: " + clone.optString("error"),clone.has("error"))
                    assertEquals("First\n", File(parent,"copy/hello.txt").readText())
                }
            } finally { parent.deleteRecursively() }
            ok("branch","name" to "topic")
            file.writeText("Second\n")
            assertEquals("confirm",run("discard",paths).optString("error"))
            assertEquals("Second\n",file.readText())
            ok("stash","message" to "temporary"); ok("pop","name" to "stash@{0}")
            ok("discard",paths,"confirmed" to true)
            assertEquals("First\n",file.readText())
            assertEquals("Initial",ok("history").getJSONArray("data").getString(5))
            val vault = DeviceSecrets(context,"git_credentials","termove.github")
            // Scope the test to a disposable origin. Never touch an existing account.
            val id = UUID.randomUUID().toString()
            val sample = UUID.randomUUID().toString()
            vault.save(id,sample)
            assertEquals(sample,vault.read(id))
            assertFalse(context.getSharedPreferences("git_credentials",Context.MODE_PRIVATE).getString(id,"")!!.contains(sample))
            vault.forget(id)
            assertNull(vault.read(id))
        } finally { dir.deleteRecursively() }
    }
}
