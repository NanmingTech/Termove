package dev.termove.android.remote

import java.io.File
import java.util.UUID

data class RemoteConnection(
    val id: String = UUID.randomUUID().toString(), val name: String = "", val mode: String = "direct",
    val host: String = "", val user: String = "", val port: String = "22", val identity: String = "",
    val jumpHost: String = "", val jumpUser: String = "", val jumpPort: String = "22", val jumpIdentity: String = "",
    val group: String = "", val sessionId: String = "", val platform: String = "posix",
) : java.io.Serializable {
    val label get() = name.ifBlank { "$user@$host" }
    val endpoint get() = "$user@$host:$port"
    val choiceLabel get() = (if (name.isBlank()) endpoint else "$name · $endpoint") +
        (if (mode == "jump") " · 经 $jumpHost" else "")
    val pathLabel get() = when (mode) {
        "jump" -> "经 $jumpUser@$jumpHost:$jumpPort"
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
            require(host.matches(Regex("[a-zA-Z0-9][a-zA-Z0-9._:-]*")) || host.matches(Regex("\\[[a-fA-F0-9:]+]"))) { "请输入主机名或 IP，不包含空格或命令" }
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
        fun entry(alias: String, host: String, user: String, port: String, key: String) = buildString {
            append("Host $alias\n  HostName ${quote(host.removeSurrounding("[", "]"))}\n  User ${quote(user)}\n  Port $port\n")
            if (key.isNotBlank()) append("  IdentityFile ${quote(key)}\n  IdentitiesOnly yes\n")
        }
        return buildString {
            append(entry("termove-target", host, user, port, identity))
            if (mode == "jump") append("  ProxyJump termove-jump\n")
            if (mode == "jump") append(entry("termove-jump", jumpHost, jumpUser, jumpPort, jumpIdentity))
            append("Host *\n  StrictHostKeyChecking ask\n  UserKnownHostsFile ${quote(File(home, ".ssh/known_hosts").path)}\n")
            append("  ConnectTimeout 15\n  ServerAliveInterval 15\n  ServerAliveCountMax 3\n  ForwardAgent no\n  ExitOnForwardFailure yes\n")
        }
    }

    private fun windowsSsh(config: File, command: String): String {
        // Preserve one trusted PowerShell program across either Windows SSH default shell.
        val encoded = java.util.Base64.getEncoder().encodeToString(command.toByteArray(Charsets.UTF_16LE))
        return "exec ssh -F " + shellQuote(config.path) + " -tt termove-target powershell.exe -NoProfile -EncodedCommand " + encoded + "\n"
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
        return "exec ssh -F " + shellQuote(config.path) + " -tt termove-target " + shellQuote(command) + "\n"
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
            if [ -x "§HOME/.termove/bin/wsh" ]; then exec "§HOME/.termove/bin/wsh" session --protocol 1 $operation; fi
            if [ -x "§HOME/.termove/bin/termove-session" ]; then exec "§HOME/.termove/bin/termove-session" session --protocol 1 $operation; fi
            if [ -d "§HOME/.termbay" ] || [ -d "§HOME/.waddle" ]; then
                case "§(uname -s)-§(uname -m)" in
                    Linux-x86_64) exit 81 ;; Linux-aarch64) exit 82 ;;
                    Darwin-x86_64) exit 83 ;; Darwin-arm64) exit 84 ;;
                esac
            elif command -v wsh >/dev/null 2>&1; then exec wsh session --protocol 1 $operation; fi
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
        return """
            if ! command -v ssh >/dev/null 2>&1; then echo '请返回远程连接页，先安装 SSH 工具。'; exit 127; fi
            echo '首次连接请核对主机指纹；目标主机和跳板机分别验证。关闭此终端只断开连接。'
            $ssh -tt termove-target ${shellQuote(remote)}
            case §? in
                81) helper=linux-amd64 ;; 82) helper=linux-arm64 ;;
                83) helper=darwin-amd64 ;; 84) helper=darwin-arm64 ;;
                *) exit §? ;;
            esac
            echo '正在通过 SSH 更新目标主机的 Termove 会话组件。'
            $ssh -T termove-target ${shellQuote(install)} < "§TERMOVE_RUNTIME_DATA/session-helpers/§helper" || exit 1
            exec $ssh -tt termove-target ${shellQuote(remote)}
        """.trimIndent().replace('§', '$') + "\n"
    }

    companion object {
        val sessionIdPattern = Regex("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
        fun shellQuote(value: String) = "'" + value.replace("'", "'\\''") + "'"
    }
}
