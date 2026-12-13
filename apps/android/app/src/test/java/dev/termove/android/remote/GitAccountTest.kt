package dev.termove.android.remote

import kotlinx.coroutines.runBlocking
import java.util.UUID
import org.junit.Assert.*
import org.junit.Test

class GitAccountTest {
    @Test fun failedReplacementPreservesLoginAndOfflineClearNeedsNoTransport() = runBlocking {
        var saved: String? = null
        val account = GitAccount({ saved }, { saved = it }, { saved = null })
        val sample = UUID.randomUUID().toString()
        suspend fun action(op: String, input: String? = null, accepted: Boolean = true): Boolean =
            account.request(op,input,true,{ it }) { request, token ->
                when(op) {
                    "connect" -> { assertEquals("account",request); assertEquals(input,token) }
                    "push", "publish", "sync" -> assertEquals(sample,token)
                    "forget" -> fail("Offline removal contacted the host")
                    else -> assertNull(token)
                }
                accepted
            }
        assertTrue(action("connect", sample))
        assertFalse(action("connect", UUID.randomUUID().toString(), false))
        assertEquals(sample,saved)
        listOf("status","diff","commit","push","publish","sync","forget").forEach { assertTrue(action(it)) }
        assertNull(saved)
    }
}
