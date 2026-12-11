package dev.termove.android.remote

import java.security.SecureRandom
import java.text.Normalizer
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec
import org.json.JSONArray
import org.json.JSONObject

object HostArchive {
    const val maxBytes = 512 * 1024

    private fun cipher(mode: Int, password: String, salt: ByteArray, iv: ByteArray): Cipher {
        require(password.isNotEmpty() && password.length <= 1024 && salt.size == 16 && iv.size == 12) { "无效的加密备份" }
        val chars = Normalizer.normalize(password, Normalizer.Form.NFC).toCharArray()
        val spec = PBEKeySpec(chars, salt, 600000, 256)
        chars.fill(' ')
        val raw = try { SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded } finally { spec.clearPassword() }
        return try { Cipher.getInstance("AES/GCM/NoPadding").apply { init(mode, SecretKeySpec(raw, "AES"), GCMParameterSpec(128, iv)) } }
        finally { raw.fill(0) }
    }
    fun encrypt(hosts: List<RemoteConnection>, password: String): String {
        require(hosts.size in 1..100 && password.length >= 12) { "请选择主机，并使用至少 12 个字符的口令" }
        val array = JSONArray()
        hosts.forEach { host -> array.put(JSONObject().put("name", host.name).put("group", host.group).put("mode", host.mode).put("link", SessionLink.encode(host))) }
        val random = SecureRandom()
        val salt = ByteArray(16).also(random::nextBytes)
        val iv = ByteArray(12).also(random::nextBytes)
        val data = cipher(Cipher.ENCRYPT_MODE, password, salt, iv).doFinal(array.toString().toByteArray(Charsets.UTF_8))
        val b64 = Base64.getEncoder()
        return JSONObject().put("format","termove-hosts-v1").put("salt",b64.encodeToString(salt))
            .put("iv",b64.encodeToString(iv)).put("data",b64.encodeToString(data)).toString()
    }
    fun decrypt(content: String, password: String): List<RemoteConnection> {
        require(content.length <= maxBytes) { "备份文件过大" }
        val file = JSONObject(content)
        require(file.getString("format") == "termove-hosts-v1") { "请选择 Termove 主机加密备份" }
        val b64 = Base64.getDecoder()
        val plain = try {
            cipher(Cipher.DECRYPT_MODE, password, b64.decode(file.getString("salt")), b64.decode(file.getString("iv"))).doFinal(b64.decode(file.getString("data")))
        } catch (e: java.security.GeneralSecurityException) { throw IllegalArgumentException("口令错误或备份已损坏", e) }
        val array = JSONArray(plain.toString(Charsets.UTF_8))
        require(array.length() in 1..100) { "无效的主机数量" }
        return (0 until array.length()).map { i ->
            val o = array.getJSONObject(i)
            val connection = SessionLink.parse(o.getString("link"))
            connection.copy(name=o.getString("name"), group=o.getString("group"), mode=if (o.optString("mode") == "mac" && connection.mode == "direct") "mac" else connection.mode).also { it.validate() }
        }
    }
}
