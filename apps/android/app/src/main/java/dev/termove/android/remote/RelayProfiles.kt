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
    private val prefs = context.getSharedPreferences("personal_relay_devices", Context.MODE_PRIVATE)
    private val alias = "termove.personal-relay"

    fun addresses() = prefs.all.keys.filter { it.startsWith("https://") }.sorted()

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

    fun save(address: String, credential: String) {
        val origin = RelayAddress.origin(address)
        require(RelayClient.credentialPattern.matches(credential))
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

    fun read(address: String): String? {
        val origin = RelayAddress.origin(address)
        val value = prefs.getString(origin, null) ?: return null
        val parts = value.split(':')
        val aes = Cipher.getInstance("AES/GCM/NoPadding")
        aes.init(
            Cipher.DECRYPT_MODE,
            key(),
            GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)),
        )
        aes.updateAAD(origin.toByteArray(Charsets.UTF_8))
        return aes.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)).toString(Charsets.UTF_8)
    }

    fun forget(address: String) {
        check(prefs.edit().remove(RelayAddress.origin(address)).commit()) { "无法移除设备凭据" }
    }
}
