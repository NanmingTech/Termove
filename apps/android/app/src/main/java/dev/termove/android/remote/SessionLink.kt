package dev.termove.android.remote

import java.net.URI
import java.net.URLDecoder
import java.net.URLEncoder

object SessionLink {
    private val allowed = setOf("host", "user", "port", "id", "jumpHost", "jumpUser", "jumpPort", "platform")
    private fun decode(raw: String) = URLDecoder.decode(raw, "UTF-8")

    fun parse(input: String): RemoteConnection {
        require(input.length <= 2048) { "连接链接太长" }
        val uri = URI(input.trim())
        require(uri.scheme?.lowercase() == "termove" && uri.rawAuthority?.lowercase() == "session" && uri.rawPath == "/v1" && uri.fragment == null) { "请选择 Termove 会话链接" }
        val values = mutableMapOf<String, String>()
        for (pair in uri.rawQuery.orEmpty().split('&')) {
            val key = decode(pair.substringBefore('='))
            require(key in allowed && key !in values && '=' in pair) { "无效的连接参数" }
            values[key] = decode(pair.substringAfter('='))
        }
        require("jumpHost" in values || ("jumpUser" !in values && "jumpPort" !in values)) { "缺少跳板主机" }
        val session = values["id"]?.lowercase()
        require(session == null || RemoteConnection.sessionIdPattern.matches(session)) { "无效的会话标识" }
        return RemoteConnection(host = values["host"].orEmpty(), user = values["user"].orEmpty(), port = values["port"] ?: "22",
            mode = if ("jumpHost" in values) "jump" else "direct", jumpHost = values["jumpHost"].orEmpty(),
            jumpUser = values["jumpUser"].orEmpty(), jumpPort = values["jumpPort"] ?: "22", sessionId = session.orEmpty(), platform = values["platform"] ?: "posix")
            .also { it.validate() }
    }

    fun encode(c: RemoteConnection): String {
        c.validate()
        val values = linkedMapOf("host" to c.host, "user" to c.user, "port" to c.port)
        if (c.platform == "windows") values["platform"] = c.platform
        if (c.sessionId.isNotEmpty()) values["id"] = c.sessionId
        if (c.mode == "jump") values.putAll(mapOf("jumpHost" to c.jumpHost, "jumpUser" to c.jumpUser, "jumpPort" to c.jumpPort))
        return "termove://session/v1?" + values.entries.joinToString("&") { (key, value) -> key + "=" + URLEncoder.encode(value, "UTF-8") }
    }
}
