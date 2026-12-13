package dev.termove.android.remote

/** Keep the token scoped to one target. Verify a replacement before overwriting
 * an existing login, and erase locally even when that target is offline. */
internal class GitAccount(
    private val read: () -> String?,
    private val save: (String) -> Unit,
    private val forget: () -> Unit,
) {
    suspend fun <T> request(op: String, input: String?, empty: T, successful: (T) -> Boolean,
                    send: suspend (String, String?) -> T): T {
        if (op == "forget") {
            forget()
            return empty
        }
        if (op == "connect") {
            require(!input.isNullOrBlank())
            val result = send("account", input)
            if (successful(result)) save(input)
            return result
        }
        val token = if (op in authenticated) read() else null
        return send(op, token)
    }

    companion object {
        private val authenticated = setOf("account","repos","owners","clone","publish","publishbranch","fetch","push","pull","sync")
    }
}
