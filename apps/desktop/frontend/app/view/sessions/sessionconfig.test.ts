import { describe, expect, it } from "vitest";
import {
    DefaultSessionConnection,
    quoteSessionArgument,
    savedSessionConnections,
    sessionTerminal,
    validateSessionConnection,
} from "./sessionconfig";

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
    it("offers saved SSH aliases without losing their identities or showing wildcard patterns", () => {
        const choices = savedSessionConnections(["work", "work", "*", "wsl://Ubuntu", "hidden"], {
            hidden: { "display:hidden": true },
            mac: { "ssh:hostname": "mac.tailnet.ts.net", "ssh:user": "bob", "ssh:port": "2223" },
        });
        expect(choices.map((item) => item.value).sort()).toEqual(["mac", "work"]);
        expect(choices.find((item) => item.value === "mac").label).toContain("bob@mac.tailnet.ts.net:2223");
        expect(() => validateSessionConnection({ ...direct, mode: "jump", jumpConnection: "mac" })).not.toThrow();
        expect(() =>
            validateSessionConnection({ ...direct, mode: "jump", jumpConnection: "mac\nProxyCommand evil" })
        ).toThrow();
    });
});
