package dev.termove.android.remote

import java.io.File
import java.util.UUID

data class RemoteConnection(
    val id: String = UUID.randomUUID().toString(), val name: String = "", val mode: String = "direct",
    val host: String = "", val user: String = "", val port: String = "22", val identity: String = "",
    val jumpHost: String = "", val jumpUser: String = "", val jumpPort: String = "22", val jumpIdentity: String = "",
    val group: String = "", val sessionId: String = "", val platform: String = "posix",
) : java.io.Serializable {
    private fun bracketHost(value: String) = if (':' in value && !value.startsWith("[")) "[$value]" else value

    val label get() = name.ifBlank { "$user@${bracketHost(host)}" }
    val endpoint get() = "$user@${bracketHost(host)}:$port"
    val choiceLabel get() = (if (name.isBlank()) endpoint else "$name · $endpoint") +
        (if (mode == "jump") " · 经 ${bracketHost(jumpHost)}" else "")
    val pathLabel get() = when (mode) {
        "jump" -> "经 $jumpUser@${bracketHost(jumpHost)}:$jumpPort"
        "mac" -> "Mac 本机任务"
        else -> "直接连接"
    }

    fun withTarget(source: RemoteConnection) = copy(host = source.host, user = source.user, port = source.port, identity = source.identity, platform = source.platform)
    fun withJump(source: RemoteConnection): RemoteConnection {
        require(source.mode != "jump") { "请选择能直接访问的跳板机" }
        return copy(jumpHost = source.host, jumpUser = source.user, jumpPort = source.port, jumpIdentity = source.identity)
    }

    fun validate() {
        require(id.matches(Regex("[a-f0-9-]{36}"))) { "连接标识无效" }
        require(mode in setOf("direct", "jump", "mac")) { "连接方式无效" }
        require(platform in setOf("posix", "windows")) { "目标系统无效" }
        require(sessionId.isEmpty() || sessionIdPattern.matches(sessionId)) { "无效的会话标识" }
        require(group.length <= 64 && group.none { it < ' ' }) { "分组名称无效" }
        fun endpoint(host: String, user: String, port: String) {
            require(isValidHost(host)) { "请输入主机名或 IP，不包含空格、端口或命令" }
            require(user.matches(Regex("[a-zA-Z0-9_][a-zA-Z0-9_.@-]*"))) { "请输入有效的 SSH 用户名" }
            require(port.matches(Regex("[0-9]+")) && port.toIntOrNull() in 1..65535) { "端口应为 1–65535" }
        }
        endpoint(host, user, port)
        if (mode == "jump") endpoint(jumpHost, jumpUser, jumpPort)
        for (path in listOf(identity, jumpIdentity)) require(path.none { it < ' ' || it == '\u007f' }) { "密钥路径包含无效字符" }
        require(name.length <= 100 && name.none { it < ' ' }) { "连接名称过长或包含无效字符" }
    }

    fun config(home: File): String {
        validate()
        fun quote(value: String) = "\"" + value.replace("\\", "\\\\").replace("\"", "\\\"") + "\""
        fun resolveKeyPath(raw: String): String {
            val trimmed = raw.trim()
            return when {
                trimmed == "~" -> home.path
                trimmed.startsWith("~/") -> File(home, trimmed.removePrefix("~/")).path
                else -> trimmed
            }
        }
        fun entry(alias: String, host: String, user: String, port: String, key: String) = buildString {
            append("Host $alias\n  HostName ${quote(host.removeSurrounding("[", "]"))}\n  User ${quote(user)}\n  Port $port\n")
            if (key.isNotBlank()) {
                append("  IdentityFile ${quote(resolveKeyPath(key))}\n  IdentitiesOnly yes\n")
            } else {
                for (defaultKey in listOf("id_ed25519", "id_ecdsa", "id_rsa")) {
                    append("  IdentityFile ${quote(File(home, ".ssh/$defaultKey").path)}\n")
                }
            }
        }
        return buildString {
            append(entry("termove-target", host, user, port, identity))
            if (mode == "jump") append("  ProxyJump termove-jump\n")
            if (mode == "jump") append(entry("termove-jump", jumpHost, jumpUser, jumpPort, jumpIdentity))
            append("Host *\n  StrictHostKeyChecking ask\n  UserKnownHostsFile ${quote(File(home, ".ssh/known_hosts").path)}\n")
            append("  ConnectTimeout 15\n  ServerAliveInterval 15\n  ServerAliveCountMax 3\n  ForwardAgent no\n  ExitOnForwardFailure yes\n")
        }
    }

    private fun posixRemoteCommand(script: String): String = "/bin/sh -c " + shellQuote(script)

    private fun windowsSsh(config: File, command: String, interactive: Boolean = true, batchMode: Boolean = false): String {
        // Preserve one trusted PowerShell program across either Windows SSH default shell.
        val encoded = java.util.Base64.getEncoder().encodeToString(command.toByteArray(Charsets.UTF_16LE))
        val ttyFlag = if (interactive) "-tt" else "-T"
        val batchFlag = if (batchMode) "-o BatchMode=yes " else ""
        return "exec ssh -F " + shellQuote(config.path) + " " + batchFlag + ttyFlag + " termove-target powershell.exe -NoProfile -EncodedCommand " + encoded + "\n"
    }

    private fun buildHelperOperationScript(config: File, operation: String, interactive: Boolean, batchMode: Boolean): String {
        validate()
        if (platform == "windows") {
            val command = """
                §paths = @((Join-Path §HOME '.termove/bin/wsh.exe'), (Join-Path §env:LOCALAPPDATA 'termove/Data/bin/wsh.exe'), (Join-Path §env:LOCALAPPDATA 'termove-dev/Data/bin/wsh.exe'))
                foreach (§path in §paths) { if (Test-Path -LiteralPath §path -PathType Leaf) { & §path session --protocol 1 $operation; exit §LASTEXITCODE } }
                §helper = Get-Command -CommandType Application -Name termove-session.exe,wsh.exe -ErrorAction SilentlyContinue | Select-Object -First 1
                if (§helper) { & §helper.Source session --protocol 1 $operation; exit §LASTEXITCODE }
                Write-Error 'Start Termove on this Windows host first, or install termove-session.exe on PATH.'; exit 127
            """.trimIndent().replace('§', '$')
            return windowsSsh(config, command, interactive = interactive, batchMode = batchMode)
        }
        val remote = """
            for candidate in \
                "§HOME/.termove/bin/termove-session" \
                "§HOME/.termove/bin/wsh" \
                "§HOME/Library/Application Support/termove/bin/wsh" \
                "§HOME/Library/Application Support/termove-dev/bin/wsh" \
                "§{XDG_DATA_HOME:-§HOME/.local/share}/termove/bin/wsh" \
                "§{XDG_DATA_HOME:-§HOME/.local/share}/termove-dev/bin/wsh" \
                "§(command -v termove-session 2>/dev/null || true)" \
                "§(command -v wsh 2>/dev/null || true)"; do
                if [ -n "§candidate" ] && [ -x "§candidate" ] && "§candidate" session --help >/dev/null 2>&1; then
                    exec "§candidate" session --protocol 1 $operation
                fi
            done
            echo 'Termove session helper not found on host.' >&2
            exit 127
        """.trimIndent().replace('§', '$')
        val ttyFlag = if (interactive) "-tt" else "-T"
        val batchFlag = if (batchMode) "-o BatchMode=yes " else ""
        return "exec ssh -F " + shellQuote(config.path) + " " + batchFlag + ttyFlag + " termove-target " + shellQuote(posixRemoteCommand(remote)) + "\n"
    }

    fun sessionListScript(config: File): String =
        buildHelperOperationScript(config, "list", interactive = false, batchMode = true)

    fun sessionHistoryScript(config: File, targetSessionId: String): String {
        require(sessionIdPattern.matches(targetSessionId)) { "无效的会话标识" }
        return buildHelperOperationScript(config, "history $targetSessionId", interactive = false, batchMode = true)
    }

    fun sessionEndScript(config: File, targetSessionId: String): String {
        require(sessionIdPattern.matches(targetSessionId)) { "无效的会话标识" }
        return buildHelperOperationScript(config, "end $targetSessionId", interactive = false, batchMode = true)
    }

    fun sessionNewScript(config: File, sessionName: String = "Shell"): String {
        val safeName = sessionName.trim().ifEmpty { "Shell" }.take(64)
        require(safeName.none { it < ' ' || it == '\'' || it == '"' || it == '`' || it == '$' || it == '\\' || it == ';' }) {
            "会话名称包含不支持的字符"
        }
        val op = if (platform == "windows") "new --name '$safeName'" else "new --name " + shellQuote(safeName)
        return buildHelperOperationScript(config, op, interactive = false, batchMode = true)
    }

    fun sessionAttachScript(config: File, targetSessionId: String, takeover: Boolean = true): String {
        require(sessionIdPattern.matches(targetSessionId)) { "无效的会话标识" }
        val flags = if (takeover) "--takeover --device Android" else "--device Android"
        return buildHelperOperationScript(config, "attach $targetSessionId $flags", interactive = true, batchMode = false)
    }

    fun codexHistory(config: File): String {
        validate()
        if (platform == "windows") return windowsSsh(config, """
            §cli = Get-Command -CommandType Application -Name codex.cmd,codex.exe -ErrorAction SilentlyContinue | Select-Object -First 1
            if (!§cli) { Write-Error 'Install Codex CLI for this Windows account first.'; exit 127 }
            & §cli.Source resume --all; exit §LASTEXITCODE
        """.trimIndent().replace('§', '$'))
        val command = """
            PATH="§HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:§PATH"; export PATH
            if command -v codex >/dev/null 2>&1; then exec codex resume --all; fi
            echo '请先为这台主机的 SSH 账号安装 Codex CLI，然后再打开对话。'; exit 127
        """.trimIndent().replace('§', '$')
        return "exec ssh -F " + shellQuote(config.path) + " -tt termove-target " + shellQuote(posixRemoteCommand(command)) + "\n"
    }

    fun script(config: File, testOnly: Boolean = false): String {
        validate()
        val operation = if (testOnly) "list" else if (sessionId.isNotEmpty()) "preview $sessionId --device Android" else "menu"
        if (platform == "windows") {
            val command = """
                §paths = @((Join-Path §HOME '.termove/bin/wsh.exe'), (Join-Path §env:LOCALAPPDATA 'termove/Data/bin/wsh.exe'), (Join-Path §env:LOCALAPPDATA 'termove-dev/Data/bin/wsh.exe'))
                foreach (§path in §paths) { if (Test-Path -LiteralPath §path -PathType Leaf) { & §path session --protocol 1 $operation; exit §LASTEXITCODE } }
                §helper = Get-Command -CommandType Application -Name termove-session.exe,wsh.exe -ErrorAction SilentlyContinue | Select-Object -First 1
                if (§helper) { & §helper.Source session --protocol 1 $operation; exit §LASTEXITCODE }
                Write-Error 'Start Termove on this Windows host first, or install termove-session.exe on PATH.'; exit 127
            """.trimIndent().replace('§', '$')
            return windowsSsh(config, command)
        }
        val remote = """
            for candidate in \
                "§HOME/.termove/bin/termove-session" \
                "§HOME/.termove/bin/wsh" \
                "§HOME/Library/Application Support/termove/bin/wsh" \
                "§HOME/Library/Application Support/termove-dev/bin/wsh" \
                "§{XDG_DATA_HOME:-§HOME/.local/share}/termove/bin/wsh" \
                "§{XDG_DATA_HOME:-§HOME/.local/share}/termove-dev/bin/wsh" \
                "§(command -v termove-session 2>/dev/null || true)" \
                "§(command -v wsh 2>/dev/null || true)"; do
                if [ -n "§candidate" ] && [ -x "§candidate" ] && "§candidate" session --help >/dev/null 2>&1; then
                    exec "§candidate" session --protocol 1 $operation
                fi
            done
            case "§(uname -s)-§(uname -m)" in
                Linux-x86_64|Linux-amd64) exit 81 ;;
                Linux-aarch64|Linux-arm64) exit 82 ;;
                Darwin-x86_64) exit 83 ;;
                Darwin-arm64) exit 84 ;;
            esac
            echo '请先在目标主机安装新版 Termove helper：用桌面 Termove SSH 连接一次；Mac 本机请先启动桌面 Termove。'
            exit 127
        """.trimIndent().replace('§', '$')
        val install = """
            set -e
            umask 077
            dir="§HOME/.termove/bin"
            mkdir -p "§dir"
            tmp=§(mktemp "§dir/.session-XXXXXXXX")
            trap 'rm -f "§tmp"' EXIT
            cat > "§tmp"
            chmod 700 "§tmp"
            mv -f "§tmp" "§dir/termove-session"
        """.trimIndent().replace('§', '$')
        val ssh = "ssh -F " + shellQuote(config.path)
        val remoteCmd = shellQuote(posixRemoteCommand(remote))
        val installCmd = shellQuote(posixRemoteCommand(install))
        return """
            if ! command -v ssh >/dev/null 2>&1; then echo '请返回远程连接页，先安装 SSH 工具。'; exit 127; fi
            echo '首次连接请核对主机指纹；目标主机和跳板机分别验证。关闭此终端只断开连接。'
            $ssh -tt termove-target $remoteCmd
            case §? in
                81) helper=linux-amd64 ;; 82) helper=linux-arm64 ;;
                83) helper=darwin-amd64 ;; 84) helper=darwin-arm64 ;;
                *) exit §? ;;
            esac
            echo '正在通过 SSH 更新目标主机的 Termove 会话组件。'
            $ssh -T termove-target $installCmd < "§TERMOVE_RUNTIME_DATA/session-helpers/§helper" || exit 1
            exec $ssh -tt termove-target $remoteCmd
        """.trimIndent().replace('§', '$') + "\n"
    }

    companion object {
        val sessionIdPattern = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
        fun isValidHost(value: String): Boolean {
            if (value.isEmpty() || value != value.trim()) return false
            if (value.matches(Regex("[a-zA-Z0-9_][a-zA-Z0-9._-]{0,252}"))) return true
            val inner = if (value.startsWith("[") && value.endsWith("]")) value.substring(1, value.length - 1) else value
            if (inner.isEmpty() || !inner.matches(Regex("[a-fA-F0-9:.]+")) || inner.contains(":::")) return false
            return inner.count { it == ':' } in 2..7
        }
        fun shellQuote(value: String) = "'" + value.replace("'", "'\\''") + "'"
    }
}
