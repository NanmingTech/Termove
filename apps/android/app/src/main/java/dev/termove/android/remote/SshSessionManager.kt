package dev.termove.android.remote

import dev.termove.android.terminal.TermoveRuntime
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.TimeUnit

data class SshSessionInfo(
    val id: String,
    val name: String,
    val running: Boolean,
    val claimed: Boolean,
    val device: String,
) {
    fun controllerLabel(isEn: Boolean): String {
        val cleaned = device.trim()
        val isPlaceholder = cleaned.isEmpty() || cleaned.equals("unknown", ignoreCase = true)
        return when {
            !running -> if (isEn) "Ended" else "已结束"
            !claimed && isPlaceholder -> if (isEn) "No active controller" else "当前无控制设备"
            isPlaceholder -> if (isEn) "Another device (name unavailable)" else "其他设备（未提供名称）"
            else -> cleaned
        }
    }
}

object SshSessionManager {
    private const val TIMEOUT_SECONDS = 15L

    fun parseSessionListJson(raw: String): Result<List<SshSessionInfo>> = runCatching {
        val trimmed = raw.trim()
        require(trimmed.startsWith("[")) { "Unexpected session list response" }
        val array = JSONArray(trimmed)
        buildList(array.length()) {
            for (i in 0 until array.length()) {
                val obj = array.getJSONObject(i)
                val id = obj.optString("id", "").trim()
                require(RemoteConnection.sessionIdPattern.matches(id)) { "Invalid session id in response" }
                add(
                    SshSessionInfo(
                        id = id,
                        name = obj.optString("name", "").ifBlank { "Shell" },
                        running = obj.optBoolean("running", true),
                        claimed = obj.optBoolean("claimed", false),
                        device = obj.optString("device", ""),
                    )
                )
            }
        }
    }

    fun parseSingleSessionJson(raw: String): Result<SshSessionInfo> = runCatching {
        val trimmed = raw.trim()
        require(trimmed.startsWith("{")) { "Unexpected session response" }
        val obj = JSONObject(trimmed)
        val id = obj.optString("id", "").trim()
        require(RemoteConnection.sessionIdPattern.matches(id)) { "Invalid session id in response" }
        SshSessionInfo(
            id = id,
            name = obj.optString("name", "").ifBlank { "Shell" },
            running = obj.optBoolean("running", true),
            claimed = obj.optBoolean("claimed", false),
            device = obj.optString("device", ""),
        )
    }

    private data class ExecOutput(val exitCode: Int, val stdout: String, val stderr: String)

    private suspend fun execScript(runtime: TermoveRuntime, script: String): Result<ExecOutput> = withContext(Dispatchers.IO) {
        runCatching {
            val command = "command -v ssh >/dev/null 2>&1 || { echo 'SSH_NOT_INSTALLED' >&2; exit 127; }\n$script"
            val pb = ProcessBuilder(runtime.executable("bash"), "--noprofile", "--norc", "-c", command)
            pb.directory(runtime.home)
            pb.environment().putAll(runtime.environment())
            val proc = pb.start()
            val outFuture = java.util.concurrent.Executors.newSingleThreadExecutor()
            val errFuture = java.util.concurrent.Executors.newSingleThreadExecutor()
            try {
                val stdoutTask = outFuture.submit<String> { proc.inputStream.bufferedReader().readText() }
                val stderrTask = errFuture.submit<String> { proc.errorStream.bufferedReader().readText() }
                val finished = proc.waitFor(TIMEOUT_SECONDS, TimeUnit.SECONDS)
                if (!finished) {
                    proc.destroyForcibly()
                    error("SSH session command timed out after ${TIMEOUT_SECONDS}s")
                }
                ExecOutput(proc.exitValue(), stdoutTask.get(2, TimeUnit.SECONDS), stderrTask.get(2, TimeUnit.SECONDS))
            } finally {
                outFuture.shutdownNow()
                errFuture.shutdownNow()
            }
        }
    }

    private fun friendlyError(out: ExecOutput, isEn: Boolean): String {
        val err = out.stderr.trim()
        return when {
            err.contains("SSH_NOT_INSTALLED") ->
                if (isEn) "Install SSH tools first from Connection help."
                else "请先在连接帮助中安装 SSH 工具。"
            err.contains("Host key verification failed", ignoreCase = true) ->
                if (isEn) "Host fingerprint is not trusted yet. Open interactive SSH once to verify the fingerprint."
                else "主机指纹尚未信任，请先打开一次交互式 SSH 终端核对主机指纹。"
            err.contains("Permission denied", ignoreCase = true) || out.exitCode == 255 ->
                if (isEn) "Non-interactive SSH auth failed (password or passphrase required, or host unreachable). Use interactive SSH or configure an SSH key."
                else "免交互 SSH 认证失败（可能需要输入密码/口令，或主机不可达）。请改用交互式 SSH 终端或配置 SSH 密钥。"
            out.exitCode == 127 ->
                if (isEn) "Termove session helper was not found on the host. Connect once via interactive SSH to install it."
                else "主机尚未安装 Termove 会话组件，请先通过交互式 SSH 连接一次完成安装。"
            err.isNotEmpty() -> err.take(300)
            else -> if (isEn) "SSH session operation failed (exit ${out.exitCode})." else "SSH 会话操作失败（退出码 ${out.exitCode}）。"
        }
    }

    suspend fun listSessions(runtime: TermoveRuntime, connection: RemoteConnection, config: File, isEn: Boolean): Result<List<SshSessionInfo>> {
        val script = runCatching { connection.sessionListScript(config) }.getOrElse { return Result.failure(it) }
        val exec = execScript(runtime, script).getOrElse { return Result.failure(it) }
        if (exec.exitCode != 0) return Result.failure(IllegalStateException(friendlyError(exec, isEn)))
        return parseSessionListJson(exec.stdout)
    }

    suspend fun fetchHistory(runtime: TermoveRuntime, connection: RemoteConnection, config: File, sessionId: String, isEn: Boolean): Result<String> {
        val script = runCatching { connection.sessionHistoryScript(config, sessionId) }.getOrElse { return Result.failure(it) }
        val exec = execScript(runtime, script).getOrElse { return Result.failure(it) }
        if (exec.exitCode != 0) return Result.failure(IllegalStateException(friendlyError(exec, isEn)))
        return Result.success(exec.stdout)
    }

    suspend fun endSession(runtime: TermoveRuntime, connection: RemoteConnection, config: File, sessionId: String, isEn: Boolean): Result<SshSessionInfo> {
        val script = runCatching { connection.sessionEndScript(config, sessionId) }.getOrElse { return Result.failure(it) }
        val exec = execScript(runtime, script).getOrElse { return Result.failure(it) }
        if (exec.exitCode != 0) return Result.failure(IllegalStateException(friendlyError(exec, isEn)))
        return parseSingleSessionJson(exec.stdout)
    }

    suspend fun createSession(runtime: TermoveRuntime, connection: RemoteConnection, config: File, name: String, isEn: Boolean): Result<SshSessionInfo> {
        val script = runCatching { connection.sessionNewScript(config, name) }.getOrElse { return Result.failure(it) }
        val exec = execScript(runtime, script).getOrElse { return Result.failure(it) }
        if (exec.exitCode != 0) return Result.failure(IllegalStateException(friendlyError(exec, isEn)))
        return parseSingleSessionJson(exec.stdout)
    }
}
