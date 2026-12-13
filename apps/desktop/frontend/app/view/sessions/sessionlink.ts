// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { DefaultSessionConnection, SessionConnection, validateSessionConnection } from "./sessionconfig";

const SessionId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function parseConnectionEndpoint(raw: string): { user: string; host: string; port?: string } {
    if (!raw || raw === "local") return { user: "", host: "" };
    const at = raw.lastIndexOf("@");
    const user = at >= 0 ? raw.slice(0, at) : "";
    const rest = at >= 0 ? raw.slice(at + 1) : raw;
    const bracketed = /^\[([0-9a-fA-F:.]+)\](?::(\d+))?$/.exec(rest);
    if (bracketed) {
        return { user, host: `[${bracketed[1]}]`, port: bracketed[2] };
    }
    if ((rest.match(/:/g) ?? []).length >= 2) {
        return { user, host: `[${rest}]` };
    }
    const hostPort = /^([^:]+):(\d+)$/.exec(rest);
    if (hostPort) {
        return { user, host: hostPort[1], port: hostPort[2] };
    }
    return { user, host: rest };
}

function formatShareHost(hostname?: string, fallback = ""): string {
    const raw = hostname?.trim() || fallback;
    if (!raw) return "";
    if (raw.includes(":") && !raw.startsWith("[")) return `[${raw}]`;
    return raw;
}

export function connectionToShare(
    connection: string,
    configs: Record<string, ConnKeywords>,
    windows = false
): SessionConnection {
    const config = configs?.[connection];
    const parsedTarget = parseConnectionEndpoint(connection);
    const firstJump = config?.["ssh:proxyjump"]?.[0];
    const jump = firstJump ? configs?.[firstJump] : undefined;
    const parsedJump = firstJump ? parseConnectionEndpoint(firstJump) : { user: "", host: "" };
    return {
        ...DefaultSessionConnection,
        mode: firstJump ? "jump" : "direct",
        platform: windows ? "windows" : "posix",
        host: formatShareHost(config?.["ssh:hostname"], parsedTarget.host),
        user: config?.["ssh:user"] || parsedTarget.user || "",
        port: String(config?.["ssh:port"] || parsedTarget.port || 22),
        jumpHost: formatShareHost(jump?.["ssh:hostname"], parsedJump.host),
        jumpUser: jump?.["ssh:user"] || parsedJump.user || "",
        jumpPort: String(jump?.["ssh:port"] || parsedJump.port || 22),
    };
}

export function relayPairingLink(endpoint: string, id?: string) {
    const origin = new URL(endpoint.trim());
    if (
        origin.protocol !== "https:" ||
        !origin.hostname ||
        origin.pathname !== "/" ||
        origin.username ||
        origin.password ||
        origin.search ||
        origin.hash
    )
        throw new Error("Enter the HTTPS origin of your personal relay.");
    if (id && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) throw new Error("Invalid task ID.");
    const link = new URL("termove://relay/v1");
    link.searchParams.set("endpoint", origin.origin);
    if (id) link.searchParams.set("id", id);
    return link.href;
}

export function sessionLink(draft: SessionConnection, sessionId?: string): string {
    validateSessionConnection(draft);
    if (draft.mode === "local" || draft.jumpConnection)
        throw new Error("Enter the SSH address and user reachable from the other device.");
    if (sessionId && !SessionId.test(sessionId)) throw new Error("Invalid session ID.");
    const url = new URL("termove://session/v1");
    const fields = url.searchParams;
    fields.set("host", draft.host);
    fields.set("user", draft.user);
    fields.set("port", draft.port);
    if (sessionId) fields.set("id", sessionId);
    if (draft.platform === "windows") fields.set("platform", "windows");
    if (draft.mode === "jump") {
        fields.set("jumpHost", draft.jumpHost);
        fields.set("jumpUser", draft.jumpUser);
        fields.set("jumpPort", draft.jumpPort);
    }
    return url.toString();
}

export function readSessionLink(source: string) {
    if (source.length > 2048) throw new Error("Connection link is too long.");
    const url = new URL(source.trim());
    if (
        url.protocol !== "termove:" ||
        url.hostname !== "session" ||
        url.pathname !== "/v1" ||
        url.username ||
        url.password ||
        url.port ||
        url.hash
    )
        throw new Error("Choose a Termove session link.");
    const p = url.searchParams;
    const known = new Set(["host", "user", "port", "id", "jumpHost", "jumpUser", "jumpPort", "platform"]);
    for (const key of p.keys()) {
        if (!known.has(key) || p.getAll(key).length !== 1) throw new Error("Invalid connection link fields.");
    }
    const platform = p.get("platform") || "posix";
    if (platform !== "posix" && platform !== "windows") throw new Error("Invalid target operating system.");
    const draft: SessionConnection = {
        ...DefaultSessionConnection,
        platform,
        mode: p.has("jumpHost") ? "jump" : "direct",
        host: p.get("host") ?? "",
        user: p.get("user") ?? "",
        port: p.get("port") ?? "22",
        jumpHost: p.get("jumpHost") ?? "",
        jumpUser: p.get("jumpUser") ?? "",
        jumpPort: p.get("jumpPort") ?? "22",
    };
    if (draft.mode !== "jump" && (p.has("jumpUser") || p.has("jumpPort"))) throw new Error("Missing jump host.");
    validateSessionConnection(draft);
    const sessionId = p.get("id");
    if (sessionId != null && !SessionId.test(sessionId)) throw new Error("Invalid session ID.");
    return { draft, sessionId };
}
