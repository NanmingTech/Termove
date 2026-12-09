package dev.termove.android

import android.content.Context
import android.os.SystemClock
import androidx.test.core.app.ApplicationProvider
import androidx.test.platform.app.InstrumentationRegistry
import dev.termove.android.terminal.TermoveRuntime
import dev.termove.android.terminal.ShellSession
import dev.termove.android.terminal.TerminalWorkspace
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

class PackageIntegrationTest {
    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val runtime = TermoveRuntime(context)
    private fun <T> main(block: () -> T): T {
        val result = AtomicReference<T>()
        InstrumentationRegistry.getInstrumentation().runOnMainSync { result.set(block()) }
        return result.get()
    }

    private fun awaitPrompt(session: ShellSession, after: Long = -1, seconds: Long = 30) {
        val deadline = SystemClock.uptimeMillis() + seconds * 1000
        while (SystemClock.uptimeMillis() < deadline) {
            if (main { session.promptReady && session.promptEpoch > after }) return
            SystemClock.sleep(50)
        }
        fail("Package terminal did not return to prompt")
    }

    /** Cache in two live PTYs, remove in the first, then check both and a new PTY. */
    private fun assertRemovedFromEveryTerminal(command: String, probe: String, remove: String): String {
        val workspace = main { TerminalWorkspace(context) }
        val log = File(context.cacheDir, "package-pty-${System.nanoTime()}")
        fun execute(session: ShellSession, script: String, exit: Int = 0): String {
            awaitPrompt(session)
            val epoch = main { session.promptEpoch }
            main { session.terminal.write("{ $script; } > '${log.path}' 2>&1\r") }
            awaitPrompt(session, epoch, 300)
            val output = log.readText()
            assertEquals(output, exit, main { session.lastExitCode })
            return output
        }
        try {
            val first = main { workspace.create() }
            val second = main { workspace.create() }
            for (session in listOf(first, second)) {
                assertTrue(execute(session, "$probe && hash -t $command").contains("/p/bin/$command"))
            }
            val removal = execute(first, remove)
            val fresh = main { workspace.create() }
            for (session in listOf(first, second, fresh)) {
                val output = execute(session, command, 127)
                assertTrue(output, output.contains("command not found"))
                assertFalse(output, output.contains("No such file or directory"))
            }
            assertTrue(shell(command, ok = false).contains("command not found"))
            return removal
        } finally { main { workspace.closeAll() }; log.delete() }
    }
    private fun shell(script: String, seconds: Long = 120, ok: Boolean = true): String {
        val log = File(context.cacheDir, "package-test-${System.nanoTime()}.log")
        val process = runtime.command(runtime.executable("bash"), "-c", script).redirectErrorStream(true).redirectOutput(log).start()
        try {
            assertTrue("Package command timed out: ${log.readText().takeLast(3000)}", process.waitFor(seconds, TimeUnit.SECONDS))
            val output = log.readText()
            if (ok) assertEquals(output.takeLast(5000), 0, process.exitValue()) else assertNotEquals(output, 0, process.exitValue())
            return output
        } finally { process.destroyForcibly(); log.delete() }
    }

    @Test fun downloadedElfScriptsAndSubprocessesWork() {
        assertTrue(shell("python -c \"import subprocess; assert subprocess.check_output(['/data/data/com.termux/files/usr/bin/sh', '-c', 'printf SHELL_OK']) == b'SHELL_OK'; print('SHELL_OK')\"").contains("SHELL_OK"))
        assertTrue(shell("pkg search numpy").contains("python-numpy"))
        assertTrue(shell("pkg install no-such-termove-package", ok=false).contains("不存在"))
        assertTrue(shell("pkg reset", ok=false).contains("确认"))
        val folder = File(context.cacheDir, "exec-probe-${System.nanoTime()}").apply { mkdirs() }
        try {
            runtime.prepare()
            File(runtime.executable("bash")).copyTo(File(folder, "downloaded-bash"))
            File(folder, "downloaded-bash").setExecutable(true)
            File(folder, "script").apply { writeText("#!/usr/bin/env bash\nprintf 'SCRIPT_CHILD_OK'\n"); setExecutable(true) }
            assertTrue(shell("'${folder.path}/downloaded-bash' -c '\"${folder.path}/script\"'").contains("SCRIPT_CHILD_OK"))
            // Noninteractive child Bash must also recheck its cached command path.
            assertTrue(shell("PATH='${folder.path}':\$PATH; script; hash -t script; rm '${folder.path}/script'; script", ok=false).contains("command not found"))
            assertTrue(shell("""python - <<'PY'
import os, subprocess
path = '${folder.path}/downloaded-bash'
assert subprocess.check_output([path, '-c', 'printf PY_CHILD_OK']).decode() == 'PY_CHILD_OK'
import ctypes
lib = ctypes.CDLL(os.environ['LD_PRELOAD'])
argv = (ctypes.c_char_p * 4)(path.encode(), b'-c', b'exit 0', None)
env = (ctypes.c_char_p * (len(os.environ) + 1))(*[f'{k}={v}'.encode() for k,v in os.environ.items()], None)
pid = ctypes.c_int()
result = lib.posix_spawn(ctypes.byref(pid), path.encode(), None, None, argv, env)
assert result == 0, f'posix_spawn returned {result}'
assert os.waitpid(pid.value, 0)[1] == 0
print('SPAWN_OK')
PY""").contains("SPAWN_OK"))
        } finally { folder.deleteRecursively() }
    }

    @Test fun curatedPackagesAndTheirChildrenWork() {
        assumeTrue(InstrumentationRegistry.getArguments().getString("termovePackagesNetwork") == "true")
        // Explicit opt-in, disposable emulator only: exercises install, uninstall and reset.
        assumeTrue(android.os.Build.FINGERPRINT.contains("generic") || android.os.Build.MODEL.contains("SDK"))
        assertTrue(shell("pkg install nodejs ffmpeg ssh zip unzip numpy", 1200).contains("完成"))
        assertNumpyPipState(runtime, installed = true)
        assertTrue(shell("pip uninstall -y numpy", ok=false).contains("由 pkg 管理"))
        shell("python3 -c 'import numpy; assert numpy.arange(5).sum() == 10'")
        assertTrue(shell("node -e 'console.log(6 * 7)' && ssh -V && scp 2>&1 || test $? = 1").contains("42"))
        val folder = File(runtime.home, "package-acceptance-${System.nanoTime()}").apply { mkdirs() }
        try {
            assertTrue(shell("""cd '${folder.path}' && npm install is-number && node -e 'if (!require("is-number")("42")) process.exit(1); const cp=require("child_process"); cp.execFileSync(process.execPath,["-e","console.log(42)"],{stdio:"inherit"}); cp.execFileSync("sh",["-c","node -e \"console.log(7)\""],{stdio:"inherit"});' && npm exec -- node -e 'console.log("NPM_OK")'""", 300).contains("NPM_OK"))
            assertTrue(shell("""cd '${folder.path}' && python - <<'PY'
import numpy as np, subprocess, zipfile
from pathlib import Path
assert (np.array([1,2,3]) * 2).sum() == 12
subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','sine=frequency=440:duration=1','-y','sample.mp4'],check=True)
subprocess.run(['ffmpeg','-v','error','-i','sample.mp4','-y','sample.mp3'],check=True)
assert Path('sample.mp3').stat().st_size > 1000
with zipfile.ZipFile('中文.zip','w') as archive: archive.writestr('文件.txt','测试')
subprocess.run(['unzip','中文.zip'],check=True)
assert Path('文件.txt').read_text() == '测试'
subprocess.run(['zip','roundtrip.zip','文件.txt'],check=True)
print('PACKAGES_OK')
PY""").contains("PACKAGES_OK"))
            assertTrue(runtime.installedPackages().contains("nodejs"))
            assertTrue(assertRemovedFromEveryTerminal("node", "node --version", "pkg uninstall nodejs").contains("完成"))
            shell("pkg install nodejs", 300)
            shell("pkg update", 300)
            // Leave installed packages for force-stop/upgrade acceptance. User data sentinel.
            File(runtime.home, "package-upgrade-marker.txt").writeText("preserve-user-file")
        } finally { folder.deleteRecursively() }
    }

    @Test fun packagesPersistAndResetPreservesBuiltinsAndUserData() {
        assumeTrue(InstrumentationRegistry.getArguments().getString("termovePackagesPersist") == "true")
        assumeTrue(android.os.Build.FINGERPRINT.contains("generic") || android.os.Build.MODEL.contains("SDK"))
        assertEquals("preserve-user-file", File(runtime.home, "package-upgrade-marker.txt").readText())
        assertTrue(shell("node -e 'console.log(42)' && python -c 'import numpy; print(numpy.arange(3).sum())' && ffmpeg -version").contains("42"))
        shell("'${runtime.environment().getValue("TERMOVE_PACKAGE_PREFIX")}/bin/sh' -c 'python --version'")
        val pipBefore = shell("python -c \"import importlib.util; print([name for name in ('requests', 'openpyxl') if importlib.util.find_spec(name)])\"")
        val protected = listOf(File(runtime.config, "auth.json"), File(runtime.home, ".termoverc")) +
            File(context.applicationInfo.dataDir, "shared_prefs").listFiles().orEmpty().toList()
        val saved = protected.filter { it.isFile }.associateWith { it.readBytes() }
        val npmProject = File(runtime.home, "package-reset-npm-${System.nanoTime()}").apply { mkdirs() }
        File(npmProject, "package.json").writeText("{\"private\":true}")
        File(npmProject, "node_modules/probe/index.js").apply { parentFile!!.mkdirs(); writeText("module.exports = 42;") }
        // A damaged metadata file must not prevent recovery.
        File(runtime.environment().getValue("TERMOVE_PACKAGE_PREFIX"), ".termove-packages.json").writeText("broken")
        try {
            val output = assertRemovedFromEveryTerminal("ffmpeg", "ffmpeg -version", "pkg reset --yes")
            assertTrue(output, output.contains("已清掉下载的软件包和缓存"))
            for (kept in listOf("用户文件", "pip 库", "npm 项目", "登录", "设置", "自带工具")) assertTrue(output, output.contains(kept))
            assertFalse(output, output.contains("已装的软件可在任意终端直接使用"))
            assertFalse(File(runtime.environment().getValue("TERMOVE_PACKAGES"), "downloads").exists())
            assertNumpyPipState(runtime, installed = false)
            val pipAfter = shell("python -c \"import importlib.util; names=[name for name in ('requests', 'openpyxl') if importlib.util.find_spec(name)]; [__import__(name) for name in names]; print(names)\"")
            assertEquals(pipBefore, pipAfter)
            for ((file, bytes) in saved) assertTrue("Reset changed protected user data", file.isFile && bytes.contentEquals(file.readBytes()))
            assertEquals("{\"private\":true}", File(npmProject, "package.json").readText())
            assertEquals("module.exports = 42;", File(npmProject, "node_modules/probe/index.js").readText())
            assertTrue(shell("pkg reset --yes").contains("没有已安装的下载软件包"))
        } finally { npmProject.deleteRecursively() }
        assertEquals("preserve-user-file", File(runtime.home, "package-upgrade-marker.txt").readText())
        assertTrue(shell("bash --version && git --version && curl --version && rg --version && python --version && pip --version").contains("Python 3.14"))
        if (BuildConfig.BUNDLED_AGENTS) assertTrue(shell("codex --version").contains("codex"))
        File(runtime.home, "package-upgrade-marker.txt").delete()
    }
}
