import { describe, expect, it } from "vitest";
import {
    DefaultSessionConnection,
    quoteSessionArgument,
    relaySecretName,
    savedSessionConnections,
    sessionTerminal,
    validateRelayEndpoint,
    validateSessionConnection,
} from "./sessionconfig";
import { connectionToShare, readRelayLink, readSessionLink, relayPairingLink, sessionLink } from "./sessionlink";
import { connectionHint, taskUpdates } from "./sessionwatch";
import { buildGuestTunnelCommand } from "./teamaccess";

describe("session connection paths", () => {
    const direct = { ...DefaultSessionConnection, host: "mac.tailnet.ts.net", user: "alice" };
    it("accepts direct and Mac endpoints and validates both jump endpoints", () => {
        expect(() => validateSessionConnection(direct)).not.toThrow();
        expect(() => validateSessionConnection({ ...direct, mode: "mac" })).not.toThrow();
        expect(() =>
            validateSessionConnection({ ...direct, mode: "jump", jumpHost: "100.64.0.1", jumpUser: "alice" })
        ).not.toThrow();
        expect(() => validateSessionConnection({ ...direct, mode: "jump" })).toThrow();
    });
    it("rejects SSH option injection and invalid ports", () => {
        for (const host of ["-oProxyCommand=evil", "mac\nProxyCommand evil", "mac;touch pwn"]) {
            expect(() => validateSessionConnection({ ...direct, host })).toThrow();
        }
        for (const port of ["0", "65536", "22x"])
            expect(() => validateSessionConnection({ ...direct, port })).toThrow();
    });
    it("quotes helper paths and never takes over automatically at application startup", () => {
        expect(quoteSessionArgument("a'b")).toBe("'a'\\''b'");
        const block = sessionTerminal("/a path/wsh", "host", "e6f2cce8-cf10-4cb5-9cfb-8f29f12251e7");
        expect(block.meta["cmd:runonce"]).toBe(true);
        expect(block.meta["cmd:runonstart"]).toBe(false);
        expect(block.meta["term:durable"]).toBe(false);
        expect(block.meta.cmd).toContain("'/a path/wsh'");
    });
    it("shares only the public SSH endpoints and selected task", () => {
        const id = "e6f2cce8-cf10-4cb5-9cfb-8f29f12251e7";
        const draft = {
            ...direct,
            mode: "jump" as const,
            identity: "/private/key",
            jumpIdentity: "/private/jump",
            jumpHost: "bridge.example",
            jumpUser: "bob",
        };
        const link = sessionLink(draft, id);
        expect(link).not.toContain("private");
        const restored = readSessionLink(link);
        expect(restored.sessionId).toBe(id);
        expect(restored.draft.jumpHost).toBe("bridge.example");
        expect(restored.draft.identity).toBe("");
        for (const field of ["identity=key", "id=wrong", "host=duplicate", "command=oops"])
            expect(() => readSessionLink(link + "&" + field)).toThrow();
    });
    it("notifies on host-observed changes and preserves unknown status", () => {
        const task: SessionInfo = {
            version: 1,
            id: "s",
            name: "Shell",
            created: 1,
            claimed: true,
            running: true,
            rows: 24,
            cols: 80,
        };
        expect(taskUpdates(task, { ...task, running: false })).toEqual(["Ended · exit status unavailable"]);
        expect(taskUpdates(task, { ...task, running: false, exitcode: 0 })).toEqual(["Completed"]);
        expect(taskUpdates(task, { ...task, running: false, exitcode: 3 })).toEqual(["Failed · exit 3"]);
        expect(taskUpdates(task, { ...task, approvalat: 2, pendingapprovals: 1 })).toEqual([
            "Team access request waiting for your approval.",
        ]);
        expect(taskUpdates(task, task)).toEqual([]);
        expect(connectionHint("dial tcp: i/o timeout", false)).toContain("unreachable");
        expect(connectionHint("authentication failed", false)).toContain("authentication");
        expect(connectionHint('no route for "conn:test-host"', false)).toContain("socket forwarding");
    });
    it("limits the personal relay QR to a public HTTPS origin and an optional task",()=>{
        const id="e6f2cce8-cf10-4cb5-9cfb-8f29f12251e7";
        const u=new URL(relayPairingLink("https://relay.example:9443",id));
        expect(u.hostname).toBe("relay");expect([...u.searchParams.keys()]).toEqual(["endpoint","id"]);
        expect(u.searchParams.get("endpoint")).toBe("https://relay.example:9443");expect(u.searchParams.get("id")).toBe(id);
        for(const endpoint of ["http://relay.example","https://u:p@relay.example","https://relay.example/path","https://relay.example/?token=secret"])
            expect(()=>relayPairingLink(endpoint)).toThrow();
    });
    it("offers saved SSH aliases without losing their identities or showing wildcard patterns", () => {
        const choices = savedSessionConnections(["work", "work", "*", "wsl://Ubuntu", "hidden"], {
            hidden: { "display:hidden": true },
            mac: { "ssh:hostname": "mac.tailnet.ts.net", "ssh:user": "bob", "ssh:port": "2223" },
        });
        expect(choices.map((item) => item.value)).toEqual(["mac", "work"]);
        expect(choices.find((item) => item.value === "mac").label).toContain("bob@mac.tailnet.ts.net:2223");
        expect(() => validateSessionConnection({ ...direct, mode: "jump", jumpConnection: "mac" })).not.toThrow();
        expect(() =>
            validateSessionConnection({ ...direct, mode: "jump", jumpConnection: "mac\nProxyCommand evil" })
        ).toThrow();
    });
    it("supports IPv6 and underscore aliases while rejecting accidental host:port in host field", () => {
        expect(() => validateSessionConnection({ ...direct, host: "fd7a:115c:a1e0::1" })).not.toThrow();
        expect(() => validateSessionConnection({ ...direct, host: "[fd7a:115c:a1e0::1]" })).not.toThrow();
        expect(() => validateSessionConnection({ ...direct, host: "prod_db_01", user: "_deploy" })).not.toThrow();
        expect(() => validateSessionConnection({ ...direct, host: "host.example.com:2222" })).toThrow();

        const ipv6Choices = savedSessionConnections(["v6"], {
            v6: { "ssh:hostname": "fd7a:115c:a1e0::1", "ssh:user": "alice" },
        });
        expect(ipv6Choices[0].label).toContain("alice@[fd7a:115c:a1e0::1]:22");
    });
    it("parses user@host[:port] connections for pairing links and splits guest SSH ports in team tunnels", () => {
        const share = connectionToShare("alice@lab.example:2222", {});
        expect(share.user).toBe("alice");
        expect(share.host).toBe("lab.example");
        expect(share.port).toBe("2222");
        const link = sessionLink(share);
        expect(readSessionLink(link).draft).toMatchObject({
            user: "alice",
            host: "lab.example",
            port: "2222",
        });

        const v6Share = connectionToShare("bob@[fd7a:115c:a1e0::2]:2200", {});
        expect(v6Share).toMatchObject({ user: "bob", host: "[fd7a:115c:a1e0::2]", port: "2200" });
        expect(readSessionLink(sessionLink(v6Share)).draft.host).toBe("[fd7a:115c:a1e0::2]");

        expect(buildGuestTunnelCommand("guest@host.example:2222", "49152")).toBe(
            "ssh -N -p 2222 -L 127.0.0.1:49152:127.0.0.1:49152 -- guest@host.example"
        );
        expect(buildGuestTunnelCommand("guest@[fd7a:115c:a1e0::1]:2222", "49152")).toBe(
            "ssh -N -p 2222 -L 127.0.0.1:49152:127.0.0.1:49152 -- guest@fd7a:115c:a1e0::1"
        );
    });
    it("supports personal relay host connections and secret key naming on desktop", () => {
        expect(relaySecretName("my-relay")).toMatch(/^[A-Za-z][A-Za-z0-9_]*$/);
        expect(validateRelayEndpoint("https://relay.example.com:9443")).toBe("https://relay.example.com:9443");
        expect(validateRelayEndpoint("http://127.0.0.1:18443")).toBe("http://127.0.0.1:18443");
        expect(() => validateRelayEndpoint("http://relay.example.com")).toThrow();

        const parsed = readRelayLink(
            "termove://relay/v1?endpoint=https%3A%2F%2Frelay.example.com%3A9443&id=e6f2cce8-cf10-4cb5-9cfb-8f29f12251e7"
        );
        expect(parsed).toEqual({
            endpoint: "https://relay.example.com:9443",
            sessionId: "e6f2cce8-cf10-4cb5-9cfb-8f29f12251e7",
        });

        const choices = savedSessionConnections(["relay1"], {
            relay1: { "display:name": "Home Mac Relay", "relay:endpoint": "https://relay.example.com:9443" },
        });
        expect(choices[0].label).toBe("Home Mac Relay — https://relay.example.com:9443");

        const relayAttachBlock = sessionTerminal(
            "https://relay.example.com:9443",
            "termove-session-relay1",
            "e6f2cce8-cf10-4cb5-9cfb-8f29f12251e7",
            "attach"
        );
        expect(relayAttachBlock.meta.cmd).toBeUndefined();
        expect(relayAttachBlock.meta["session:relayattach"]).toBe("e6f2cce8-cf10-4cb5-9cfb-8f29f12251e7");
        expect(relayAttachBlock.meta.connection).toBe("termove-session-relay1");
        expect(relayAttachBlock.meta["cmd:runonce"]).toBe(true);
        expect(relayAttachBlock.meta["cmd:runonstart"]).toBe(false);
        expect(() => sessionTerminal("https://relay.example.com:9443", "termove-session-relay1")).toThrow();
    });
});
