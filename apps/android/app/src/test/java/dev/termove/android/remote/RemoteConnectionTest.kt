package dev.termove.android.remote

import java.io.File
import org.junit.Assert.*
import org.junit.Test

class RemoteConnectionTest {
    private val endpoint = RemoteConnection(host = "target.example", user = "alice", identity = "/private/target key")

    @Test fun threePathsKeepAuthenticationAndHostVerificationSeparate() {
        for (mode in listOf("direct", "mac")) {
            val config = endpoint.copy(mode = mode).config(File("/private/home"))
            assertFalse(config.contains("ProxyJump"))
            assertTrue(config.contains("StrictHostKeyChecking ask"))
            assertTrue(config.contains("ForwardAgent no"))
        }
        val config = endpoint.copy(mode = "jump", jumpHost = "mac.tailnet.ts.net", jumpUser = "bob", jumpPort = "2222", jumpIdentity = "/private/mac key").config(File("/private/home"))
        assertTrue(config.contains("ProxyJump termove-jump"))
        assertTrue(config.contains("HostName \"mac.tailnet.ts.net\"\n  User \"bob\"\n  Port 2222"))
        assertTrue(config.contains("IdentityFile \"/private/target key\""))
        assertTrue(config.contains("IdentityFile \"/private/mac key\""))
    }

    @Test fun configurationCannotInjectSshOptionsOrShellCommands() {
        for (invalid in listOf(
            endpoint.copy(host = "-oProxyCommand=oops"), endpoint.copy(user = "alice\nProxyCommand oops"),
            endpoint.copy(port = "22\nProxyJump other"), endpoint.copy(identity = "key\nHost *"),
            endpoint.copy(mode = "jump", jumpHost = "mac", jumpUser = "bob", jumpPort = "65536"),
        )) assertThrows(IllegalArgumentException::class.java) { invalid.validate() }
        val script = endpoint.script(File("/private/a'\$(touch oops)"))
        assertTrue(script.contains("'/private/a'\\''\$(touch oops)'"))
        assertTrue(script.contains("session --protocol 1 menu"))
        assertFalse(script.contains("StrictHostKeyChecking=no"))
        assertTrue(endpoint.script(File("config"), true).contains("session --protocol 1 list"))
    }

    @Test fun ipv6AndSpacesInIdentityPathsArePreserved() {
        val config = endpoint.copy(host = "[2001:db8::1]", identity = "/private/a \"quoted\" key").config(File("/home/alice"))
        assertTrue(config.contains("HostName \"2001:db8::1\""))
        assertTrue(config.contains("IdentityFile \"/private/a \\\"quoted\\\" key\""))
    }
}
