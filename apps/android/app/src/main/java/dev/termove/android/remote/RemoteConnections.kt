package dev.termove.android.remote

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

class RemoteConnections(context: Context, private val home: File) {
    private val root = File(context.filesDir, "remote-connections").apply { mkdirs() }
    private val index = File(root, "connections.json")

    fun load(): List<RemoteConnection> = runCatching {
        val array = JSONArray(index.readText())
        (0 until array.length()).map { i ->
            val o = array.getJSONObject(i)
            RemoteConnection(o.getString("id"), o.optString("name"), o.optString("mode", "direct"), o.optString("host"), o.optString("user"),
                o.optString("port", "22"), o.optString("identity"), o.optString("jumpHost"), o.optString("jumpUser"), o.optString("jumpPort", "22"), o.optString("jumpIdentity"),
                o.optString("group"), o.optString("sessionId"), o.optString("platform", "posix"))
        }
    }.getOrDefault(emptyList())

    fun save(connection: RemoteConnection) {
        connection.validate()
        val items = load().filter { it.id != connection.id } + connection
        check(items.size <= 100) { "最多保存 100 个连接" }
        write(items)
    }

    fun delete(connection: RemoteConnection) {
        write(load().filter { it.id != connection.id })
        File(root, "${connection.id}.ssh").delete()
    }

    private fun write(items: List<RemoteConnection>) {
        val array = JSONArray()
        for (c in items) array.put(JSONObject().apply {
            put("id", c.id); put("name", c.name); put("mode", c.mode); put("host", c.host); put("user", c.user); put("port", c.port)
            put("identity", c.identity); put("jumpHost", c.jumpHost); put("jumpUser", c.jumpUser); put("jumpPort", c.jumpPort); put("jumpIdentity", c.jumpIdentity)
            put("group", c.group); put("sessionId", c.sessionId); put("platform", c.platform)
        })
        val temp = File(root, "connections.next")
        temp.writeText(array.toString())
        check(temp.renameTo(index)) { "无法保存连接" }
    }

    fun prepare(connection: RemoteConnection): File {
        val ssh = File(home, ".ssh").apply { mkdirs(); setReadable(false, false); setReadable(true, true); setWritable(false, false); setWritable(true, true); setExecutable(false, false); setExecutable(true, true) }
        check(ssh.isDirectory) { "无法创建 SSH 配置目录" }
        return File(root, "${connection.id}.ssh").apply { writeText(connection.config(home)) }
    }
}
