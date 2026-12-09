package dev.termove.android

import android.content.Context
import android.os.Environment
import android.os.SystemClock
import androidx.test.core.app.ApplicationProvider
import androidx.test.platform.app.InstrumentationRegistry
import dev.termove.android.terminal.TerminalWorkspace
import dev.termove.android.terminal.TermoveRuntime
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

class PythonIntegrationTest {
    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val runtime = TermoveRuntime(context)

    private fun run(vararg command: String, cwd: File = runtime.home, ok: Boolean = true): String {
        val log = File(context.cacheDir, "python-test-${System.nanoTime()}.log")
        val process = runtime.command(*command).directory(cwd).redirectErrorStream(true).redirectOutput(log).start()
        try {
            if (!process.waitFor(150, TimeUnit.SECONDS)) {
                process.destroyForcibly()
                fail("Python/pip timed out")
            }
            val output = log.readText()
            if (ok) assertEquals(output, 0, process.exitValue()) else assertNotEquals(output, 0, process.exitValue())
            return output
        } finally { process.destroy(); log.delete() }
    }

    @Test fun stdlibScriptsUnicodeAndChildPythonWorkFromAnyDirectory() {
        assertTrue(run(runtime.executable("python3"), "--version").contains("Python 3.14"))
        assertTrue(run(runtime.executable("python3"), "-m", "pip", "--version").contains("pip 26.3"))
        val folder = File(runtime.home, "Python 中文 space-${System.nanoTime()}").apply { mkdirs() }
        try {
            File(folder, "check.py").writeText("""
                import os, sys, json, csv, sqlite3, re, datetime, zipfile, ssl, urllib.request
                import bz2, lzma, ctypes, readline, subprocess, hashlib, decimal, multiprocessing, dbm.gnu
                from pathlib import Path
                assert re.fullmatch(r'\d+', '123')
                assert datetime.date(2026, 11, 29).isoformat() == '2026-11-29'
                Path('中文.txt').write_text('hello', encoding='utf-8')
                with open('names.csv', 'w', newline='') as f:
                    csv.writer(f).writerows([[p.name] for p in Path('.').iterdir()])
                assert '中文.txt' in Path('names.csv').read_text()
                with sqlite3.connect('data.db') as db:
                    db.execute('create table numbers(n)')
                    db.executemany('insert into numbers values (?)', [(2,), (3,)])
                    assert db.execute('select sum(n) from numbers').fetchone()[0] == 5
                with zipfile.ZipFile('data.zip', 'w', zipfile.ZIP_DEFLATED) as z: z.write('中文.txt')
                with zipfile.ZipFile('data.zip') as z: assert z.read('中文.txt') == b'hello'
                assert json.loads(json.dumps({'sum': 5}))['sum'] == 5
                assert ssl.create_default_context().get_ca_certs()
                assert subprocess.check_output(['python', '-c', 'print(6*7)']).strip() == b'42'
                print('PYTHON_STDLIB_OK')
            """.trimIndent())
            assertTrue(run(runtime.executable("python"), "check.py", cwd = folder).contains("PYTHON_STDLIB_OK"))
        } finally { folder.deleteRecursively() }
    }

    @Test fun pipInstallsOfflineWheelAndRejectsSourceWithoutRunningIt() {
        val folder = File(context.cacheDir, "python-wheel-${System.nanoTime()}").apply { mkdirs() }
        val user = File(folder, "user")
        // Isolate test packages from the user's real pip installation.
        fun pip(vararg args: String, ok: Boolean = true): String {
            val script = "export PYTHONUSERBASE='${user.path}'; exec pip \"\$@\""
            return run(runtime.executable("bash"), "-c", script, "pip-test", *args, cwd = folder, ok = ok)
        }
        try {
            run(runtime.executable("python"), "-c", """
                import zipfile
                with zipfile.ZipFile('termove_probe-1.0-py3-none-any.whl', 'w') as z:
                    z.writestr('termove_probe.py', 'VALUE = 42\n')
                    z.writestr('termove_probe-1.0.dist-info/METADATA', 'Metadata-Version: 2.1\nName: termove-probe\nVersion: 1.0\n')
                    z.writestr('termove_probe-1.0.dist-info/WHEEL', 'Wheel-Version: 1.0\nGenerator: termove-test\nRoot-Is-Purelib: true\nTag: py3-none-any\n')
                    z.writestr('termove_probe-1.0.dist-info/RECORD', '')
            """.trimIndent(), cwd = folder)
            assertTrue(pip("install", "--no-index", "termove_probe-1.0-py3-none-any.whl").contains("Successfully installed"))
            val source = File(folder, "source").apply { mkdirs() }
            File(source, "setup.py").writeText("from pathlib import Path; Path('${folder.path}/executed').touch(); raise RuntimeError('must not run')")
            for (args in listOf(arrayOf("install", "--no-index", source.path), arrayOf("install", "--no-index", "-e", source.path))) {
                assertTrue(pip(*args, ok = false).contains("纯 Python"))
                assertFalse(File(folder, "executed").exists())
            }
            assertTrue(pip("install", "--no-index", "pandas", ok = false).contains("纯 Python"))
            assertTrue(run(runtime.executable("bash"), "-c", "PYTHONUSERBASE='${user.path}' python -c 'import termove_probe; print(termove_probe.VALUE)'").contains("42"))
            assertTrue(pip("uninstall", "-y", "pip", ok = false).contains("Termove"))
            assertTrue(pip("--version").contains("pip 26.3"))
        } finally { folder.deleteRecursively() }
    }

    @Test fun numpyPipGuidanceMatchesInstalledPackageState() {
        assertNumpyPipState(runtime)
    }

    private fun <T> main(block: () -> T): T {
        val result = AtomicReference<T>()
        instrumentation.runOnMainSync { result.set(block()) }
        return result.get()
    }

    private fun await(message: String, condition: () -> Boolean) {
        val deadline = SystemClock.uptimeMillis() + 30_000
        while (SystemClock.uptimeMillis() < deadline) {
            if (main(condition)) return
            SystemClock.sleep(50)
        }
        fail(message)
    }

    @Test fun interactiveMultilineHistoryExitAndCtrlDReturnToBash() {
        val workspace = main { TerminalWorkspace(context) }
        val session = main { workspace.create() }
        fun text() = session.terminal.emulator.screen.transcriptText
        try {
            await("Bash prompt missing") { session.promptReady }
            main { session.terminal.write("python\r") }
            await("Python REPL missing") { text().contains(">>>") }
            main { session.terminal.write("for n in range(2):\r") }
            await("Continuation prompt missing") { text().contains("...") }
            main { session.terminal.write("    print('REPL_VALUE', n)\r\r") }
            await("Multiline Python failed") { text().contains("REPL_VALUE 1") }
            main { session.terminal.write("history_value = 40\r") }
            await("Assignment missing") { text().contains("history_value = 40") }
            main { session.terminal.write("\u001b[A\u0005\u007f2\rprint(history_value)\r") }
            await("Readline up-arrow/edit failed") { text().lines().any { it.trim() == "42" } }
            main { session.terminal.write("exit()\r") }
            await("exit() did not return to Bash") { session.promptReady }
            val epoch = main { session.promptEpoch }
            main { session.terminal.write("python3\r") }
            await("Second Python did not start") { !session.promptReady && !session.terminal.isShellForeground }
            // Wait for the second REPL prompt before sending EOF.
            SystemClock.sleep(500)
            main { session.terminal.write("\u0004") }
            await("Ctrl+D did not return to Bash") { session.promptReady && session.promptEpoch > epoch }
        } finally { main { workspace.closeAll() } }
    }

    @Test fun publicHttpsPipAndXlsxWorkAndPersist() {
        assumeTrue(InstrumentationRegistry.getArguments().getString("termovePythonNetwork") == "true")
        run(runtime.executable("pip"), "install", "requests", "openpyxl")
        assertTrue(run(runtime.executable("python"), "-c", """
            import requests, openpyxl, urllib.request
            from pathlib import Path
            assert urllib.request.urlopen('https://example.com', timeout=20).status == 200
            assert requests.get('https://example.com', timeout=20).status_code == 200
            book = openpyxl.Workbook()
            book.active.append(['extension', 'count'])
            book.active.append(['.py', 2])
            book.save('termove-python-example.xlsx')
            assert openpyxl.load_workbook('termove-python-example.xlsx').active['B2'].value == 2
            print('PYTHON_NETWORK_OK')
        """.trimIndent()).contains("PYTHON_NETWORK_OK"))
        assertNumpyPipState(runtime)
        assertTrue(run(runtime.executable("python3"), "-c", "import requests, openpyxl; print('PERSIST_OK')").contains("PERSIST_OK"))
    }

    @Test fun phoneDownloadsCsvUsesOriginalFolder() {
        assumeTrue(InstrumentationRegistry.getArguments().getString("termoveStorage") == "granted")
        assertTrue(Environment.isExternalStorageManager())
        val folder = File(Environment.getExternalStorageDirectory(), "Download/TermovePython-${System.nanoTime()}").apply { mkdirs() }
        try {
            File(folder, "中文.txt").writeText("original")
            run(runtime.executable("python3"), "-c", "import csv, os; f=open('names.csv','w',newline=''); csv.writer(f).writerows([[n] for n in os.listdir('.')]); f.close()", cwd = folder)
            assertTrue(File(folder, "names.csv").readText().contains("中文.txt"))
            val browser = main { dev.termove.android.files.FileBrowserController(context, runtime.home) }
            try {
                main { browser.openLocal(folder) }
                await("Python CSV missing from Files") { !browser.loading && browser.entries.any { it.name == "names.csv" } }
            } finally { main { browser.close() } }
        } finally { folder.deleteRecursively() }
    }

    @Test fun installedPackagesSurviveForceStopAndApkUpgrade() {
        assumeTrue(InstrumentationRegistry.getArguments().getString("termovePythonPersist") == "true")
        // Run only AFTER the network test, a force-stop and adb install -r.
        // Deliberately does not run pip or recreate the acceptance files.
        assertEquals("old-version-preserved", File(runtime.home, "python-upgrade-marker.txt").readText())
        assertTrue(run(runtime.executable("python3"), "-c", "import requests, openpyxl; assert openpyxl.load_workbook('termove-python-example.xlsx').active['B2'].value == 2; print('UPGRADE_OK')").contains("UPGRADE_OK"))
    }
}
