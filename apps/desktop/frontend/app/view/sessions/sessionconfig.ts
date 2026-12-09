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
            const host = endpoint
                ? `${config["ssh:user"] ? config["ssh:user"] + "@" : ""}${endpoint}:${config["ssh:port"] || "22"}`
                : "";
            const via = config?.["ssh:proxyjump"]?.map((jump) => configs[jump]?.["ssh:hostname"] || jump).join(", ");
            const label =
                /^termove-session-/.test(value) && host
                    ? `${host}${via ? " via " + via : ""} · ${value.slice(-8)}`
                    : `${value}${host && host !== value ? " — " + host : ""}`;
            return { value, label };
        })
        .sort(
            (a, b) =>
                (configs[a.value]?.["display:order"] || 0) - (configs[b.value]?.["display:order"] || 0) ||
                a.label.localeCompare(b.label)
        );
}

export function validateSessionConnection(draft: SessionConnection): void {
    if (draft.mode === "local") return;
    const host = (value: string) => {
        if (!/^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/.test(value) && !/^\[[a-fA-F0-9:]+\]$/.test(value)) {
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

export function sessionTerminal(helper: string, connection: string, id?: string): BlockDef {
    if (id && !/^[0-9a-f-]{36}$/.test(id)) throw new Error("Invalid session ID.");
    return {
        meta: {
            view: "term",
            controller: "cmd",
            connection,
            cmd: `${quoteSessionArgument(helper)} session --protocol 1 ${id ? `attach ${quoteSessionArgument(id)} --takeover --device 'Termove desktop'` : "menu"}`,
            "cmd:runonce": true,
            "cmd:runonstart": false,
            "cmd:closeonexit": false,
            "term:durable": false,
            "frame:title": "Shared session · Ctrl+] d to detach",
        },
    };
}
