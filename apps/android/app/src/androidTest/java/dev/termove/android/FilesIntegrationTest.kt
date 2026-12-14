package dev.termove.android

import android.content.Context
import android.content.pm.ActivityInfo
import android.graphics.Bitmap
import android.os.SystemClock
import android.util.Base64
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.ui.Modifier
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.platform.app.InstrumentationRegistry
import dev.termove.android.terminal.TermoveRuntime
import dev.termove.android.ui.FilesTransport
import dev.termove.android.ui.FilesWorkspace
import kotlinx.coroutines.runBlocking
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
}
