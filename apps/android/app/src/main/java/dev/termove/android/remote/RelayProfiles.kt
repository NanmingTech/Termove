package dev.termove.android.remote

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class RelayProfiles(context: Context) {
    private val store = DeviceSecrets(context, "personal_relay_devices", "termove.personal-relay")
    fun addresses() = store.keys().filter { it.startsWith("https://") }.sorted()
    fun save(address: String, credential: String) {
        require(RelayClient.credentialPattern.matches(credential))
        store.save(RelayAddress.origin(address), credential)
    }
    fun read(address: String) = store.read(RelayAddress.origin(address))
    fun forget(address: String) = store.forget(RelayAddress.origin(address))
}

internal class DeviceSecrets(context: Context, namespace: String, private val alias: String) {
    private val prefs = context.getSharedPreferences(namespace, Context.MODE_PRIVATE)

    fun keys() = prefs.all.keys

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        return store.getKey(alias, null) as? SecretKey
            ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
                .apply {
                    init(
                        KeyGenParameterSpec.Builder(
                                alias,
                                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
                            )
                            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                            .build()
                    )
                }
                .generateKey()
    }

    fun save(origin: String, credential: String) {
        val aes = Cipher.getInstance("AES/GCM/NoPadding")
        aes.init(Cipher.ENCRYPT_MODE, key())
        aes.updateAAD(origin.toByteArray(Charsets.UTF_8))
        val value =
            Base64.encodeToString(aes.iv, Base64.NO_WRAP) +
                ":" +
                Base64.encodeToString(
                    aes.doFinal(credential.toByteArray(Charsets.UTF_8)),
                    Base64.NO_WRAP,
                )
        check(prefs.edit().putString(origin, value).commit()) { "无法保存设备凭据" }
    }

    fun read(origin: String): String? {
        val value = prefs.getString(origin, null) ?: return null
        val parts = value.split(':')
        if (parts.size != 2) return null
        return runCatching {
            val aes = Cipher.getInstance("AES/GCM/NoPadding")
            aes.init(
                Cipher.DECRYPT_MODE,
                key(),
                GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)),
            )
            aes.updateAAD(origin.toByteArray(Charsets.UTF_8))
            aes.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)).toString(Charsets.UTF_8)
        }.getOrNull()
    }

    fun forget(address: String) {
        check(prefs.edit().remove(address).commit()) { "无法移除设备凭据" }
    }
}
