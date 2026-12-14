package dev.termove.android.remote

import java.io.IOException
import java.net.URI
import java.net.URLDecoder
import java.util.concurrent.TimeUnit
import okhttp3.ConnectionSpec
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Request
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject

data class RelayAddress(val origin: String, val task: String = "") {
    companion object {
        fun origin(text: String): String {
            val raw = text.trim()
            val url = raw.toHttpUrlOrNull()
            val authorityPart = raw.substringAfter("://", "").substringBefore("/")
            require(
                url != null &&
                    raw.lowercase().startsWith("https://") &&
                    url.scheme == "https" &&
                    url.host.isNotBlank() &&
                    url.encodedUsername.isEmpty() &&
                    url.encodedPassword.isEmpty() &&
                    '@' !in authorityPart &&
                    '?' !in raw &&
                    '#' !in raw &&
                    url.encodedPath == "/" &&
                    url.encodedQuery == null &&
                    url.encodedFragment == null &&
                    url.port in 1..65535
            ) {
                "请输入个人中继的 HTTPS 地址，可包含端口"
            }
            return url.toString().removeSuffix("/")
        }

        fun parse(input: String): RelayAddress {
            require(input.length <= 2048) { "配对地址过长" }
            val uri = URI(input.trim())
            require(
                uri.scheme?.lowercase() == "termove" &&
                    uri.rawAuthority?.lowercase() == "relay" &&
                    uri.rawPath == "/v1" &&
                    uri.fragment == null
            ) {
                "请选择个人中继配对链接"
            }
            val fields = mutableMapOf<String, String>()
            for (pair in uri.rawQuery.orEmpty().split('&')) {
                val key = URLDecoder.decode(pair.substringBefore('='), "UTF-8")
                require('=' in pair && key in setOf("endpoint", "id") && key !in fields) {
                    "中继链接含有无效参数"
                }
                fields[key] = URLDecoder.decode(pair.substringAfter('='), "UTF-8")
            }
            val task = fields["id"].orEmpty().lowercase()
            require("id" !in fields || RemoteConnection.sessionIdPattern.matches(task)) { "无效任务标识" }
            return RelayAddress(origin(fields["endpoint"].orEmpty()), task)
        }
    }
}

data class RelayTask(
    val id: String,
    val name: String,
    val running: Boolean,
    val controller: String,
)

class RelayClient(
    address: String,
    credential: String,
    private val http: OkHttpClient = transport,
) {
    private val cleanCredential = credential.trim()
    val origin = RelayAddress.origin(address)

    init {
        require(credentialPattern.matches(cleanCredential)) { "请输入桌面为本设备生成的完整凭据" }
    }

    private fun request(path: String) =
        Request.Builder().url(origin + path).header("Authorization", "Bearer " + cleanCredential).build()

    private fun fetch(path: String): String =
        http.newCall(request(path)).execute().use { res ->
            if (res.code == 401) throw IOException("设备凭据无效或已撤销，请联系主机所有者")
            if (!res.isSuccessful) throw IOException("中继请求失败（HTTP " + res.code + "）")
            val source = requireNotNull(res.body).source()
            if (source.request(maxFrame + 1L)) throw IOException("中继响应过大")
            source.readUtf8()
        }

    fun git(id: String, body: JSONObject): JSONObject {
        require(RemoteConnection.sessionIdPattern.matches(id))
        val call = request("/v1/sessions/$id/git").newBuilder()
            .post(body.toString().toRequestBody("application/json".toMediaType())).build()
        return http.newCall(call).execute().use { res ->
            if (!res.isSuccessful) return@use JSONObject().put("error", if (res.code == 401) "auth" else "unavailable")
            val source = requireNotNull(res.body).source()
            require(!source.request(maxFrame + 1L))
            JSONObject(source.readUtf8())
        }
    }

    fun files(id: String = "", body: JSONObject): JSONObject {
        val path = if (id.isNotBlank()) {
            require(RemoteConnection.sessionIdPattern.matches(id))
            "/v1/sessions/$id/files"
        } else {
            "/v1/files"
        }
        val call = request(path).newBuilder()
            .post(body.toString().toRequestBody("application/json".toMediaType())).build()
        return http.newCall(call).execute().use { res ->
            if (!res.isSuccessful) {
                val errCode = when (res.code) {
                    401 -> "auth"
                    409 -> "confirm"
                    else -> "unavailable"
                }
                return@use JSONObject().put("error", errCode)
            }
            val source = requireNotNull(res.body).source()
            if (source.request(maxFilesFrame + 1L)) {
                return@use JSONObject().put("error", "size")
            }
            JSONObject(source.readUtf8())
        }
    }

    fun sessions(): List<RelayTask> {
        val raw = fetch("/v1/sessions")
        if (raw == "null") return emptyList()
        val a = JSONArray(raw)
        require(a.length() <= 64)
        return (0 until a.length()).map { i ->
            val o = a.getJSONObject(i)
            val id = o.getString("id")
            require(RemoteConnection.sessionIdPattern.matches(id))
            RelayTask(id, o.getString("name"), o.getBoolean("running"), o.optString("device"))
        }
    }

    fun preview(id: String): String {
        require(RemoteConnection.sessionIdPattern.matches(id))
        return JSONObject(fetch("/v1/sessions/" + id + "/preview")).getString("data")
    }

    fun attach(id: String, cols: Int, rows: Int, listener: WebSocketListener): WebSocket {
        require(RemoteConnection.sessionIdPattern.matches(id))
        // OkHttp upgrades an HTTPS request to WSS using the same verified server and TLS policy.
        return http.newWebSocket(
            request(
                "/v1/sessions/" +
                    id +
                    "/attach?takeover=true&cols=" +
                    cols.coerceIn(1, 320) +
                    "&rows=" +
                    rows.coerceIn(1, 160)
            ),
            listener,
        )
    }

    companion object {
        const val maxFrame = 4 * 1024 * 1024
        const val maxFilesFrame = 20 * 1024 * 1024
        val credentialPattern = Regex("[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\\.[0-9a-f]{64}")
        private val transport =
            OkHttpClient.Builder()
                .followRedirects(false)
                .followSslRedirects(false)
                .connectionSpecs(listOf(ConnectionSpec.RESTRICTED_TLS))
                .connectTimeout(8, TimeUnit.SECONDS)
                .readTimeout(12, TimeUnit.SECONDS)
                .pingInterval(15, TimeUnit.SECONDS)
                .build()
    }
}
