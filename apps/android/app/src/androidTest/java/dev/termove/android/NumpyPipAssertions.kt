package dev.termove.android

import dev.termove.android.terminal.TermoveRuntime
import org.junit.Assert.*
import java.io.File
import java.util.concurrent.TimeUnit

/** Uses the existing environment without installing/resetting optional packages. */
internal fun assertNumpyPipState(runtime: TermoveRuntime, installed: Boolean? = null) {
    val site = File(runtime.environment().getValue("TERMOVE_PACKAGE_PREFIX"), "lib/python3.14/site-packages")
    val present = File(site, "numpy/__init__.py").isFile
    if (installed != null) assertEquals(installed, present)
    val log = File.createTempFile("numpy-pip-", ".log", runtime.home)
    try {
        val process = runtime.command(runtime.executable("python3"), "-c", """
            import subprocess
            installed = ${if (present) "True" else "False"}
            for command in (['pip'], ['pip3'], ['python', '-m', 'pip'], ['python3', '-m', 'pip']):
                result = subprocess.run(command + ['install', '--no-index', 'numpy'], capture_output=True, text=True, timeout=60)
                output = result.stdout + result.stderr
                assert (result.returncode == 0) == installed, output
                assert '纯 Python' in output, output
                if installed:
                    assert '已由 pkg 安装，可直接 import numpy' in output, output
                    assert '请运行 pkg install numpy' not in output, output
                    import numpy as np
                    assert np.arange(5).sum() == 10
                else:
                    assert '请运行 pkg install numpy' in output, output
                    assert 'Requirement already satisfied' not in output, output
            print('NUMPY_PIP_OK')
        """.trimIndent()).redirectErrorStream(true).redirectOutput(log).start()
        try {
            assertTrue("NumPy pip checks timed out", process.waitFor(300, TimeUnit.SECONDS))
            assertEquals(log.readText(), 0, process.exitValue())
            assertTrue(log.readText().contains("NUMPY_PIP_OK"))
        } finally { process.destroyForcibly() }
    } finally { log.delete() }
}
