package dev.termove.android

import android.content.Intent
import android.net.Uri
import android.os.SystemClock
import android.os.Bundle
import android.view.accessibility.AccessibilityNodeInfo
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import dev.termove.android.remote.HostArchive
import dev.termove.android.remote.RelayAddress
import dev.termove.android.remote.RelayClient
import dev.termove.android.remote.RelayProfiles
import dev.termove.android.remote.RemoteConnection
import dev.termove.android.remote.RemoteConnections
import dev.termove.android.terminal.ShellSession
import dev.termove.android.terminal.TerminalWorkspace
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.concurrent.atomic.AtomicReference

@RunWith(AndroidJUnit4::class)
class RemoteConnectionsIntegrationTest {
    @Test fun encryptedHostArchiveMatchesDesktopAndKeepsIdentityOnDevice() {
        val sample = """{"format":"termove-hosts-v1","salt":"AQEBAQEBAQEBAQEBAQEBAQ==","iv":"AgICAgICAgICAgIC","data":"f3Vp76BTDe6UNy2wDctRaucTLG34I+JLpZAgK8tWXNipBVkh0EZNhTv3XD8nnvBTmJz5Miygl/OyCljydPut4vUuJ5OsBK5Gicu5IESBZyRzDDpcKRLyojKlY9r0tfGi+VMchxYs63l3357zzpTQp5Q="}"""
        val pass = "Termove QA 密码 abc"
        val imported = HostArchive.decrypt(sample,pass).single()
        assertEquals("host.example",imported.host)
        assertEquals("QA",imported.group)
        val archive = HostArchive.encrypt(listOf(imported.copy(identity="/private/key")),pass)
        assertFalse(archive.contains("host.example"))
        assertEquals("",HostArchive.decrypt(archive,pass).single().identity)
    }

    /** Opt-in disposable emulator-to-host HTTPS relay, with a separate credential in private test storage. */
    @Test fun pairedRelayPhonePreviewsTakesOverAndLosesAccessAfterRevocation() {
        val fixtureFile = File(instrumentation.targetContext.cacheDir,"relay-smoke-fixture.json")
        assumeTrue("requires the disposable relay fixture", fixtureFile.isFile)
        val fixture = JSONObject(fixtureFile.readText())
        val link = fixture.getString("link")
        val relay = RelayAddress.parse(link)
        check(Uri.parse(relay.origin).host in setOf("10.0.2.2","127.0.0.1"))
        val token = fixture.getString("credential")
        val profiles = RelayProfiles(instrumentation.targetContext)
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(link), instrumentation.targetContext, MainActivity::class.java)
        fun enter(index: Int, value: String) {
            await("Relay input is not editable") {
                val node=nodes().filter { it.isEditable }.getOrNull(index) ?: return@await false
                node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, Bundle().apply {
                    putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, value)
                })
            }
        }
        try {
            val checkClient = RelayClient(relay.origin,token)
            assertTrue("TLS registry did not list the selected live task",checkClient.sessions().any { it.id==relay.task && it.running })
            checkClient.preview(relay.task)
            ActivityScenario.launch<MainActivity>(intent).use { scenario ->
                workspace(scenario)
                await("Relay pairing address missing",120_000) { visible(relay.origin) && visible("个人中继设备") }
                assertFalse(nodes().any {it.text?.contains(token)==true})
                enter(1,token);click("验证并列出会话")
                await("Device did not connect using its entered credential",60_000) {
                    val failure=nodes().mapNotNull { it.text?.toString() }.firstOrNull { it.contains("中继请求失败") || it.contains("凭据无效") || it.contains("无法保存设备") }
                    if(failure!=null) fail(failure)
                    profiles.read(relay.origin)==token
                }
                await("Task preview was not shown",60_000) {
                    scrollDownTo("确认接管并断开上一控制端",::nodes)
                    visible("确认接管并断开上一控制端")
                }
                click("确认接管并断开上一控制端")
                await("Native takeover did not attach") { visible("已接管") || visible("远端终端画面") }
                assertTrue("Origin-bound device credential was not saved", profiles.read(relay.origin)==token)
                scrollDownTo("发送 ↵",::nodes)
                enter(0,"printf relay-verified > relay-input.txt");click("发送 ↵")
                await("Host did not disconnect revoked client",120_000) {
                    nodes().any {it.text?.startsWith("连接已断开")==true || it.text?.startsWith("已断开，请刷新")==true}
                }
                click("刷新会话")
                await("Revoked credential was accepted") {nodes().any {it.text?.contains("凭据无效或已撤销")==true}}
            }
        } finally { profiles.forget(relay.origin); fixtureFile.delete() }
    }

    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private fun <T> main(block: () -> T): T {
        val value = AtomicReference<T>()
        instrumentation.runOnMainSync { value.set(block()) }
        return value.get()
    }
    private fun await(message: String, timeout: Long = 25_000, check: () -> Boolean) {
        val deadline = SystemClock.uptimeMillis() + timeout
        while (SystemClock.uptimeMillis() < deadline) {
            if (check()) return
            SystemClock.sleep(100)
        }
        fail(message)
    }
    private fun nodes(): List<AccessibilityNodeInfo> {
        fun visit(node: AccessibilityNodeInfo?): List<AccessibilityNodeInfo> = if (node == null) emptyList()
            else listOf(node) + (0 until node.childCount).flatMap { visit(node.getChild(it)) }
        return visit(instrumentation.uiAutomation.rootInActiveWindow)
    }
    private fun visible(label: String) = nodes().any { it.text?.toString() == label || it.contentDescription?.toString() == label }
    private fun click(label: String) {
        await("Missing $label") {
            val current = nodes()
            var node = current.firstOrNull { it.contentDescription?.toString() == label }
                ?: current.firstOrNull { it.text?.toString() == label }
            while (node != null) {
                if (node.isClickable && node.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return@await true
                node = node.parent
            }
            false
        }
        instrumentation.waitForIdleSync()
    }
    private fun workspace(scenario: ActivityScenario<MainActivity>): TerminalWorkspace {
        var result: TerminalWorkspace? = null
        await("No workspace") { scenario.onActivity { result = it.workspace }; result != null }
        return result!!
    }
    private fun text(session: ShellSession) = main { session.terminal.emulator?.screen?.transcriptText.orEmpty() }

    @Test fun navigationOffersAllPathsAndOwnTailscaleAccount() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            workspace(scenario)
            click("打开导航抽屉")
            click("远程连接")
            await("Missing connection page") { visible("连接自己的电脑或服务器") }
            assertFalse(visible("目标主机的 SSH 用户名"))
            File(instrumentation.targetContext.cacheDir,"sessions-form.png").outputStream().use {
                instrumentation.uiAutomation.takeScreenshot().compress(android.graphics.Bitmap.CompressFormat.PNG,100,it)
            }
            click("使用我的 Tailscale")
            await("Missing own-account guidance") { visible("使用自己的 Tailscale") && visible("安装 / 打开 Tailscale") }
            assertTrue(nodes().any { it.text?.contains("Termove 不接收 Tailscale 密码") == true })
            File(instrumentation.targetContext.cacheDir,"sessions-tailscale.png").outputStream().use {
                instrumentation.uiAutomation.takeScreenshot().compress(android.graphics.Bitmap.CompressFormat.PNG,100,it)
            }
            click("返回检查连接")
            await("Did not return to connection form") { visible("连接自己的电脑或服务器") && !visible("安装 / 打开 Tailscale") }
            click("添加连接")
            click("连接方式")
            await("Missing all three paths") { visible("直接 SSH 到远端主机") && visible("经我的 Mac / 跳板机连接远端") && visible("SSH 到 Mac，接管 Mac 本机任务") }
            click("SSH 到 Mac，接管 Mac 本机任务")
            await("Mac form missing") { visible("Mac 的地址 / Tailscale IP") }
            assertFalse(visible("目标端口"))
            scrollDownTo("取消", ::nodes)
            click("取消")
            click("放弃更改")
            scenario.recreate()
            workspace(scenario)
        }
    }

    @Test fun savedHostsAreSelectableAndJumpReusePreservesAuthentication() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            val workspace = workspace(scenario)
            val store = RemoteConnections(instrumentation.targetContext, workspace.runtime.home)
            val originalIds = store.load().map { it.id }.toSet()
            val server = RemoteConnection(name="QA server",host="server.invalid",user="alice",port="2222",identity="/fixture/server-key")
            val mac = RemoteConnection(name="QA Mac",mode="mac",host="mac.invalid",user="bob",port="2223",identity="/fixture/mac-key")
            store.save(server); store.save(mac)
            try {
                click("打开导航抽屉"); click("远程连接")
                click("${server.label} · ${server.endpoint}")
                await("Saved connection was not selected") { visible("连接并查看会话") && visible(server.endpoint) }
                assertFalse(visible("目标主机地址"))
                File(instrumentation.targetContext.cacheDir,"sessions-picker.png").outputStream().use {
                    instrumentation.uiAutomation.takeScreenshot().compress(android.graphics.Bitmap.CompressFormat.PNG,100,it)
                }
                click("编辑连接")
                await("Edit input missing") { nodes().any { it.isEditable && it.text?.contains(server.host) == true } }
                val input = nodes().first { it.isEditable && it.text?.contains(server.host) == true }
                assertTrue(input.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT,Bundle().apply {
                    putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE,"changed.invalid")
                }))
                scrollDownTo("取消", ::nodes)
                click("取消")
                click("放弃更改")
                assertEquals(server,store.load().first { it.id == server.id })
                click("添加连接")
                click("连接方式"); click("经我的 Mac / 跳板机连接远端")
                click("目标主机"); click("${server.label} · ${server.endpoint}")
                click("Mac / 跳板机"); click("${mac.label} · ${mac.endpoint}")
                assertFalse(visible("目标主机的 SSH 用户名"))
                assertFalse(visible("Mac 的 SSH 用户名"))
                scrollDownTo("保存连接", ::nodes)
                click("保存连接")
                await("Saved route not selected") { visible("连接并查看会话") && visible("经 bob@mac.invalid:2223") }
                val route = store.load().single { it.id !in originalIds && it.id != server.id && it.id != mac.id }
                assertEquals("jump",route.mode)
                assertEquals(server.identity,route.identity); assertEquals(server.port,route.port)
                assertEquals(mac.identity,route.jumpIdentity); assertEquals(mac.port,route.jumpPort)
                assertEquals(mac.user,route.jumpUser); assertEquals(server.user,route.user)
                scenario.recreate(); workspace(scenario)
                await("Selection did not survive recreation") { visible("经 bob@mac.invalid:2223") }
            } finally {
                store.load().filter { it.id !in originalIds }.forEach(store::delete)
            }
        }
    }

    /** Opt-in, disposable loopback peers from scripts/session-ssh-smoke.py only. */
    @Test fun sshRuntimeResumesThroughAllThreePaths() {
        assumeTrue(InstrumentationRegistry.getArguments().getString("termoveSessionsFixture") == "true")
        val context = instrumentation.targetContext
        val fixture = File(context.filesDir, "session-fixture")
        val ports = JSONObject(File(fixture, "fixture.json").readText())
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            val workspace = workspace(scenario)
            val install = main { workspace.createCommand("pkg install ssh", "fixture-install-ssh") }
            await("SSH installation timed out", 120_000) { !main { install.running } }
            assertEquals(text(install), 0, main { install.terminal.exitStatus })
            main { workspace.close(install) }
            val key = File(fixture, "client.pem").apply { setReadable(false, false); setReadable(true, true); setWritable(false, false); setWritable(true, true) }
            val ssh = File(workspace.runtime.home, ".ssh").apply { mkdirs() }
            val known = File(ssh, "known_hosts")
            val original = if (known.exists()) known.readBytes() else null
            known.appendText("\n" + File(fixture, "known_hosts").readText())
            val store = RemoteConnections(context, workspace.runtime.home)
            try {
                for (mode in listOf("direct", "jump", "mac")) {
                    val connection = RemoteConnection(name = "fixture-$mode", mode = mode, host = "127.0.0.1", user = "termove",
                        port = ports.getInt(if (mode == "mac") "mac" else "target").toString(), identity = key.path,
                        jumpHost = "127.0.0.1", jumpUser = "termove", jumpPort = ports.getInt("mac").toString(), jumpIdentity = key.path)
                    fun connect() = main { workspace.createCommand(connection.script(store.prepare(connection)), "fixture-$mode", true) }
                    val first = connect()
                    await("SSH menu missing ($mode)") {
                        if (!main { first.running }) fail("SSH exited ($mode): ${text(first)}")
                        text(first).contains("take over")
                    }
                    if (mode == "direct" && ports.has("previous")) {
                        val number = Regex("(?m)^\\s*(\\d+)\\s+UpgradeFixture").find(text(first))?.groupValues?.get(1)
                        assertNotNull("Original host session is missing", number)
                        main { first.terminal.write("$number\r") }
                        await("Takeover prompt missing") { text(first).contains("Take over? y:") }
                        main { first.terminal.write("y\r") }
                        SystemClock.sleep(500)
                        main { first.terminal.write("printf 'RESTORED_%s\\n' \"\$TB_UPGRADE_MARKER\"\r") }
                        await("Previous shell state was lost") { text(first).contains("RESTORED_prior-shell") }
                        main { first.terminal.write("exit\r") }
                        await("Migrated session did not exit") { text(first).contains("已结束 / ended") }
                    }
                    main { first.terminal.write("n\r") }
                    SystemClock.sleep(500)
                    main { first.terminal.write("resume_marker=MOBILE_RESUMED; printf 'READY_%s\\n' \"\$resume_marker\"\r") }
                    await("No remote shell ($mode)") { text(first).contains("READY_MOBILE_RESUMED") }
                    main { workspace.close(first) }
                    val second = connect()
                    await("No reconnect menu ($mode)") { text(second).contains("take over") }
                    val number = Regex("(?m)^\\s*(\\d+)\\s+Shell\\s+\\[运行中").findAll(text(second)).lastOrNull()?.groupValues?.get(1)
                    assertNotNull("Running session not discovered: ${text(second)}", number)
                    main { second.terminal.write("$number\r") }
                    SystemClock.sleep(500)
                    if (text(second).contains("Take over? y:")) main { second.terminal.write("y\r") }
                    main { second.terminal.write("printf 'AFTER_%s\\n' \"\$resume_marker\"\r") }
                    await("Shell state lost after closing client ($mode)") { text(second).contains("AFTER_MOBILE_RESUMED") }
                    main { second.terminal.write("exit\r") }
                    await("Explicit exit did not return to menu ($mode)") { text(second).contains("已结束 / ended") }
                    main { workspace.close(second) }
                    File(fixture, "passed-$mode").writeText("passed")
                }
            } finally {
                if (original == null) known.delete() else known.writeBytes(original)
            }
        }
    }
}
