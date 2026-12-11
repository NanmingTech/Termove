package dev.termove.android.terminal

import android.content.Context
import android.system.Os
import org.json.JSONObject
import java.io.File
import java.util.zip.ZipInputStream

/** Shared, app-owned environment for PTY shells, CLI Codex and the Codex panel. */
class TermoveRuntime(private val context: Context) {
    val home = File(context.filesDir, "home").apply { mkdirs() }
    val config = File(home, ".codex").apply { if (dev.termove.android.BuildConfig.BUNDLED_AGENTS) mkdirs() }
    val prefix = File(context.filesDir, "usr")
    val bin = File(prefix, "bin")
    private val packages = File(context.filesDir, "packages")
    private val packagePrefix = File("/data/data/${context.packageName}/p")
    private val data = File(prefix, "share/termove")
    private val python = File(data, "python")
    private val pythonUser = File(home, ".local")
    private val tmp = File(context.cacheDir, "shell").apply { mkdirs() }
    private val native = File(context.applicationInfo.nativeLibraryDir)
    private var process: Process? = null

    companion object { private val installLock = Any() }

    fun prepare(progress: (String) -> Unit = {}) = synchronized(installLock) {
        val manifestText = context.assets.open("runtime/manifest.json").bufferedReader().use { it.readText() }
        val manifest = JSONObject(manifestText)
        val marker = File(data, ".manifest")
        if (!marker.exists() || marker.readText() != manifestText) {
            data.mkdirs()
            val files = manifest.getJSONArray("files")
            for (index in 0 until files.length()) {
                val path = files.getString(index)
                if (index % 25 == 0 || index == files.length() - 1) progress(dev.termove.android.AppLanguage.wrap(context).getString(dev.termove.android.R.string.mobile_runtime_progress, index + 1, files.length()))
                require(!path.startsWith('/') && path.split('/').none { it == ".." })
                val target = File(data, path)
                target.parentFile!!.mkdirs()
                context.assets.open("runtime/$path").use { input -> target.outputStream().use { input.copyTo(it) } }
            }
            progress(dev.termove.android.AppLanguage.wrap(context).getString(dev.termove.android.R.string.mobile_installing_the_python_standard_library))
            installPython()
            marker.writeText(manifestText)
        }
        val pythonLinks = manifest.getJSONObject("pythonLinks")
        for (name in pythonLinks.keys()) {
            val link = File(python, name)
            val source = File(native, pythonLinks.getString(name))
            check(source.isFile) { "Python 标准库缺失：$name" }
            link.parentFile!!.mkdirs()
            if (runCatching { Os.readlink(link.path) }.getOrNull() != source.path) {
                link.delete()
                Os.symlink(source.path, link.path)
            }
        }
        File(pythonUser, "lib/python3.14/site-packages").mkdirs()
        bin.mkdirs()
        val commands = manifest.getJSONObject("commands")
        for ((name, managedTarget) in mapOf(
            "codex" to "libtermove_codex.so",
            "codex-code-mode-host" to "libtermove_helper.so"
        )) {
            val link = File(bin, name)
            if (!commands.has(name)) {
                for (managedLink in listOf(link, File(packagePrefix, "bin/$name"))) {
                    val target = runCatching { Os.readlink(managedLink.path) }.getOrNull()
                    if (target?.substringAfterLast('/') == managedTarget) managedLink.delete()
                }
            }
        }
        for (name in commands.keys()) {
            val source = File(native, commands.getString(name))
            check(source.canExecute()) { "内嵌运行时文件缺失：$name" }
            val link = File(bin, name)
            val current = runCatching { Os.readlink(link.path) }.getOrNull()
            if (current != source.path) {
                check(!link.exists() || link.isFile) { "运行时命令路径冲突：$name" }
                link.delete()
                Os.symlink(source.path, link.path)
            }
        }
        // An APK covering install changes nativeLibraryDir. Refresh only the
        // managed interpreter links in the active optional-package generation.
        val packageBin = File(packagePrefix, "bin")
        if (packageBin.isDirectory) {
            for (name in commands.keys().asSequence().toList() + "sh") {
                val source = File(native, commands.getString(if (name == "sh") "bash" else name))
                val link = File(packageBin, name)
                if (runCatching { Os.readlink(link.path) }.getOrNull() != source.path) {
                    val next = File(packageBin, ".$name-next")
                    next.delete()
                    Os.symlink(source.path, next.path)
                    Os.rename(next.path, link.path)
                }
            }
        }
    }

    private fun installPython() {
        val staging = File(data, "python-staging")
        staging.deleteRecursively()
        staging.mkdirs()
        try {
            ZipInputStream(File(data, "python.zip").inputStream().buffered()).use { zip ->
                var entry = zip.nextEntry
                while (entry != null) {
                    val target = File(staging, entry.name)
                    require(target.canonicalPath.startsWith(staging.canonicalPath + "/"))
                    if (entry.isDirectory) target.mkdirs() else {
                        target.parentFile!!.mkdirs()
                        target.outputStream().use { zip.copyTo(it) }
                    }
                    zip.closeEntry()
                    entry = zip.nextEntry
                }
            }
            // Only replace APK-managed files. pip's HOME/.local is never touched.
            python.deleteRecursively()
            check(staging.renameTo(python)) { "无法安装 Python 标准库，请重试。" }
        } finally { staging.deleteRecursively() }
    }

    fun environment(): Map<String, String> = mapOf(
        "HOME" to home.canonicalPath, "TMPDIR" to tmp.path,
        "PATH" to "${bin.path}:${packagePrefix.path}/bin:${home.path}/.local/npm/bin:/system/bin", "SHELL" to File(bin, "bash").path,
        // Recheck cached commands after another shell uninstalls/resets packages.
        // Bash imports this option in interactive shells and child scripts alike.
        "BASHOPTS" to "checkhash",
        "LD_PRELOAD" to File(native, "libtermove_package_exec.so").path,
        "LD_LIBRARY_PATH" to "${native.path}:${packagePrefix.path}/lib",
        "TERMOVE_PACKAGES" to packages.path, "TERMOVE_PACKAGE_PREFIX" to packagePrefix.path,
        "TERMOVE_NATIVE" to native.path, "TERMOVE_RUNTIME_DATA" to data.path,
        "PYTHONPATH" to "${packagePrefix.path}/lib/python3.14/site-packages",
        "npm_config_registry" to "https://registry.npmmirror.com",
        "npm_config_prefix" to "${home.path}/.local/npm",
        "npm_config_cache" to "${home.path}/.cache/npm", "PREFIX" to prefix.path,
        "SSL_CERT_FILE" to File(data, "cert.pem").path,
        "CURL_CA_BUNDLE" to File(data, "cert.pem").path,
        "REQUESTS_CA_BUNDLE" to File(data, "cert.pem").path,
        "PIP_CERT" to File(data, "cert.pem").path,
        "PYTHONHOME" to python.path, "PYTHONUSERBASE" to pythonUser.path,
        "PYTHON_BASIC_REPL" to "1", "PYTHONUTF8" to "1",
        "PIP_DISABLE_PIP_VERSION_CHECK" to "1",
        "GIT_SSL_CAINFO" to File(data, "cert.pem").path,
        "OPENSSL_CONF" to "/dev/null", "GIT_EXEC_PATH" to bin.path,
        "GIT_TEMPLATE_DIR" to File(data, "git-template").path,
        "GIT_PAGER" to "cat", "PAGER" to "cat",
        "TERMINFO" to File(data, "terminfo").path,
        "TERM" to "xterm-256color", "COLORTERM" to "truecolor", "LANG" to "C.UTF-8",
        "ANDROID_ROOT" to "/system", "ANDROID_DATA" to "/data",
    ) + if (dev.termove.android.BuildConfig.BUNDLED_AGENTS) mapOf("CODEX_HOME" to config.path) else emptyMap()

    fun command(vararg args: String): ProcessBuilder {
        prepare()
        return ProcessBuilder(*args).directory(home).apply { environment().putAll(this@TermoveRuntime.environment()) }
    }

    fun installedPackages(): String = runCatching {
        val state = JSONObject(File(packagePrefix, ".termove-packages.json").readText())
        val roots = state.getJSONArray("roots")
        val versions = state.getJSONObject("packages")
        (0 until roots.length()).joinToString(" · ") { index ->
            val name = roots.getString(index)
            val label = when (name) { "openssh" -> "SSH (openssh)"; "python-numpy" -> "NumPy (python-numpy)"; else -> name }
            "$label ${versions.getString(name)}"
        }.ifBlank { "尚未安装软件包" }
    }.getOrDefault("尚未安装软件包")

    fun executable(name: String) = File(bin, name).path

    @Synchronized fun start(suggestionsOnly: Boolean = false, workingDirectory: File = home): Process {
        check(dev.termove.android.BuildConfig.BUNDLED_AGENTS) { "此版本不包含 Codex" }
        stop()
        val options = if (suggestionsOnly) listOf(
            "features.shell_tool=false", "features.code_mode=false", "features.code_mode_only=false",
            "features.apps=false", "features.plugins=false", "features.hooks=false",
            "features.multi_agent=false", "features.multi_agent_v2=false", "agents.enabled=false",
            "web_search=\"disabled\"", "tools.update_plan.enabled=false", "tools.experimental_request_user_input.enabled=false",
            "project_doc_max_bytes=0",
        ).flatMap { listOf("-c", it) } else emptyList()
        val builder = command(*(listOf(File(native, "libtermove_supervisor.so").path, executable("codex")) +
            options + listOf("app-server", "--listen", "stdio://")).toTypedArray())
        builder.directory(workingDirectory.canonicalFile.also { require(it.isDirectory) })
        if (suggestionsOnly) builder.directory(File(context.cacheDir, "command-suggestions").apply { mkdirs() })
        val started = builder.start()
        process = started
        return started
    }

    @Synchronized fun stop(): Thread? {
        val running = process ?: return null
        process = null
        running.destroy()
        return Thread {
            if (!running.waitFor(9, java.util.concurrent.TimeUnit.SECONDS)) {
                running.destroyForcibly()
                running.waitFor()
            }
        }.apply { start() }
    }
}
