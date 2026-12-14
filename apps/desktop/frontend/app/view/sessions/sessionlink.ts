// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { uiText } from "@/app/store/ui-language";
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
    if (config?.["relay:endpoint"]?.trim()) {
        return {
            ...DefaultSessionConnection,
            mode: "relay",
            relayEndpoint: config["relay:endpoint"].trim(),
        };
    }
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

export function readRelayLink(source: string): { endpoint: string; sessionId: string | null } {
    if (source.length > 2048) throw new Error(uiText("Connection link is too long.", "连接链接过长。"));
    const url = new URL(source.trim());
    if (
        url.protocol !== "termove:" ||
        url.hostname !== "relay" ||
        url.pathname !== "/v1" ||
        url.username ||
        url.password ||
        url.port ||
        url.hash
    ) {
        throw new Error(uiText("Choose a Termove personal relay link.", "请输入有效的 Termove 个人中继链接。"));
    }
    const p = url.searchParams;
    for (const key of p.keys()) {
        if ((key !== "endpoint" && key !== "id") || p.getAll(key).length !== 1) {
            throw new Error(uiText("Invalid personal relay link fields.", "个人中继链接参数无效。"));
        }
    }
    const rawEndpoint = p.get("endpoint") ?? "";
    const parsedOrigin = new URL(rawEndpoint);
    const isLoopback =
        parsedOrigin.hostname === "localhost" ||
        parsedOrigin.hostname === "127.0.0.1" ||
        parsedOrigin.hostname === "[::1]";
    if (
        (parsedOrigin.protocol !== "https:" && !(parsedOrigin.protocol === "http:" && isLoopback)) ||
        !parsedOrigin.hostname ||
        parsedOrigin.pathname !== "/" ||
        parsedOrigin.username ||
        parsedOrigin.password ||
        parsedOrigin.search ||
        parsedOrigin.hash
    ) {
        throw new Error(uiText("Invalid personal relay origin.", "个人中继服务地址无效。"));
    }
    const sessionId = p.get("id");
    if (sessionId != null && !SessionId.test(sessionId))
        throw new Error(uiText("Invalid session ID.", "会话 ID 无效。"));
    return { endpoint: parsedOrigin.origin, sessionId };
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
        throw new Error(
            uiText("Enter the HTTPS origin of your personal relay.", "请输入个人中继服务的 HTTPS 地址。")
        );
    if (id && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))
        throw new Error(uiText("Invalid task ID.", "任务 ID 无效。"));
    const link = new URL("termove://relay/v1");
    link.searchParams.set("endpoint", origin.origin);
    if (id) link.searchParams.set("id", id);
    return link.href;
}

export function sessionLink(draft: SessionConnection, sessionId?: string): string {
    validateSessionConnection(draft);
    if (draft.mode === "local" || draft.jumpConnection)
        throw new Error(
            uiText(
                "Enter the SSH address and user reachable from the other device.",
                "请填写另一台设备可直接访问的 SSH 地址与用户名。"
            )
        );
    if (sessionId && !SessionId.test(sessionId)) throw new Error(uiText("Invalid session ID.", "会话 ID 无效。"));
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
    if (source.length > 2048) throw new Error(uiText("Connection link is too long.", "连接链接过长。"));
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
        throw new Error(uiText("Choose a Termove session link.", "请输入有效的 Termove 会话链接。"));
    const p = url.searchParams;
    const known = new Set(["host", "user", "port", "id", "jumpHost", "jumpUser", "jumpPort", "platform"]);
    for (const key of p.keys()) {
        if (!known.has(key) || p.getAll(key).length !== 1)
            throw new Error(uiText("Invalid connection link fields.", "连接链接参数无效。"));
    }
    const platform = p.get("platform") || "posix";
    if (platform !== "posix" && platform !== "windows")
        throw new Error(uiText("Invalid target operating system.", "目标操作系统类型无效。"));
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
    if (draft.mode !== "jump" && (p.has("jumpUser") || p.has("jumpPort")))
        throw new Error(uiText("Missing jump host.", "缺少跳板机地址。"));
    validateSessionConnection(draft);
    const sessionId = p.get("id");
    if (sessionId != null && !SessionId.test(sessionId))
        throw new Error(uiText("Invalid session ID.", "会话 ID 无效。"));
    return { draft, sessionId };
}
