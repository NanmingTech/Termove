package dev.termove.android

import android.content.Context
import android.content.pm.ActivityInfo
import android.graphics.Bitmap
import android.os.SystemClock
import android.util.Base64
import android.view.View
import android.view.ViewGroup
import android.view.accessibility.AccessibilityNodeInfo
import android.webkit.WebView
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.ui.Modifier
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.platform.app.InstrumentationRegistry
import dev.termove.android.remote.RelayClient
import dev.termove.android.remote.RelayTask
import dev.termove.android.terminal.TerminalWorkspace
import dev.termove.android.terminal.TermoveRuntime
import dev.termove.android.ui.FilesTransport
import dev.termove.android.ui.FilesWorkspace
import kotlinx.coroutines.runBlocking
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.io.File
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class FilesIntegrationTest {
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
            webView(activity.window.decorView)?.evaluateJavascript(
                """
                [innerWidth, innerHeight, ...['html', 'body', 'main', '.xfb', '.xfb-body',
                 '.xfb-sidebar', '.xfb-detail'].map(s => {
                  const e = document.querySelector(s)
                  if (!e) return s
                  const r = e.getBoundingClientRect()
                  return [s, r.x, r.y, r.width, r.height, e.scrollWidth, getComputedStyle(e).display]
                })]
                """.trimIndent()
            ) { result -> layout = result; latch.countDown() }
        }
        latch.await(2, TimeUnit.SECONDS)
        fail("FilesWorkspace did not reach expected UI state: $script\n$layout")
    }

    private fun capture(scenario: ActivityScenario<MainActivity>, context: Context, name: String) {
        if (InstrumentationRegistry.getArguments().getString("filesScreenshots") != "true") return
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
        SystemClock.sleep(1200)
        val screen = instrumentation.uiAutomation.takeScreenshot()
        File(context.cacheDir, "$name.png").outputStream().use {
            assertTrue(screen.compress(Bitmap.CompressFormat.PNG, 100, it))
        }
        screen.recycle()
    }

    @Test
    fun packagedFilesWorkspaceSupportsBothLanguagesConflictAndRotationDraft() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val original = AppLanguage.selection(context)
        val directory = File(context.cacheDir, "files-ui-" + UUID.randomUUID().toString()).apply { mkdirs() }
        try {
            for ((language, editLabel, saveLabel, conflictCopyLabel) in listOf(
                listOf("zh", "编辑", "保存", "另存恢复副本"),
                listOf("en", "Edit", "Save", "Save recovery copy"),
            )) {
                val root = File(directory, "$language/project").apply { mkdirs() }
                val readme = File(root, "README.md").apply {
                    writeText("# Termove Cross-Device Files\n\nPreview and edit safely.\n")
                }
                File(root, "src").apply { mkdirs() }
                File(root, "src/App.kt").writeText("fun main() = println(\"Termove\")\n")

                AppLanguage.select(context, language)
                ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                    scenario.onActivity { activity ->
                        activity.setContent {
                            Box(Modifier.safeDrawingPadding()) {
                                activity.workspace?.let { FilesWorkspace(it, root.path) }
                            }
                        }
                    }

                    awaitScript(
                        scenario,
                        "Array.from(document.querySelectorAll('.xfb-entry-name')).some(n => n.textContent === 'README.md')"
                    )
                    awaitScript(
                        scenario,
                        """
                        (() => {
                          const sidebar = document.querySelector('.xfb-sidebar')
                          const row = document.querySelector('.xfb-row')
                          const rect = row.getBoundingClientRect()
                          return innerHeight > 100 && sidebar.clientWidth > 180 &&
                            sidebar.scrollWidth <= sidebar.clientWidth + 1 &&
                            rect.height >= 48 &&
                            Array.from(document.querySelectorAll('button')).filter(b => b.offsetWidth > 0).every(b => b.offsetHeight >= 48)
                        })()
                        """.trimIndent()
                    )
                    capture(scenario, context, "files-$language-list")

                    // Open README.md preview
                    awaitScript(
                        scenario,
                        "(Array.from(document.querySelectorAll('button.xfb-entry')).find(b => b.getAttribute('aria-label') === 'README.md').click(), true)"
                    )
                    awaitScript(scenario, "!!document.querySelector('.xfb-md')")
                    capture(scenario, context, "files-$language-preview")

                    // Enter edit mode, write draft, rotate screen and verify draft survives
                    awaitScript(
                        scenario,
                        "(Array.from(document.querySelectorAll('.xfb-detailbar button')).find(b => b.textContent.trim() === '$editLabel').click(), true)"
                    )
                    awaitScript(scenario, "!!document.querySelector('textarea.xfb-editor')")
                    awaitScript(
                        scenario,
                        """
                        (() => {
                          const ta = document.querySelector('textarea.xfb-editor')
                          ta.value = '# Draft Survives Rotation'
                          ta.dispatchEvent(new Event('input', { bubbles: true }))
                          return true
                        })()
                        """.trimIndent()
                    )
                    scenario.onActivity { it.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE }
                    awaitScript(
                        scenario,
                        "innerWidth > innerHeight && document.querySelector('textarea.xfb-editor')?.value === '# Draft Survives Rotation'"
                    )
                    scenario.onActivity { it.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT }
                    awaitScript(
                        scenario,
                        "document.querySelector('textarea.xfb-editor')?.value === '# Draft Survives Rotation'"
                    )

                    // Concurrent external modification triggers 3-way conflict banner without overwriting host file
                    readme.writeText("# External Agent Update\n")
                    awaitScript(
                        scenario,
                        "(Array.from(document.querySelectorAll('.xfb-detailbar button')).find(b => b.textContent.trim() === '$saveLabel').click(), true)"
                    )
                    awaitScript(
                        scenario,
                        "Array.from(document.querySelectorAll('.xfb-banner.is-error button')).some(b => b.textContent.includes('$conflictCopyLabel'))"
                    )
                    assertEquals("# External Agent Update\n", readme.readText())
                    capture(scenario, context, "files-$language-conflict")
                }
            }
        } finally {
            AppLanguage.select(context, original)
            directory.deleteRecursively()
        }
    }

    @Test
    fun nativeFilesEngineProtectsDuplicatesAndCleansCancelledPartFiles() = runBlocking {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val runtime = TermoveRuntime(context).apply { prepare() }
        val transport = FilesTransport(context, runtime)
        val folder = File(context.cacheDir, "files-engine-" + UUID.randomUUID().toString()).apply { mkdirs() }
        try {
            File(folder, "screen.png").writeText("original-image")

            val dupRes = transport.request(
                JSONObject()
                    .put("op", "upload_begin")
                    .put("dir", folder.path)
                    .put("name", "screen.png")
                    .put("confirmed", true)
            )
            assertFalse(dupRes.has("error"))
            val dupData = dupRes.getJSONObject("data")
            assertTrue(dupData.getBoolean("exists"))
            assertEquals("screen (1).png", dupData.getString("suggestedName"))
            assertEquals("original-image", File(folder, "screen.png").readText())

            val beginCancel = transport.request(
                JSONObject()
                    .put("op", "upload_begin")
                    .put("dir", folder.path)
                    .put("name", "fresh.bin")
                    .put("data64", Base64.encodeToString("part1".toByteArray(), Base64.NO_WRAP))
                    .put("confirmed", true)
            )
            val uploadId = beginCancel.getJSONObject("data").getString("uploadId")
            val cancelRes = transport.request(
                JSONObject()
                    .put("op", "upload_cancel")
                    .put("dir", folder.path)
                    .put("uploadId", uploadId)
                    .put("confirmed", true)
            )
            assertTrue(cancelRes.getJSONObject("data").getBoolean("cancelled"))
            assertTrue(folder.listFiles().orEmpty().none { it.name.endsWith(".part") })
        } finally {
            folder.deleteRecursively()
        }
    }

    @Test
    fun relayFilesDraftAndParentFolderSurviveRotationAcrossExpandedLayoutAndSaveBothEdits() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = ApplicationProvider.getApplicationContext<Context>()
        val originalLanguage = AppLanguage.selection(context)
        val hostRoot = File(context.cacheDir, "relay-draft-" + UUID.randomUUID().toString()).apply { mkdirs() }
        val atlasDir = File(hostRoot, "Atlas").apply { mkdirs() }
        val nestedDir = File(atlasDir, "nested").apply { mkdirs() }
        val notesFile = File(atlasDir, "notes.txt").apply { writeText("HelloQA") }
        File(nestedDir, "inside.txt").writeText("nested-marker\n")

        fun nodes(): List<AccessibilityNodeInfo> {
            fun visit(node: AccessibilityNodeInfo?): List<AccessibilityNodeInfo> =
                if (node == null) emptyList()
                else listOf(node) + (0 until node.childCount).flatMap { visit(node.getChild(it)) }
            return visit(instrumentation.uiAutomation.rootInActiveWindow)
        }

        fun clickNode(label: String) {
            val deadline = SystemClock.elapsedRealtime() + 25_000
            while (SystemClock.elapsedRealtime() < deadline) {
                val current = nodes()
                var node =
                    current.firstOrNull { it.contentDescription?.toString() == label }
                        ?: current.firstOrNull { it.text?.toString() == label }
                while (node != null) {
                    if (node.isClickable && node.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                        instrumentation.waitForIdleSync()
                        return
                    }
                    node = node.parent
                }
                SystemClock.sleep(100)
            }
            fail("Missing clickable UI element: $label")
        }

        try {
            AppLanguage.select(context, "zh")
            val runtime = TermoveRuntime(context).apply { prepare() }
            val localEngine = FilesTransport(context, runtime)
            val sessionId = "11111111-2222-3333-4444-555555555555"
            val credential = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee." + "a".repeat(64)
            val relayHttp =
                OkHttpClient.Builder()
                    .addInterceptor { chain ->
                        val req = chain.request()
                        val bodyBuffer = Buffer()
                        req.body?.writeTo(bodyBuffer)
                        val reqJson = JSONObject(bodyBuffer.readUtf8().ifBlank { "{}" })
                        if (reqJson.optString("op") == "list" && reqJson.optString("path").isBlank()) {
                            reqJson.put("path", nestedDir.path)
                        }
                        val respJson = runBlocking { localEngine.request(reqJson) }
                        Response.Builder()
                            .request(req)
                            .protocol(Protocol.HTTP_1_1)
                            .code(200)
                            .message("OK")
                            .body(respJson.toString().toResponseBody("application/json".toMediaType()))
                            .build()
                    }
                    .build()
            val relayClient = RelayClient("https://127.0.0.1:19443", credential, relayHttp)

            ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                var ws: TerminalWorkspace? = null
                val wsDeadline = SystemClock.elapsedRealtime() + 30_000
                while (ws == null && SystemClock.elapsedRealtime() < wsDeadline) {
                    scenario.onActivity { ws = it.workspace }
                    if (ws == null) SystemClock.sleep(100)
                }
                val activeWs = checkNotNull(ws) { "Workspace did not initialize" }
                scenario.onActivity { it.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT }
                instrumentation.waitForIdleSync()

                // Navigate through the real TermoveScreen -> RemoteConnectionsPage -> PersonalRelayPanel -> FilesWorkspace
                clickNode("打开导航抽屉")
                clickNode("远程连接")
                val scrollDeadline = SystemClock.elapsedRealtime() + 25_000
                while (SystemClock.elapsedRealtime() < scrollDeadline) {
                    scrollDownTo("连接个人中继设备", ::nodes)
                    if (
                        nodes().any {
                            it.isVisibleToUser &&
                                (it.text?.toString() == "连接个人中继设备" ||
                                    it.contentDescription?.toString() == "连接个人中继设备")
                        }
                    ) {
                        break
                    }
                    SystemClock.sleep(100)
                }
                clickNode("连接个人中继设备")

                scenario.onActivity {
                    activeWs.relay.address = relayClient.origin
                    activeWs.relay.client = relayClient
                    val task = RelayTask(sessionId, "Takeover", true, "")
                    activeWs.relay.tasks = listOf(task)
                    activeWs.relay.selected = task
                }
                clickNode("文件")

                // Starts in session's live cwd (Atlas/nested), then moves up to parent (Atlas)
                awaitScript(
                    scenario,
                    "Array.from(document.querySelectorAll('.xfb-entry-name')).some(n => n.textContent === 'inside.txt')"
                )
                awaitScript(
                    scenario,
                    "(document.querySelector('button[aria-label=\"返回上级目录\"]').click(), true)"
                )
                awaitScript(
                    scenario,
                    "Array.from(document.querySelectorAll('.xfb-entry-name')).some(n => n.textContent === 'notes.txt')"
                )

                // Open notes.txt, enter edit mode, type first draft without saving
                awaitScript(
                    scenario,
                    "(Array.from(document.querySelectorAll('button.xfb-entry')).find(b => b.getAttribute('aria-label') === 'notes.txt').click(), true)"
                )
                awaitScript(
                    scenario,
                    "(Array.from(document.querySelectorAll('.xfb-detailbar button')).find(b => b.textContent.trim() === '编辑').click(), true)"
                )
                awaitScript(scenario, "!!document.querySelector('textarea.xfb-editor')")
                awaitScript(
                    scenario,
                    """
                    (() => {
                      const ta = document.querySelector('textarea.xfb-editor')
                      ta.value = 'HelloQAROTATE1501'
                      ta.dispatchEvent(new Event('input', { bubbles: true }))
                      return true
                    })()
                    """.trimIndent()
                )
                assertEquals("HelloQA", notesFile.readText())

                // Rotate to landscape (crosses 840dp expanded drawer threshold on phone display) and back to portrait
                scenario.onActivity { it.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE }
                awaitScript(
                    scenario,
                    "innerWidth > innerHeight && document.querySelector('.xfb-cwd')?.title?.endsWith('Atlas') && document.querySelector('textarea.xfb-editor')?.value === 'HelloQAROTATE1501'"
                )
                assertEquals("HelloQA", notesFile.readText())

                scenario.onActivity { it.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT }
                awaitScript(
                    scenario,
                    "document.querySelector('.xfb-cwd')?.title?.endsWith('Atlas') && document.querySelector('textarea.xfb-editor')?.value === 'HelloQAROTATE1501'"
                )

                // Also survive full Activity recreation without losing remote directory or unsaved draft
                scenario.recreate()
                awaitScript(
                    scenario,
                    "document.querySelector('.xfb-cwd')?.title?.endsWith('Atlas') && document.querySelector('textarea.xfb-editor')?.value === 'HelloQAROTATE1501'"
                )
                assertEquals("HelloQA", notesFile.readText())

                // Continue editing second input and save with relay write confirmation
                awaitScript(
                    scenario,
                    """
                    (() => {
                      const ta = document.querySelector('textarea.xfb-editor')
                      ta.value = ta.value + '-CONTINUE'
                      ta.dispatchEvent(new Event('input', { bubbles: true }))
                      return true
                    })()
                    """.trimIndent()
                )
                assertEquals("HelloQA", notesFile.readText())
                awaitScript(
                    scenario,
                    "(Array.from(document.querySelectorAll('.xfb-detailbar button')).find(b => b.textContent.trim() === '保存').click(), true)"
                )
                awaitScript(
                    scenario,
                    "(Array.from(document.querySelectorAll('.xfb-sheet button')).find(b => b.textContent.trim() === '确认执行').click(), true)"
                )
                awaitScript(
                    scenario,
                    "document.querySelector('.xfb-code')?.textContent?.includes('HelloQAROTATE1501-CONTINUE') === true"
                )
                assertEquals("HelloQAROTATE1501-CONTINUE", notesFile.readText())

                scenario.onActivity {
                    activeWs.relay.close()
                    it.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                }
            }
        } finally {
            AppLanguage.select(context, originalLanguage)
            hostRoot.deleteRecursively()
        }
    }

    @Test
    fun missingRemoteFilePreservesDraftForRetrySaveAsAndExplicitDiscard() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val originalLanguage = AppLanguage.selection(context)
        val root = File(context.cacheDir, "files-missing-draft-" + UUID.randomUUID().toString()).apply { mkdirs() }
        val notesFile = File(root, "notes.txt")
        val savedDraftText = "Preserved draft across notfound"
        val draftJson =
            JSONObject()
                .put("dir", root.path)
                .put("showHidden", false)
                .put("path", notesFile.path)
                .put("text", savedDraftText)
                .put("expectedSha256", "")
                .toString()
        val stateKey = "local||true|${root.path}"

        try {
            AppLanguage.select(context, "zh")
            ActivityScenario.launch(MainActivity::class.java).use { scenario ->
                var ws: TerminalWorkspace? = null
                val wsDeadline = SystemClock.elapsedRealtime() + 30_000
                while (ws == null && SystemClock.elapsedRealtime() < wsDeadline) {
                    scenario.onActivity { ws = it.workspace }
                    if (ws == null) SystemClock.sleep(100)
                }
                val activeWs = checkNotNull(ws) { "Workspace did not initialize" }
                activeWs.fileDrafts[stateKey] = draftJson

                scenario.onActivity { activity ->
                    activity.setContent {
                        androidx.compose.runtime.key(1) {
                            Box(Modifier.safeDrawingPadding()) {
                                FilesWorkspace(activeWs, root.path)
                            }
                        }
                    }
                }

                // 1. notes.txt does not exist yet: initial read gets notfound, draft must remain in WebView & workspace.
                awaitScript(
                    scenario,
                    "document.querySelector('textarea.xfb-editor')?.value === '$savedDraftText' && document.body.textContent.includes('远端原文件当前不存在')"
                )
                assertTrue("Expected workspace.fileDrafts to preserve draft on notfound", activeWs.fileDrafts[stateKey]?.contains(savedDraftText) == true)

                // 2. Restore original file and tap Refresh: recovers host file without losing draft, Save clears draft.
                notesFile.writeText("restored original\n")
                awaitScript(
                    scenario,
                    "(document.querySelector('button[aria-label=\"刷新\"]').click(), true)"
                )
                awaitScript(
                    scenario,
                    "document.querySelector('textarea.xfb-editor')?.value === '$savedDraftText' && !document.body.textContent.includes('远端原文件当前不存在')"
                )
                awaitScript(
                    scenario,
                    "(Array.from(document.querySelectorAll('.xfb-detailbar button')).find(b => b.textContent.trim() === '保存').click(), true)"
                )
                awaitScript(
                    scenario,
                    "document.querySelector('.xfb-code')?.textContent?.includes('$savedDraftText') === true"
                )
                assertEquals(savedDraftText, notesFile.readText())
                assertNull("Draft should be cleared after successful save", activeWs.fileDrafts[stateKey])

                // 3. When missing again, Save as saves under a new file name and clears draft.
                notesFile.delete()
                val secondDraft = "Saved via save-as"
                activeWs.fileDrafts[stateKey] =
                    JSONObject()
                        .put("dir", root.path)
                        .put("showHidden", false)
                        .put("path", notesFile.path)
                        .put("text", secondDraft)
                        .put("expectedSha256", "")
                        .toString()
                scenario.onActivity { activity ->
                    activity.setContent {
                        androidx.compose.runtime.key(2) {
                            Box(Modifier.safeDrawingPadding()) {
                                FilesWorkspace(activeWs, root.path)
                            }
                        }
                    }
                }
                awaitScript(
                    scenario,
                    "document.querySelector('textarea.xfb-editor')?.value === '$secondDraft' && document.body.textContent.includes('远端原文件当前不存在')"
                )
                awaitScript(
                    scenario,
                    "(Array.from(document.querySelectorAll('.xfb-banner button')).find(b => b.textContent.trim() === '另存为…').click(), true)"
                )
                awaitScript(
                    scenario,
                    """
                    (() => {
                      const input = document.querySelector('.xfb-sheet input')
                      if (!input) return false
                      input.value = 'notes-rescued.txt'
                      input.dispatchEvent(new Event('input', { bubbles: true }))
                      const ok = Array.from(document.querySelectorAll('.xfb-sheet button')).find(b => b.textContent.trim() === '另存为')
                      if (!ok) return false
                      ok.click()
                      return true
                    })()
                    """.trimIndent()
                )
                awaitScript(
                    scenario,
                    "document.querySelector('.xfb-code')?.textContent?.includes('$secondDraft') === true"
                )
                assertEquals(secondDraft, File(root, "notes-rescued.txt").readText())
                assertNull("Draft should be cleared after Save as succeeds", activeWs.fileDrafts[stateKey])

                // 4. Explicit Discard confirmation clears draft; before confirmation draft remains.
                val thirdDraft = "Discard after confirm"
                activeWs.fileDrafts[stateKey] =
                    JSONObject()
                        .put("dir", root.path)
                        .put("showHidden", false)
                        .put("path", notesFile.path)
                        .put("text", thirdDraft)
                        .put("expectedSha256", "")
                        .toString()
                scenario.onActivity { activity ->
                    activity.setContent {
                        androidx.compose.runtime.key(3) {
                            Box(Modifier.safeDrawingPadding()) {
                                FilesWorkspace(activeWs, root.path)
                            }
                        }
                    }
                }
                awaitScript(
                    scenario,
                    "document.querySelector('textarea.xfb-editor')?.value === '$thirdDraft' && document.body.textContent.includes('远端原文件当前不存在')"
                )
                awaitScript(
                    scenario,
                    "(Array.from(document.querySelectorAll('.xfb-banner button')).find(b => b.textContent.trim() === '放弃草稿').click(), true)"
                )
                awaitScript(
                    scenario,
                    "(Array.from(document.querySelectorAll('.xfb-sheet button')).find(b => b.textContent.trim() === '放弃草稿').click(), true)"
                )
                awaitScript(
                    scenario,
                    "!document.querySelector('textarea.xfb-editor')"
                )
                assertNull("Draft should be cleared after explicit discard confirmation", activeWs.fileDrafts[stateKey])
            }
        } finally {
            AppLanguage.select(context, originalLanguage)
            root.deleteRecursively()
        }
    }
}
