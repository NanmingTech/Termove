// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

export type SessionConnection = {
    mode: "local" | "direct" | "jump" | "mac";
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
};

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
            const endpoint = config?.["ssh:hostname"];
            const formattedEndpoint =
                endpoint && endpoint.includes(":") && !endpoint.startsWith("[") ? `[${endpoint}]` : endpoint;
            const host = formattedEndpoint
                ? `${config["ssh:user"] ? config["ssh:user"] + "@" : ""}${formattedEndpoint}:${config["ssh:port"] || "22"}`
                : "";
            const via = config?.["ssh:proxyjump"]?.map((jump) => configs[jump]?.["ssh:hostname"] || jump).join(", ");
            const label =
                /^termove-session-/.test(value) && host
                    ? `${host}${via ? " via " + via : ""} · ${value.slice(-8)}`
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

export function validateSessionConnection(draft: SessionConnection): void {
    if (draft.mode === "local") return;
    const host = (value: string) => {
        if (!isValidSessionHost(value)) {
            throw new Error("Enter a host name or IP address without spaces.");
        }
    };
    const user = (value: string) => {
        if (!/^[a-zA-Z0-9_][a-zA-Z0-9_.@-]*$/.test(value)) throw new Error("Enter a valid SSH user.");
    };
    const port = (value: string) => {
        if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65535)
            throw new Error("Port must be between 1 and 65535.");
    };
    host(draft.host);
    user(draft.user);
    port(draft.port);
    if (draft.mode === "jump") {
        if (draft.jumpConnection) {
            if (/^[\s-]|[\s\x00-\x1f\x7f?*]/.test(draft.jumpConnection))
                throw new Error("Choose a valid saved jump host.");
        } else {
            host(draft.jumpHost);
            user(draft.jumpUser);
            port(draft.jumpPort);
        }
    }
    for (const key of [draft.identity, draft.jumpIdentity]) {
        if (/[\x00-\x1f\x7f]/.test(key)) throw new Error("Invalid identity file path.");
    }
}

export function quoteSessionArgument(value: string): string {
    return "'" + value.replace(/'/g, "'\\''") + "'";
}

export function sessionTerminal(
    helper: string,
    connection: string,
    id?: string,
    action: "attach" | "preview" | "team" | "devices" = "attach"
): BlockDef {
    if (id && !/^[0-9a-f-]{36}$/.test(id)) throw new Error("Invalid session ID.");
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
            "cmd:runonce": true,
            "cmd:runonstart": false,
            "cmd:closeonexit": false,
            "term:durable": false,
            "frame:title":
                action === "team"
                    ? "Manage team access"
                    : action === "devices"
                      ? "Relay devices"
                      : "Shared session · Ctrl+] d to detach",
        },
    };
}
