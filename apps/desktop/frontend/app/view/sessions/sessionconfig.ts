// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { getSettingsKeyAtom } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";

function sessionText(english: string, chinese: string): string {
    const raw = (globalStore.get(getSettingsKeyAtom("app:language")) ?? "").trim().toLowerCase();
    const isZh =
        raw.startsWith("zh") ||
        ((raw === "" || raw === "system") &&
            !(typeof process !== "undefined" && process?.env?.VITEST) &&
            typeof navigator !== "undefined" &&
            (navigator.language ?? "").toLowerCase().startsWith("zh"));
    return isZh ? chinese : english;
}

export type SessionConnection = {
    mode: "local" | "direct" | "jump" | "mac" | "relay";
    host: string;
    user: string;
    port: string;
    identity: string;
    jumpHost: string;
    jumpUser: string;
    jumpPort: string;
    jumpIdentity: string;
    jumpConnection?: string;
    platform?: "posix" | "windows";
    relayEndpoint?: string;
    relayToken?: string;
};

export function relaySecretName(connName: string): string {
    return (
        "RelayToken_" +
        Array.from(new TextEncoder().encode(connName), (b) => b.toString(16).padStart(2, "0")).join("")
    );
}

export const DefaultSessionConnection: SessionConnection = {
    mode: "direct",
    host: "",
    user: "",
    port: "22",
    identity: "",
    jumpHost: "",
    jumpUser: "",
    jumpPort: "22",
    jumpIdentity: "",
    jumpConnection: "",
};

export function savedSessionConnections(
    names: string[],
    configs: Record<string, ConnKeywords> = {}
): { value: string; label: string }[] {
    configs = configs ?? {};
    const hasSavedConfig = (name: string) => Object.prototype.hasOwnProperty.call(configs, name);
    return [...new Set([...names, ...Object.keys(configs)])]
        .filter(
            (name) =>
                name &&
                name !== "local" &&
                !name.includes("://") &&
                !/[?*\s]/.test(name) &&
                !configs[name]?.["display:hidden"]
        )
        .map((value) => {
            const config = configs[value];
            const relayEndpoint = config?.["relay:endpoint"]?.trim();
            if (relayEndpoint) {
                const baseLabel = /^termove-session-/.test(value)
                    ? `${relayEndpoint} · ${value.slice(-8)}`
                    : `${value} — ${relayEndpoint}`;
                return {
                    value,
                    label: config?.["display:name"] ? `${config["display:name"]} — ${relayEndpoint}` : baseLabel,
                };
            }
            const endpoint = config?.["ssh:hostname"];
            const formattedEndpoint =
                endpoint && endpoint.includes(":") && !endpoint.startsWith("[") ? `[${endpoint}]` : endpoint;
            const host = formattedEndpoint
                ? `${config["ssh:user"] ? config["ssh:user"] + "@" : ""}${formattedEndpoint}:${config["ssh:port"] || "22"}`
                : "";
            const via = config?.["ssh:proxyjump"]?.map((jump) => configs[jump]?.["ssh:hostname"] || jump).join(", ");
            const viaLabel = sessionText(" via ", " 经由 ");
            const label =
                /^termove-session-/.test(value) && host
                    ? `${host}${via ? viaLabel + via : ""} · ${value.slice(-8)}`
                    : `${value}${host && host !== value ? " — " + host : ""}`;
            return { value, label: config?.["display:name"] ? config["display:name"] + (host ? " — " + host : "") : label };
        })
        .sort(
            (a, b) =>
                (configs[a.value]?.["display:order"] || 0) - (configs[b.value]?.["display:order"] || 0) ||
                Number(hasSavedConfig(b.value)) - Number(hasSavedConfig(a.value)) ||
                a.label.localeCompare(b.label)
        );
}

export function isValidSessionHost(value: string): boolean {
    if (!value || /^\s|\s$/.test(value)) return false;
    if (/^[a-zA-Z0-9_][a-zA-Z0-9._-]{0,252}$/.test(value)) return true;
    const inner = value.startsWith("[") && value.endsWith("]") ? value.slice(1, -1) : value;
    if (!inner || !/^[a-fA-F0-9:.]+$/.test(inner) || inner.includes(":::")) return false;
    const colons = (inner.match(/:/g) ?? []).length;
    return colons >= 2 && colons <= 7;
}

export function validateRelayEndpoint(raw: string): string {
    const trimmed = (raw ?? "").trim();
    if (!trimmed) {
        throw new Error(
            sessionText("Enter the HTTPS origin of your personal relay.", "请输入个人中继服务的 HTTPS 地址。")
        );
    }
    let parsed: URL;
    try {
        parsed = new URL(trimmed);
    } catch {
        throw new Error(
            sessionText(
                "Enter a valid personal relay URL (https://relay.example:9443).",
                "请输入有效的个人中继 URL（例如 https://relay.example:9443）。"
            )
        );
    }
    const isLoopback =
        parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1" || parsed.hostname === "[::1]";
    if (
        (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLoopback)) ||
        !parsed.hostname ||
        (parsed.pathname !== "/" && parsed.pathname !== "") ||
        parsed.username ||
        parsed.password ||
        parsed.search ||
        parsed.hash
    ) {
        throw new Error(
            sessionText(
                "Personal relay requires an HTTPS origin (or http://localhost).",
                "个人中继地址必须使用 HTTPS（本机测试可使用 http://localhost）。"
            )
        );
    }
    return parsed.origin;
}

export function validateSessionConnection(draft: SessionConnection): void {
    if (draft.mode === "local") return;
    if (draft.mode === "relay") {
        validateRelayEndpoint(draft.relayEndpoint ?? "");
        return;
    }
    const host = (value: string) => {
        if (!isValidSessionHost(value)) {
            throw new Error(
                sessionText(
                    "Enter a host name or IP address without spaces.",
                    "请输入不包含空格的有效主机名或 IP 地址。"
                )
            );
        }
    };
    const user = (value: string) => {
        if (!/^[a-zA-Z0-9_][a-zA-Z0-9_.@-]*$/.test(value))
            throw new Error(sessionText("Enter a valid SSH user.", "请输入有效的 SSH 用户名。"));
    };
    const port = (value: string) => {
        if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65535)
            throw new Error(sessionText("Port must be between 1 and 65535.", "端口号必须在 1 到 65535 之间。"));
    };
    host(draft.host);
    user(draft.user);
    port(draft.port);
    if (draft.mode === "jump") {
        if (draft.jumpConnection) {
            if (/^[\s-]|[\s\x00-\x1f\x7f?*]/.test(draft.jumpConnection))
                throw new Error(sessionText("Choose a valid saved jump host.", "请选择有效的已保存跳板机。"));
        } else {
            host(draft.jumpHost);
            user(draft.jumpUser);
            port(draft.jumpPort);
        }
    }
    for (const key of [draft.identity, draft.jumpIdentity]) {
        if (/[\x00-\x1f\x7f]/.test(key))
            throw new Error(sessionText("Invalid identity file path.", "私钥文件路径包含无效字符。"));
    }
}

export function quoteSessionArgument(value: string): string {
    return "'" + value.replace(/'/g, "'\\''") + "'";
}

export function isRelayHelperUrl(helper: string): boolean {
    return /^https?:\/\//i.test((helper ?? "").trim());
}

export type SessionTerminalMetaOpts = {
    sessionName?: string;
    hostLabel?: string;
};

export function sessionTerminal(
    helper: string,
    connection: string,
    id?: string,
    action: "attach" | "preview" | "team" | "devices" = "attach",
    opts?: SessionTerminalMetaOpts
): BlockDef {
    if (id && !/^[0-9a-f-]{36}$/.test(id)) throw new Error(sessionText("Invalid session ID.", "会话 ID 无效。"));
    const hostLabel = (opts?.hostLabel ?? "").trim() || (connection && connection !== "local" ? connection : sessionText("Local", "本机"));
    const sessionName = (opts?.sessionName ?? "").trim() || (id ? `#${id.slice(0, 8)}` : "");
    const cleanSharedTitle =
        action === "team"
            ? sessionText("Manage team access", "管理团队访问")
            : action === "devices"
              ? sessionText("Relay devices", "中继设备")
              : `${hostLabel} · ${sessionName || sessionText("Persistent session", "持久会话")}`;

    if (isRelayHelperUrl(helper)) {
        if (!connection || !id || action !== "attach") {
            throw new Error(
                sessionText(
                    "Personal relay supports preview, takeover, and file access; owner session administration requires SSH or local host access.",
                    "个人中继仅支持预览、接管与文件操作；会话管理请使用 SSH 或在主机本地执行。"
                )
            );
        }
        return {
            meta: {
                view: "term",
                controller: "cmd",
                connection,
                "session:shared": true,
                "session:id": id,
                "session:name": sessionName,
                "session:hostlabel": hostLabel,
                "session:action": action,
                "session:helper": helper,
                "session:relayattach": id,
                "cmd:runonce": true,
                "cmd:runonstart": false,
                "cmd:closeonexit": false,
                "term:durable": false,
                "frame:title": cleanSharedTitle,
            },
        };
    }
    const windowsHost = /^[a-z]:[\\/].*\.exe$/i.test(helper);
    const executable = windowsHost ? "& '" + helper.replace(/'/g, "''") + "'" : quoteSessionArgument(helper);
    let operation = action === "devices" ? "devices" : "menu";
    if (id) {
        operation = `${action} ${quoteSessionArgument(id)}`;
        if (action === "attach") operation += " --takeover";
        if (action === "preview" || action === "attach") operation += " --device 'Termove desktop'";
    }
    return {
        meta: {
            view: "term",
            controller: "cmd",
            connection,
            cmd: `${executable} session --protocol 1 ${operation}`,
            ...(windowsHost && !connection ? { "term:localshellpath": "powershell.exe" } : {}),
            ...(id && (action === "attach" || action === "preview")
                ? {
                      "session:shared": true,
                      "session:id": id,
                      "session:name": sessionName,
                      "session:hostlabel": hostLabel,
                      "session:action": action,
                      "session:helper": helper,
                  }
                : {}),
            "cmd:runonce": true,
            "cmd:runonstart": false,
            "cmd:closeonexit": false,
            "term:durable": false,
            "frame:title": cleanSharedTitle,
        },
    };
}
