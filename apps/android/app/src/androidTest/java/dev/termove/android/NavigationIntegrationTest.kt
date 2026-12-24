package dev.termove.android

import android.os.Bundle
import android.net.Uri
import android.os.SystemClock
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.InputDevice
import android.view.accessibility.AccessibilityNodeInfo
import androidx.compose.runtime.MutableState
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import dev.termove.android.terminal.TerminalWorkspace
import dev.termove.android.files.GrantedFolder
import dev.termove.android.files.FileAccess
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.concurrent.atomic.AtomicReference

/** Offline navigation tests. No login, model request, shared storage access or settings mutation. */
@RunWith(AndroidJUnit4::class)
class NavigationIntegrationTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private fun <T> main(block: () -> T): T {
        val result = AtomicReference<T>()
        instrumentation.runOnMainSync { result.set(block()) }
        return result.get()
    }
    private fun await(message: String, check: () -> Boolean) {
        val deadline = SystemClock.uptimeMillis() + 15_000
        while (SystemClock.uptimeMillis() < deadline) {
            if (check()) return
            SystemClock.sleep(100)
        }
        fail(message + "; UI=" + nodes().mapNotNull { it.text?.toString() ?: it.contentDescription?.toString() }.take(65))
    }
    private fun nodes(): List<AccessibilityNodeInfo> {
        fun visit(node: AccessibilityNodeInfo?): List<AccessibilityNodeInfo> =
            if (node == null) emptyList() else listOf(node) + (0 until node.childCount).flatMap { visit(node.getChild(it)) }
        return visit(instrumentation.uiAutomation.rootInActiveWindow)
    }
    private fun visible(label: String) = nodes().any { it.text?.toString() == label || it.contentDescription?.toString() == label }
    private fun click(label: String) {
        await("Cannot click $label") {
            var target = nodes().firstOrNull { it.text?.toString() == label || it.contentDescription?.toString() == label }
            var clicked = false
            while (target != null && !clicked) {
                if (target.isClickable && target.isEnabled) clicked = target.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                target = target.parent
            }
            clicked
        }
        settleUi()
    }
    private fun workspace(scenario: ActivityScenario<MainActivity>): TerminalWorkspace {
        var value: TerminalWorkspace? = null
        await("Workspace not connected") { scenario.onActivity { value = it.workspace }; value != null }
        return value!!
    }
    private fun openDrawer() { click("打开导航抽屉"); await("Drawer not open") { visible("会话") } }
    private fun swipe(fromX: Float, toX: Float, fromY: Float = 0.4f, toY: Float = fromY) {
        val display = instrumentation.targetContext.resources.displayMetrics
        val start = SystemClock.uptimeMillis()
        val steps = 12
        val stepMs = 10L
        var lastEventTime = start
        fun touch(action: Int, fraction: Float, eventTime: Long, sync: Boolean) {
            val x = display.widthPixels * (fromX + (toX - fromX) * fraction)
            val y = display.heightPixels * (fromY + (toY - fromY) * fraction)
            // The short obtain() overload reports TOOL_TYPE_UNKNOWN even for a touchscreen.
            val finger = MotionEvent.PointerProperties().apply { id = 0; toolType = MotionEvent.TOOL_TYPE_FINGER }
            val point = MotionEvent.PointerCoords().apply { this.x = x; this.y = y; pressure = 1f; size = 1f }
            val event = MotionEvent.obtain(start, eventTime, action, 1, arrayOf(finger),
                arrayOf(point), 0, 0, 1f, 1f, 0, 0, InputDevice.SOURCE_TOUCHSCREEN, 0)
            try { assertTrue(instrumentation.uiAutomation.injectInputEvent(event, sync)) } finally { event.recycle() }
        }
        // Inject down/move asynchronously with bounded gesture timestamps so emulator load
        // does not stretch a swipe or short drag past the system long-press timeout.
        touch(MotionEvent.ACTION_DOWN, 0f, start, sync = false)
        for (step in 1..steps) {
            val targetTime = start + step * stepMs
            val remaining = targetTime - SystemClock.uptimeMillis()
            if (remaining > 0) SystemClock.sleep(remaining)
            val eventTime = maxOf(lastEventTime, minOf(SystemClock.uptimeMillis(), targetTime))
            lastEventTime = eventTime
            touch(MotionEvent.ACTION_MOVE, step / steps.toFloat(), eventTime, sync = false)
        }
        val targetUpTime = start + (steps + 1) * stepMs
        val remaining = targetUpTime - SystemClock.uptimeMillis()
        if (remaining > 0) SystemClock.sleep(remaining)
        val upTime = maxOf(lastEventTime, minOf(SystemClock.uptimeMillis(), targetUpTime))
        touch(MotionEvent.ACTION_UP, 1f, upTime, sync = true)
        settleUi()
    }
    private fun settleUi() {
        instrumentation.waitForIdleSync()
        // Accessibility nodes can precede Compose's applied BackHandler and callbacks.
        instrumentation.uiAutomation.waitForIdle(300, 5_000)
    }
    private fun closeDrawer(scenario: ActivityScenario<MainActivity>) {
        // Back first dismisses an IME left open by a previous ActivityScenario.
        // Assert drawer navigation only after that separate window has closed.
        scenario.onActivity { activity ->
            activity.getSystemService(android.view.inputmethod.InputMethodManager::class.java)
                .hideSoftInputFromWindow(activity.window.decorView.windowToken, 0)
        }
        await("Keyboard did not hide before testing drawer Back") {
            var hidden = false
            scenario.onActivity { activity ->
                hidden = androidx.core.view.ViewCompat.getRootWindowInsets(activity.window.decorView)
                    ?.isVisible(androidx.core.view.WindowInsetsCompat.Type.ime()) != true
            }
            hidden
        }
        settleUi()
        instrumentation.sendKeyDownUpSync(KeyEvent.KEYCODE_BACK)
        await("Drawer did not close") { !visible("会话") }
    }

    @Test fun locationsSeparateSourceSelectionFromBrowsingAndPermissionIsExplicit() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            val workspace = workspace(scenario)
            main { workspace.files.showLocations() }
            click("打开手机本机文件")
            await("Locations missing") { visible("手机存储") && visible("Termove 文件") && visible("其他来源") }
            assertFalse(visible("在当前文件夹打开终端"))
            click("Termove 文件")
            await("Local directory missing") { visible("在当前文件夹打开终端") }
            assertFalse(visible("其他来源"))
            assertFalse(visible("选择文件"))
            click("位置")
            click("文件选项"); click("手机存储授权")
            await("Permission explanation missing") { visible("直接访问手机存储") }
            click("暂不授权")
            await("Permission dialog not dismissed") { !visible("前往系统设置") }
            assertTrue(main { workspace.files.showingLocations })
        }
    }

    @Test fun folderCardAndCurrentFolderOpenNewShellsHereWithoutInterruptingOriginal() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            val workspace = workspace(scenario)
            val original = main { workspace.selected!! }
            val initial = main { workspace.sessions.toList() }
            val root = File(workspace.runtime.home, "open-here-${System.nanoTime()}").apply { mkdir() }
            val folder = File(root, "中文 ' folder").apply { mkdir() }
            File(folder, "existing.txt").writeText("already here")
            try {
                await("Original shell not ready") { main { original.promptReady } }
                val cwd = main { original.cwd }
                main { original.terminal.write("read -r keep_original_running\r") }
                await("Original read did not start") { main { !original.promptReady } }
                click("打开手机本机文件")
                main { workspace.files.clearNotice(); workspace.files.openLocal(root) }
                await("Folder list missing") { main { !workspace.files.loading && workspace.files.entries.any { it.name == folder.name } } }
                click("文件夹 ${folder.name} 的操作"); click("在所选文件夹打开终端")
                await("New shell did not start in selected child") {
                    main { workspace.selected !== original && workspace.selected?.promptReady == true && workspace.selected?.cwd == folder.canonicalPath }
                }
                val first = main { workspace.selected!! }
                assertEquals(initial.size + 1, main { workspace.sessions.size })
                assertFalse(main { original.promptReady })
                assertEquals(cwd, main { original.cwd })
                assertTrue(main { original.running })
                instrumentation.waitForIdleSync()
                instrumentation.sendStringSync("pwd > cwd.txt; ls > listing.txt; printf 'created here' > created.txt")
                instrumentation.sendKeyDownUpSync(KeyEvent.KEYCODE_ENTER)
                await("Command did not write in selected directory") { File(folder, "created.txt").exists() && main { first.promptReady } }
                assertEquals(folder.canonicalPath, File(folder, "cwd.txt").readText().trim())
                assertTrue(File(folder, "listing.txt").readText().contains("existing.txt"))
                assertEquals("created here", File(folder, "created.txt").readText())
                assertFalse(File(root, "created.txt").exists())
                click("打开手机本机文件")
                await("Browser moved while opening child shell") { main { workspace.files.current?.file == root.canonicalFile } }
                click(folder.name)
                await("Cannot enter folder") { main { !workspace.files.loading && workspace.files.current?.file == folder.canonicalFile } }
                click("在当前文件夹打开终端")
                await("Current-folder action reused existing shell") {
                    main { workspace.selected !== first && workspace.selected !== original && workspace.selected?.promptReady == true }
                }
                assertEquals(folder.canonicalPath, main { workspace.selected?.cwd })
                assertEquals(initial.size + 2, main { workspace.sessions.size })
                assertFalse(main { original.promptReady })
            } finally {
                main {
                    original.terminal.write("\u0003")
                    workspace.sessions.toList().filter { it !in initial }.forEach(workspace::close)
                    workspace.select(original); workspace.files.openLocal(workspace.runtime.home)
                }
                root.deleteRecursively()
            }
        }
    }

    @Test fun missingFolderAndSessionLimitDoNotCreateOrSwitchShell() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            val workspace = workspace(scenario)
            val initial = main { workspace.sessions.toList() }
            val original = main { workspace.selected!! }
            val root = File(workspace.runtime.home, "limit-here-${System.nanoTime()}").apply { mkdir() }
            val folder = File(root, "remove-me").apply { mkdir() }
            try {
                click("打开手机本机文件")
                main { workspace.files.clearNotice(); workspace.files.openLocal(root) }
                await("Folder not listed") { main { !workspace.files.loading && workspace.files.entries.any { it.name == folder.name } } }
                folder.delete()
                click("文件夹 ${folder.name} 的操作"); click("在所选文件夹打开终端")
                await("Missing directory not reported") { main { workspace.files.notice?.contains("目录不存在") == true } }
                assertEquals(initial.size, main { workspace.sessions.size })
                assertSame(original, main { workspace.selected })
                await("Folder action dialog did not close") { visible("文件选项") }
                folder.mkdir()
                main { while (workspace.sessions.size < 8) workspace.create(); workspace.select(original); workspace.files.clearNotice() }
                click("文件夹 ${folder.name} 的操作"); click("在所选文件夹打开终端")
                await("Session limit not reported") { main { workspace.files.notice?.contains("8 个终端") == true } }
                assertEquals(8, main { workspace.sessions.size })
                assertSame(original, main { workspace.selected })
                assertTrue(main { runCatching { workspace.create(folder) }.isFailure })
            } finally {
                main {
                    workspace.sessions.toList().filter { it !in initial }.forEach(workspace::close)
                    workspace.select(original); workspace.files.clearNotice(); workspace.files.openLocal(workspace.runtime.home)
                }
                root.deleteRecursively()
            }
        }
    }

    @Test fun sharedFolderRequiresExplicitCopyAndOpensOnlyTheImportedDirectory() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            val workspace = workspace(scenario)
            val initial = main { workspace.sessions.toList() }
            val original = main { workspace.selected!! }
            val uri = Uri.parse("content://dev.termove.mobile.test.files/tree/root")
            var imported: File? = null
            try {
                click("打开手机本机文件")
                main { workspace.files.clearNotice(); workspace.files.openGrant(GrantedFolder(uri, "项目 中文", false)) }
                await("Shared children not listed") { main { !workspace.files.loading && workspace.files.entries.any { it.directory } } }
                click("文件夹 子 目录 的操作"); click("复制所选文件夹")
                await("Copy confirmation missing") { visible("复制到 Termove？") }
                click("取消")
                await("Copy confirmation did not close") { !visible("复制到 Termove？") }
                assertFalse(main { workspace.files.importBusy })
                assertNull(main { workspace.files.imported })
                assertEquals(initial.size, main { workspace.sessions.size })
                click("复制到 Termove…"); click("复制并打开")
                await("Import did not finish") { main { !workspace.files.importBusy && workspace.files.imported != null } }
                imported = main { workspace.files.imported!!.file }
                await("Copy not entered") { main { !workspace.files.loading && workspace.files.current?.local == true && workspace.files.current?.file?.canonicalFile == imported?.canonicalFile } }
                await("Imported copy UI not rendered") { visible("Termove 文件 · 副本") && !visible("复制到 Termove…") }
                click("在当前文件夹打开终端")
                await("Imported shell not ready") { main { workspace.selected !== original && workspace.selected?.promptReady == true } }
                assertEquals(imported!!.canonicalPath, main { workspace.selected?.cwd })
                assertEquals("你好，shared file\n", File(imported, "note '你好.txt").readText())
                val source = FileAccess(instrumentation.targetContext)
                assertEquals("你好，shared file\n", source.preview(source.document(android.provider.DocumentsContract.buildDocumentUriUsingTree(uri, "note"))).text)
            } finally {
                main {
                    workspace.sessions.toList().filter { it !in initial }.forEach(workspace::close)
                    workspace.select(original); workspace.files.clearNotice(); workspace.files.openLocal(workspace.runtime.home)
                }
                imported?.parentFile?.deleteRecursively()
            }
        }
    }

    @Test fun terminalSwipeOpensDrawerAwayFromEdgeAndPreservesSession() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            val workspace = workspace(scenario)
            val previous = main { workspace.selected }
            val session = main { workspace.create() }
            try {
                await("Shell not ready") { main { session.promptReady } && visible("打开导航抽屉") }
                settleUi()
                swipe(0.25f, 0.48f, 0.25f, 0.60f)
                assertFalse("Vertical scroll opened drawer", visible("会话"))
                swipe(0.42f, 0.47f)
                assertFalse("Short drag opened drawer", visible("会话"))
                swipe(0.42f, 0.85f, 0.38f, 0.41f)
                await("Swipe in terminal did not open drawer") { visible("会话") }
                swipe(0.68f, 0.05f)
                await("Swipe left did not close drawer") { !visible("会话") }
                swipe(0.12f, 0.64f)
                await("Swipe from left did not open drawer") { visible("会话") }
                closeDrawer(scenario)
                assertSame(session, main { workspace.selected })
            } finally {
                main { workspace.close(session); previous?.let(workspace::select) }
            }
        }
    }

    @Test fun aboutGroupsPrivacyVersionAndLicensesUnderSettings() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            workspace(scenario)
            openDrawer()
            click("设置与运行环境")
            await("Settings missing") { visible("账号") }
            scrollDownTo("关于", ::nodes)
            assertFalse(visible("隐私政策") || visible("使用统计") || visible("查看许可证"))
            click("关于")
            await("Missing plain app version") { visible("Termove ${BuildConfig.VERSION_NAME}") }
            assertTrue(visible("南溟科技 · Nanming Tech"))
            assertFalse(nodes().any { it.text?.contains("国际版") == true || it.text?.contains("国内版") == true })
            assertTrue(visible("使用统计") && visible("隐私政策"))
            scrollDownTo("查看许可证", ::nodes)
            click("查看许可证")
            await("Licenses missing") { visible("开源许可") && !visible("查看许可证") }
            click("返回上一级")
            await("Did not return to About") { visible("查看许可证") && visible("关于") }
            instrumentation.sendKeyDownUpSync(KeyEvent.KEYCODE_BACK)
            await("Did not return to Settings") { visible("设置与运行环境") && visible("关于") }
            click("完成")
        }
    }

    @Test fun fileFirstNavigationPreservesShellsAndCloseConfirmation() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            val workspace = workspace(scenario)
            val previous = main { workspace.selected }
            val session = main { workspace.create() }
            val fixture = File(workspace.runtime.home, "导航 空格-${System.nanoTime()}").apply { mkdirs() }
            try {
                await("Shell not ready") { main { session.promptReady } }
                main { session.terminal.write("printf '__NAV_KEEP__\\n'\r") }
                await("Output missing") { main { session.terminal.emulator.screen.transcriptText.contains("__NAV_KEEP__") } }
                val cwd = main { session.cwd }
                val handle = session.terminal.mHandle
                click("打开手机本机文件")
                main { workspace.files.openLocal(fixture) }
                await("Directory missing") { main { !workspace.files.loading && workspace.files.current?.file == fixture.canonicalFile } }
                assertEquals(cwd, main { session.cwd })
                val display = instrumentation.targetContext.resources.displayMetrics
                swipe(3 * display.density / display.widthPixels, 0.7f)
                await("Left edge did not open drawer") { visible("会话") }
                val texts = nodes().mapNotNull { it.text?.toString() }
                assertTrue(texts.indexOf("文件") < texts.indexOf("会话"))
                closeDrawer(scenario)
                assertEquals(fixture.canonicalFile, main { workspace.files.current?.file })
                click("文件选项"); click("切换当前终端到此目录")
                await("Explicit cd did not finish") { main { session.promptReady && session.cwd == fixture.canonicalPath } }
                assertEquals(handle, main { workspace.selected!!.terminal.mHandle })
                openDrawer(); click("新建终端")
                await("Second shell missing") { main { workspace.selected !== session } }
                val second = main { workspace.selected!! }
                await("Creating shell did not close drawer") { !visible("会话") }
                openDrawer(); click(session.label)
                await("Selecting shell did not close drawer") { !visible("会话") }
                assertSame(session, main { workspace.selected })
                assertTrue(main { session.terminal.emulator.screen.transcriptText.contains("__NAV_KEEP__") })
                openDrawer(); click("关闭 ${second.label}"); click("保留")
                assertTrue(main { second.running && workspace.sessions.contains(second) })
                click("关闭 ${second.label}"); click("关闭终端")
                assertFalse(main { workspace.sessions.contains(second) })
                assertTrue(main { session.running })
                await("Close confirmation still visible") { !visible("关闭终端") && visible("会话") }
                closeDrawer(scenario)
            } finally {
                main { workspace.close(session); previous?.let(workspace::select); workspace.files.openLocal(workspace.runtime.home) }
                fixture.deleteRecursively()
            }
        }
    }

    @Test fun accountsHelpAndEditionSpecificCodexEntryAreReachable() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            val workspace = workspace(scenario)
            openDrawer()
            assertEquals(BuildConfig.BUNDLED_AGENTS, visible("新建 Codex 对话"))
            click("设置与运行环境")
            await("Settings missing") { visible("账号") }
            click("打开账号页")
            if (!BuildConfig.BUNDLED_AGENTS) assertFalse(nodes().any { it.text?.contains("Codex") == true })
            scrollDownTo("AI 模型 · 配置 Key 和模型", ::nodes)
            click("AI 模型 · 配置 Key 和模型")
            await("Models missing") { visible("AI 模型") }
            click("完成")
            await("Model dialog did not close") { visible("账号") && !visible("AI 模型") }
            click("完成")
            await("Accounts did not close") { visible("打开账号页") }
            click("完成")
            await("Settings did not close") { !visible("打开账号页") }
            openDrawer(); click("帮助")
            await("Help missing") { visible("使用 Termove") }
            click("知道了")
            click("打开手机本机文件")
            if (main { !workspace.files.showingLocations }) click("位置")
            click("Termove 文件")
            await("Folder missing") { visible("在当前文件夹打开终端") }
            assertFalse(nodes().any { it.text?.contains("Codex") == true })
        }
    }

    @Test fun unconfiguredAiOpensModelSettingsAndShellRemainsAlive() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            val workspace = workspace(scenario)
            org.junit.Assume.assumeFalse(BuildConfig.BUNDLED_AGENTS || workspace.suggestions.settings.configured())
            // The service outlives ActivityScenario; another test may leave its
            // selected shell in read/interrupt state. Own this test's session.
            val previous = main { workspace.selected }
            val session = main { workspace.create() }
            try {
                await("New shell not ready") { main { session.promptReady && session.terminal.isShellForeground } }
                click("问 AI，写命令")
                await("Setup guidance missing") { visible("先配置 AI 模型") }
                click("去设置")
                await("Model settings missing") { visible("AI 模型") }
                click("完成")
                assertTrue(main { session.running })
                val epoch = main { session.promptEpoch }
                main { session.terminal.write("false\r") }
                await("Error entry missing") { main { session.promptReady && session.promptEpoch > epoch } && visible("退出码 1 · 让 AI 看看") }
                click("退出码 1 · 让 AI 看看"); click("去设置")
                await("Model settings missing") { visible("AI 模型") }
                click("完成")
            } finally { main { workspace.close(session); previous?.let(workspace::select) } }
        }
    }
}
