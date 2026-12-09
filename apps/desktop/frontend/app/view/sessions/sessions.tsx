// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { TermoveEnv } from "@/app/waveenv/waveenv";
import { atom, useAtom, useAtomValue } from "jotai";
import { useEffect } from "react";
import {
    DefaultSessionConnection,
    savedSessionConnections,
    SessionConnection,
    sessionTerminal,
    validateSessionConnection,
} from "./sessionconfig";

export class SessionsViewModel implements ViewModel {
    viewType = "sessions";
    viewIcon = atom("laptop-mobile");
    viewName = atom("Cross-device sessions");
    draft = atom<SessionConnection>({ ...DefaultSessionConnection });
    connection = atom("");
    helper = atom("");
    sessions = atom<SessionInfo[]>([]);
    busy = atom(false);
    error = atom("");
    name = atom("Shell");
    cwd = atom("");
    connected = atom(false);
    editing = atom(false);
    advanced = atom(false);
    chosen = atom("");
    knownConnections = atom<string[]>([]);
    savedAlias = `termove-session-${crypto.randomUUID()}`;
    env: TermoveEnv;

    constructor({ waveEnv }: ViewModelInitType) {
        this.env = waveEnv;
    }
    get viewComponent(): ViewComponent {
        return SessionsView;
    }

    async run(action: () => Promise<void>) {
        if (globalStore.get(this.busy)) return;
        globalStore.set(this.busy, true);
        globalStore.set(this.error, "");
        try {
            await action();
        } catch (e) {
            globalStore.set(this.error, String(e));
        } finally {
            globalStore.set(this.busy, false);
        }
    }

    async loadConnections() {
        const names = await this.env.rpc.ConnListCommand(TabRpcClient, { timeout: 5000 });
        globalStore.set(this.knownConnections, names ?? []);
        if (!globalStore.get(this.chosen)) {
            const choices = savedSessionConnections(
                names ?? [],
                globalStore.get(this.env.atoms.fullConfigAtom)?.connections
            );
            globalStore.set(this.chosen, choices[0]?.value || (this.env.isWindows() ? "" : "local"));
        }
    }

    addConnection() {
        this.savedAlias = `termove-session-${crypto.randomUUID()}`;
        globalStore.set(this.draft, { ...DefaultSessionConnection });
        globalStore.set(this.advanced, false);
        globalStore.set(this.editing, true);
        globalStore.set(this.error, "");
        globalStore.set(this.connected, false);
    }

    async connectSelected() {
        const selected = globalStore.get(this.chosen);
        if (!selected) throw new Error("Choose a saved connection or add a host first.");
        if (selected === "local" && this.env.isWindows()) throw new Error("Choose a macOS or Linux SSH host.");
        globalStore.set(this.connected, false);
        globalStore.set(this.connection, selected === "local" ? "" : selected);
        await this.refresh();
    }

    async refresh() {
        const data = await this.env.rpc.SessionListCommand(
            TabRpcClient,
            { connection: globalStore.get(this.connection) },
            { timeout: 60000 }
        );
        globalStore.set(this.sessions, data.sessions ?? []);
        globalStore.set(this.helper, data.helper);
        globalStore.set(this.connected, true);
    }

    async connect() {
        globalStore.set(this.connected, false);
        const draft = globalStore.get(this.draft);
        validateSessionConnection(draft);
        if (draft.mode === "local") {
            if (this.env.isWindows()) throw new Error("Choose a macOS or Linux SSH host to run the session.");
            globalStore.set(this.connection, "");
        } else {
            const alias = this.savedAlias;
            const keywords: ConnKeywords = {
                "ssh:hostname": draft.host.replace(/^\[|\]$/g, ""),
                "ssh:user": draft.user,
                "ssh:port": draft.port,
                "conn:wshenabled": true,
                "ssh:proxyjump": [],
                "ssh:identityfile": [],
            };
            if (draft.identity) keywords["ssh:identityfile"] = [draft.identity];
            if (draft.mode === "jump") {
                const jumpAlias = draft.jumpConnection || `${alias}-jump`;
                if (!draft.jumpConnection)
                    await this.env.rpc.SetConnectionsConfigCommand(TabRpcClient, {
                        host: jumpAlias,
                        metamaptype: {
                            "ssh:hostname": draft.jumpHost.replace(/^\[|\]$/g, ""),
                            "ssh:user": draft.jumpUser,
                            "ssh:port": draft.jumpPort,
                            ...(draft.jumpIdentity ? { "ssh:identityfile": [draft.jumpIdentity] } : {}),
                        } as unknown as MetaType,
                    });
                keywords["ssh:proxyjump"] = [jumpAlias];
            }
            await this.env.rpc.SetConnectionsConfigCommand(TabRpcClient, { host: alias, metamaptype: keywords });
            await this.env.rpc.ConnConnectCommand(TabRpcClient, { host: alias, keywords }, { timeout: 120000 });
            globalStore.set(this.connection, alias);
            globalStore.set(this.chosen, alias);
            globalStore.set(this.knownConnections, [...globalStore.get(this.knownConnections), alias]);
        }
        await this.refresh();
        globalStore.set(this.editing, false);
    }

    async open(id?: string) {
        await this.env.createBlock(sessionTerminal(globalStore.get(this.helper), globalStore.get(this.connection), id));
    }

    async create() {
        const item = await this.env.rpc.SessionCreateCommand(
            TabRpcClient,
            {
                connection: globalStore.get(this.connection),
                name: globalStore.get(this.name),
                cwd: globalStore.get(this.cwd),
            },
            { timeout: 30000 }
        );
        await this.refresh();
        await this.open(item.id);
    }
}

function SessionsView({ model }: { model: SessionsViewModel }) {
    const [draft, setDraft] = useAtom(model.draft);
    const [name, setName] = useAtom(model.name);
    const [cwd, setCwd] = useAtom(model.cwd);
    const [chosen, setChosen] = useAtom(model.chosen);
    const [editing, setEditing] = useAtom(model.editing);
    const [advanced, setAdvanced] = useAtom(model.advanced);
    const knownConnections = useAtomValue(model.knownConnections);
    const fullConfig = useAtomValue(model.env.atoms.fullConfigAtom);
    const choices = savedSessionConnections(knownConnections, fullConfig?.connections);
    useEffect(() => {
        void model.run(() => model.loadConnections());
    }, [model]);
    const busy = useAtomValue(model.busy);
    const error = useAtomValue(model.error);
    const connected = useAtomValue(model.connected);
    const sessions = useAtomValue(model.sessions);
    const fieldClass = "w-full rounded border border-white/20 bg-transparent px-3 py-2 focus:outline-accent";
    const buttonClass =
        "bg-accent/80 text-primary rounded px-3 py-2 hover:bg-accent transition-colors cursor-pointer disabled:opacity-50";
    const field = (key: keyof SessionConnection, label: string, placeholder = "") => (
        <label className="flex flex-col gap-1 text-sm">
            {label}
            <input
                className={fieldClass}
                value={draft[key]}
                disabled={busy}
                placeholder={placeholder}
                onChange={(e) => {
                    setDraft({ ...draft, [key]: e.target.value });
                    globalStore.set(model.connected, false);
                }}
            />
        </label>
    );
    return (
        <div className="h-full overflow-auto p-5 text-primary">
            <div className="mx-auto flex max-w-2xl flex-col gap-5">
                <div>
                    <h2 className="text-lg">Continue on another device</h2>
                    <p className="mt-2 text-sm text-secondary">
                        Sessions stay on your host when you disconnect. Take over from Windows, Mac or Android using the
                        same SSH account.
                    </p>
                </div>
                {!editing ? (
                    <>
                        <label className="flex flex-col gap-1">
                            Saved connection
                            <select
                                className={fieldClass}
                                value={chosen}
                                disabled={busy}
                                onChange={(e) => {
                                    setChosen(e.target.value);
                                    globalStore.set(model.connected, false);
                                    globalStore.set(model.error, "");
                                }}
                            >
                                <option value="" disabled>
                                    Choose a connection
                                </option>
                                {!model.env.isWindows() && (
                                    <option value="local">This computer — host a session</option>
                                )}
                                {choices.map((item) => (
                                    <option key={item.value} value={item.value}>
                                        {item.label}
                                    </option>
                                ))}
                            </select>
                        </label>
                        {choices.length === 0 && (
                            <p className="text-sm text-secondary">
                                No saved SSH hosts yet. Add one once, then choose it here next time.
                            </p>
                        )}
                        {chosen === "local" && (
                            <p className="text-sm text-secondary">
                                Create a persistent shell on this computer. To continue from your phone, enable macOS
                                Remote Login and add this Mac to Termove on your phone.
                            </p>
                        )}
                        <button
                            className={buttonClass}
                            disabled={busy || !chosen}
                            onClick={() => model.run(() => model.connectSelected())}
                        >
                            {busy ? "Connecting…" : "Connect and list sessions"}
                        </button>
                        <div className="flex flex-wrap gap-4 text-sm">
                            <button
                                className="cursor-pointer text-accent disabled:opacity-50"
                                disabled={busy}
                                onClick={() => model.addConnection()}
                            >
                                Add connection
                            </button>
                            <button
                                className="cursor-pointer text-accent disabled:opacity-50"
                                disabled={busy}
                                onClick={() => model.run(() => model.loadConnections())}
                            >
                                Refresh connections
                            </button>
                        </div>
                    </>
                ) : (
                    <div className="flex flex-col gap-4 rounded border border-white/15 p-4">
                        <h3>Add connection</h3>
                        <label className="flex flex-col gap-1">
                            Connection path
                            <select
                                className={fieldClass}
                                value={draft.mode}
                                disabled={busy}
                                onChange={(e) =>
                                    setDraft({ ...draft, mode: e.target.value as SessionConnection["mode"] })
                                }
                            >
                                <option value="direct">Direct SSH to a host</option>
                                <option value="jump">Through my Mac / SSH jump host</option>
                                <option value="mac">SSH to my Mac (including Tailscale)</option>
                            </select>
                        </label>
                        <div className="grid grid-cols-1 gap-3 @md:grid-cols-2">
                            {field("host", "Target host", "server.example.com / Mac Tailscale address")}
                            {field("user", "Target SSH user")}
                        </div>
                        {draft.mode === "jump" && (
                            <>
                                <label className="flex flex-col gap-1">
                                    Mac / jump host
                                    <select
                                        className={fieldClass}
                                        value={draft.jumpConnection || ""}
                                        disabled={busy}
                                        onChange={(e) => setDraft({ ...draft, jumpConnection: e.target.value })}
                                    >
                                        <option value="">Add a new jump host</option>
                                        {choices.map((item) => (
                                            <option key={item.value} value={item.value}>
                                                {item.label}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                {!draft.jumpConnection && (
                                    <div className="grid grid-cols-1 gap-3 @md:grid-cols-2">
                                        {field("jumpHost", "Jump host", "Mac Tailscale address")}
                                        {field("jumpUser", "Jump SSH user")}
                                    </div>
                                )}
                                <p className="text-sm text-secondary">
                                    A saved jump host uses its existing SSH authentication. Your Mac must stay online
                                    and allow forwarding.
                                </p>
                            </>
                        )}
                        <button
                            className="self-start cursor-pointer text-sm text-accent"
                            disabled={busy}
                            onClick={() => setAdvanced(!advanced)}
                        >
                            {advanced ? "Hide advanced options" : "Advanced options · ports and identity files"}
                        </button>
                        {advanced && (
                            <div className="grid grid-cols-1 gap-3 @md:grid-cols-2">
                                {field("port", "Target port")}
                                {field("identity", "Target identity file (optional)", "~/.ssh/id_ed25519")}
                                {draft.mode === "jump" && !draft.jumpConnection && (
                                    <>
                                        {field("jumpPort", "Jump port")}
                                        {field("jumpIdentity", "Jump identity file (optional)")}
                                    </>
                                )}
                            </div>
                        )}
                        <p className="text-sm text-secondary">
                            SSH uses port 22 by default. Passwords and key passphrases are requested when you connect.
                        </p>
                        <div className="flex gap-3">
                            <button
                                className={buttonClass}
                                disabled={busy}
                                onClick={() => model.run(() => model.connect())}
                            >
                                Save and connect
                            </button>
                            <button
                                className="cursor-pointer px-3 py-2 disabled:opacity-50"
                                disabled={busy}
                                onClick={() => {
                                    setEditing(false);
                                    globalStore.set(model.error, "");
                                }}
                            >
                                Cancel
                            </button>
                        </div>
                    </div>
                )}
                <details>
                    <summary className="cursor-pointer">Use my own Tailscale network</summary>
                    <div className="mt-3 flex flex-col gap-3 text-sm text-secondary">
                        <p>
                            Install Tailscale on your phone and Mac. Sign in through the official app, join the same
                            network and allow access. On Android, approve the system VPN prompt. Return here and use the
                            Mac's Tailscale IP or DNS name as the host or jump host.
                        </p>
                        <p>
                            Tailscale connects the network; SSH still verifies the host and your account. Existing VPNs
                            may need to be disconnected on Android. Termove does not receive your Tailscale password.
                        </p>
                        <button
                            className={buttonClass}
                            onClick={() => model.env.electron.openExternal("https://tailscale.com/download")}
                        >
                            Tailscale installation and sign-in
                        </button>
                    </div>
                </details>
                {error && (
                    <p role="alert" className="break-words text-red-400">
                        {error}
                    </p>
                )}
                {connected && (
                    <>
                        <div className="flex items-center justify-between">
                            <h3>Sessions on this host</h3>
                            <button
                                className="cursor-pointer text-accent"
                                disabled={busy}
                                onClick={() => model.run(() => model.refresh())}
                            >
                                Refresh
                            </button>
                        </div>
                        <p className="text-sm text-secondary">
                            Take over disconnects the previous controller. Closing the terminal disconnects you; use the
                            session menu to explicitly end a task. After restarting Termove, choose Take over again.
                        </p>
                        {sessions.length === 0 && <p className="text-secondary">No sessions yet. Create one below.</p>}
                        {sessions.map((item) => (
                            <div key={item.id} className="flex items-center gap-3 rounded border border-white/15 p-3">
                                <div className="min-w-0 flex-1">
                                    <div className="truncate">{item.name}</div>
                                    <div className="text-xs text-secondary">
                                        {item.running ? "Running" : "Ended"} ·{" "}
                                        {item.device || (item.claimed ? "Disconnected" : "Original desktop")} ·{" "}
                                        {item.id.slice(0, 8)}
                                    </div>
                                </div>
                                <button
                                    className={buttonClass}
                                    disabled={busy || !item.running}
                                    onClick={() => model.run(() => model.open(item.id))}
                                >
                                    Take over
                                </button>
                            </div>
                        ))}
                        <div className="flex flex-col gap-3 border-t border-white/15 pt-4">
                            <input
                                aria-label="Session name"
                                className={fieldClass}
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                placeholder="Session name"
                            />
                            <input
                                aria-label="Working directory on host"
                                className={fieldClass}
                                value={cwd}
                                onChange={(e) => setCwd(e.target.value)}
                                placeholder="Working directory on host (empty = home)"
                            />
                            <div className="flex flex-wrap gap-2">
                                <button
                                    className={buttonClass}
                                    disabled={busy}
                                    onClick={() => model.run(() => model.create())}
                                >
                                    New persistent session
                                </button>
                                <button
                                    className={buttonClass}
                                    disabled={busy}
                                    onClick={() => model.run(() => model.open())}
                                >
                                    Session menu / history / end task
                                </button>
                            </div>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}
