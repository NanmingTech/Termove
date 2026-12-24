package dev.termove.android.remote

import dev.termove.android.ui.sanitizeRelayPasteFallback
import dev.termove.android.ui.shouldPreviewRelayImeText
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

    @Test fun linksShareOnlyPublicEndpointsAndAnOptionalTask() {
        val id = "e6f2cce8-cf10-4cb5-9cfb-8f29f12251e7"
        val original = endpoint.copy(mode = "jump", jumpHost = "bridge.example", jumpUser = "bob", jumpIdentity = "/private/jump", sessionId = id)
        val encoded = SessionLink.encode(original)
        assertFalse(encoded.contains("private"))
        val restored = SessionLink.parse(encoded)
        assertEquals(id, restored.sessionId)
        assertEquals("bridge.example", restored.jumpHost)
        assertEquals("", restored.identity)
        assertTrue(restored.script(File("config")).contains("preview " + id))
        for (field in listOf("identity=key", "id=wrong", "host=duplicate", "command=oops")) {
            assertThrows(IllegalArgumentException::class.java) { SessionLink.parse(encoded + "&" + field) }
        }
    }

    @Test fun codexHistoryPickerRunsOnTheSelectedHostWithItsOwnAccount() {
        val command = endpoint.codexHistory(File("private ssh config"))
        assertTrue(command.contains("-tt termove-target"))
        assertTrue(command.contains("exec codex resume --all"))
        val windows = endpoint.copy(platform = "windows")
        val expanded = String(java.util.Base64.getDecoder().decode(windows.codexHistory(File("config")).trim().substringAfterLast(" ")), Charsets.UTF_16LE)
        assertTrue(expanded.contains("resume --all"))
        val session = String(java.util.Base64.getDecoder().decode(windows.script(File("config")).trim().substringAfterLast(" ")), Charsets.UTF_16LE)
        assertTrue(session.contains("session --protocol 1 menu"))
    }

    @Test fun relayLinksAcceptOnlyThePublicHttpsOriginAndOptionalTask() {
        val id = "e6f2cce8-cf10-4cb5-9cfb-8f29f12251e7"
        val base = "termove://relay/v1?endpoint=https%3A%2F%2Frelay.example%3A9443"
        assertEquals(RelayAddress("https://relay.example:9443",id),RelayAddress.parse(base+"&id="+id))
        for (bad in listOf(base+"&token=secret",base+"&id=bad",base+"&endpoint=https://other",
            "termove://relay/v1?endpoint=http://relay.example",
            "termove://relay/v1?endpoint=https://u:p@relay.example",
            "termove://relay/v1?endpoint=https://relay.example/private")) {
            assertThrows(IllegalArgumentException::class.java) { RelayAddress.parse(bad) }
        }
    }

    @Test fun ipv6AndSpacesInIdentityPathsArePreserved() {
        val config = endpoint.copy(host = "[2001:db8::1]", identity = "/private/a \"quoted\" key").config(File("/home/alice"))
        assertTrue(config.contains("HostName \"2001:db8::1\""))
        assertTrue(config.contains("IdentityFile \"/private/a \\\"quoted\\\" key\""))

        val unbracketed = endpoint.copy(host = "fd7a:115c:a1e0::1", identity = "").config(File("/data/user/0/dev.termove/files/home"))
        assertTrue(unbracketed.contains("HostName \"fd7a:115c:a1e0::1\""))
        assertTrue(unbracketed.contains("id_ed25519"))
        assertFalse(unbracketed.contains("IdentitiesOnly yes"))
        assertEquals("alice@[fd7a:115c:a1e0::1]:22", endpoint.copy(host = "fd7a:115c:a1e0::1").endpoint)

        val tilde = endpoint.copy(identity = "~/.ssh/custom_ed25519").config(File("/private/home"))
        assertTrue(tilde.contains("custom_ed25519"))
        assertFalse(tilde.contains("\"~/.ssh/custom_ed25519\""))

        assertThrows(IllegalArgumentException::class.java) {
            endpoint.copy(host = "host.example.com:2222").validate()
        }
    }

    @Test fun posixScriptsDiscoverDesktopHelpersAndRunThroughBinSh() {
        val script = endpoint.script(File("/private/config"))
        assertTrue(script.contains("/bin/sh -c"))
        assertTrue(script.contains("Library/Application Support/termove/bin/wsh"))
        assertTrue(script.contains(".local/share}/termove/bin/wsh"))
        assertFalse(script.contains(".termbay"))
        assertTrue(endpoint.codexHistory(File("/private/config")).contains("/bin/sh -c"))
    }

    @Test fun relayAddressSupportsCaseInsensitiveHttpsIdnAndTrimmedCredentials() {
        assertEquals("https://relay.example:9443", RelayAddress.origin("  HTTPS://Relay.Example:9443/  "))
        assertEquals("https://xn--fiqv10j.example:9443", RelayAddress.origin("https://中继.example:9443"))
        val token = "e6f2cce8-cf10-4cb5-9cfb-8f29f12251e7." + "a".repeat(64)
        assertEquals("https://relay.example:9443", RelayClient("https://relay.example:9443", "  $token \n").origin)
    }

    @Test fun relayImePasteRequiresPreviewForMultilineOrTrailingNewlineCommits() {
        assertFalse(shouldPreviewRelayImeText(""))
        assertFalse(shouldPreviewRelayImeText("\n"))
        assertFalse(shouldPreviewRelayImeText("\r"))
        assertFalse(shouldPreviewRelayImeText("ls -la"))
        assertFalse(shouldPreviewRelayImeText("你好"))

        assertTrue(shouldPreviewRelayImeText("rm -rf /tmp/demo\n"))
        assertTrue(shouldPreviewRelayImeText("echo a\r\necho b"))
        assertTrue(shouldPreviewRelayImeText("line1\nline2"))
        assertTrue(shouldPreviewRelayImeText("\r\n"))

        assertEquals("echo hi\recho bye", sanitizeRelayPasteFallback("echo hi\r\necho \u001b[31mbye"))
        assertEquals(
            "plain text\rnext",
            sanitizeRelayPasteFallback("\u001b]52;c;ZGF0YQ==\u0007\u001b[1;32mplain text\u001b[0m\n\u009b31mnext")
        )
    }

    @Test fun touchSessionScriptsTargetExactUuidAndRejectInvalidInput() {
        val id = "e6f2cce8-cf10-4cb5-9cfb-8f29f12251e7"
        val cfg = File("/private/config")
        val listScript = endpoint.sessionListScript(cfg)
        assertTrue(listScript.contains("-o BatchMode=yes -T"))
        assertTrue(listScript.contains("session --protocol 1 list"))

        val histScript = endpoint.sessionHistoryScript(cfg, id)
        assertTrue(histScript.contains("session --protocol 1 history $id"))
        assertTrue(histScript.contains("-o BatchMode=yes -T"))

        val endScript = endpoint.sessionEndScript(cfg, id)
        assertTrue(endScript.contains("session --protocol 1 end $id"))
        assertTrue(endScript.contains("-o BatchMode=yes -T"))
        assertFalse(endScript.contains("exit\r"))

        val attachScript = endpoint.sessionAttachScript(cfg, id, takeover = true)
        assertTrue(attachScript.contains("-tt termove-target"))
        assertTrue(attachScript.contains("session --protocol 1 attach $id --takeover --device Android"))

        val windowsEnd = endpoint.copy(platform = "windows").sessionEndScript(cfg, id)
        assertTrue(windowsEnd.contains("-o BatchMode=yes -T"))
        val winDecoded = String(java.util.Base64.getDecoder().decode(windowsEnd.trim().substringAfterLast(" ")), Charsets.UTF_16LE)
        assertTrue(winDecoded.contains("session --protocol 1 end $id"))

        for (badId in listOf("", "1", "not-a-uuid", "$id; rm -rf /")) {
            assertThrows(IllegalArgumentException::class.java) { endpoint.sessionHistoryScript(cfg, badId) }
            assertThrows(IllegalArgumentException::class.java) { endpoint.sessionEndScript(cfg, badId) }
            assertThrows(IllegalArgumentException::class.java) { endpoint.sessionAttachScript(cfg, badId, true) }
        }
        assertThrows(IllegalArgumentException::class.java) { endpoint.sessionNewScript(cfg, "bad;name") }
    }

    @Test fun sshSessionManagerParsesValidJsonFailsClosedAndAvoidsUnknownLabel() {
        val id = "e6f2cce8-cf10-4cb5-9cfb-8f29f12251e7"
        val parsed = SshSessionManager.parseSessionListJson(
            """[{"id":"$id","name":"NightlyBuild","running":true,"claimed":false,"device":""}]"""
        ).getOrThrow()
        assertEquals(1, parsed.size)
        assertEquals("NightlyBuild", parsed[0].name)
        assertEquals("No active controller", parsed[0].controllerLabel(isEn = true))
        assertEquals("当前无控制设备", parsed[0].controllerLabel(isEn = false))

        val claimedUnknown = parsed[0].copy(claimed = true, device = "Unknown")
        assertFalse(claimedUnknown.controllerLabel(isEn = true).contains("Unknown"))

        assertTrue(SshSessionManager.parseSessionListJson("not json").isFailure)
        assertTrue(SshSessionManager.parseSessionListJson("""[{"id":"bad-id","name":"x"}]""").isFailure)
    }
}
