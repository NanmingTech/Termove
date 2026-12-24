// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { getBlockComponentModel, refocusNode } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { uiText, uiTextForGetter } from "@/app/store/ui-language";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { TermoveEnv } from "@/app/waveenv/waveenv";
import { atom, PrimitiveAtom } from "jotai";
import { lazy } from "react";
import {
    DefaultSessionConnection,
    relaySecretName,
    SessionConnection,
    sessionTerminal,
    validateRelayEndpoint,
    validateSessionConnection,
} from "./sessionconfig";

const SessionsView = lazy(() =>
    import("./sessions").then((m) => ({ default: m.SessionsView }))
) as unknown as ViewComponent;

export class SessionsViewModel implements ViewModel {
    viewType = "sessions";
    viewIcon = atom("laptop-mobile");
    viewName = atom((get) => uiTextForGetter(get, "Cross-device sessions", "跨设备会话"));
    draft = atom<SessionConnection>({ ...DefaultSessionConnection });
    connection = atom("");
    helper = atom("");
    sessions = atom<SessionInfo[]>([]);
    busy = atom(false);
    error = atom("");
    name = atom("Shell");
    hostName = atom("");
    message = atom("");
    messagePair = atom<{ en: string; zh: string } | null>(null) as PrimitiveAtom<{ en: string; zh: string } | null>;
    cwd = atom("");
    connected = atom(false);
    editing = atom(false);
    advanced = atom(false);
    chosen = atom("");
    knownConnections = atom<string[]>([]);
    savedAlias = `termove-session-${crypto.randomUUID()}`;
    env: TermoveEnv;
    blockId: string;

    constructor({ waveEnv, blockId }: ViewModelInitType) {
        this.env = waveEnv;
        this.blockId = blockId;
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
            globalStore.set(this.chosen, "local");
        }
    }

    setBilingualMessage(en: string, zh: string) {
        globalStore.set(this.messagePair, en || zh ? { en, zh } : null);
        globalStore.set(this.message, en || zh ? uiText(en, zh) : "");
    }

    addConnection() {
        this.savedAlias = `termove-session-${crypto.randomUUID()}`;
        globalStore.set(this.draft, { ...DefaultSessionConnection });
        globalStore.set(this.hostName, "");
        this.setBilingualMessage("", "");
        globalStore.set(this.advanced, false);
        globalStore.set(this.editing, true);
        globalStore.set(this.error, "");
        globalStore.set(this.connected, false);
    }

    async connectSelected() {
        const selected = globalStore.get(this.chosen);
        if (!selected)
            throw new Error(uiText("Choose a saved connection or add a host first.", "请先选择已保存的连接或添加主机。"));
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

    async connect(saveOnly = false) {
        globalStore.set(this.connected, false);
        const draft = globalStore.get(this.draft);
        validateSessionConnection(draft);
        if (draft.mode === "local") {
            globalStore.set(this.connection, "");
        } else if (draft.mode === "relay") {
            const alias = this.savedAlias;
            const allConnections = globalStore.get(this.env.atoms.fullConfigAtom)?.connections ?? {};
            const original = allConnections[alias];
            const cleanOrigin = validateRelayEndpoint(draft.relayEndpoint ?? "");
            const rawToken = (draft.relayToken ?? "").trim();
            if (!original && !rawToken) {
                throw new Error(
                    uiText(
                        "Enter your Personal Relay device credential token.",
                        "请输入个人中继设备访问凭据（Token）。"
                    )
                );
            }
            if (rawToken) {
                await this.env.rpc.SetSecretsCommand(TabRpcClient, {
                    [relaySecretName(alias)]: rawToken,
                });
            }
            const keywords: ConnKeywords = {
                "display:name": globalStore.get(this.hostName).trim(),
                "relay:endpoint": cleanOrigin,
                "conn:wshenabled": false,
            };
            if (original || globalStore.get(this.knownConnections).includes(alias)) {
                await this.env.rpc.ConnDisconnectCommand(TabRpcClient, alias, { timeout: 10000 }).catch(() => {});
            }
            await this.env.rpc.SetConnectionsConfigCommand(TabRpcClient, { host: alias, metamaptype: keywords });
            globalStore.set(this.connection, alias);
            globalStore.set(this.chosen, alias);
            globalStore.set(this.knownConnections, [...new Set([...globalStore.get(this.knownConnections), alias])]);
            this.setBilingualMessage("Personal relay host saved.", "个人中继主机已保存。");
            if (!saveOnly) {
                await this.env.rpc.ConnConnectCommand(TabRpcClient, { host: alias, keywords }, { timeout: 60000 });
            }
        } else {
            const alias = this.savedAlias;
            const allConnections = globalStore.get(this.env.atoms.fullConfigAtom)?.connections ?? {};
            const original = allConnections[alias];
            const internalJumpAlias = `${alias}-jump`;
            const keywords: ConnKeywords = {
                "display:name": globalStore.get(this.hostName).trim(),
                "ssh:hostname": draft.host.replace(/^\[|\]$/g, ""),
                "ssh:user": draft.user,
                "ssh:port": draft.port,
                "conn:wshenabled": true,
                "ssh:proxyjump": [],
                "ssh:identityfile": [],
            };
            keywords["ssh:identityfile"] = [
                ...(draft.identity ? [draft.identity] : []),
                ...(original?.["ssh:identityfile"]?.slice(1) || []),
            ];
            if (draft.mode === "jump") {
                if (draft.jumpConnection === alias) {
                    throw new Error(uiText("A host cannot use itself as a jump host.", "主机不能将自身设为跳板机。"));
                }
                const jumpAlias = draft.jumpConnection || internalJumpAlias;
                if (!draft.jumpConnection) {
                    await this.env.rpc.SetConnectionsConfigCommand(TabRpcClient, {
                        host: jumpAlias,
                        metamaptype: {
                            "display:hidden": true,
                            "ssh:hostname": draft.jumpHost.replace(/^\[|\]$/g, ""),
                            "ssh:user": draft.jumpUser,
                            "ssh:port": draft.jumpPort,
                            "ssh:identityfile": draft.jumpIdentity ? [draft.jumpIdentity] : [],
                        } as unknown as MetaType,
                    });
                } else if (allConnections[internalJumpAlias]) {
                    await this.env.rpc.SetConnectionsConfigCommand(TabRpcClient, {
                        host: internalJumpAlias,
                        remove: true,
                        metamaptype: {},
                    });
                }
                keywords["ssh:proxyjump"] = [jumpAlias, ...(original?.["ssh:proxyjump"]?.slice(1) || [])];
            } else if (allConnections[internalJumpAlias]) {
                await this.env.rpc.SetConnectionsConfigCommand(TabRpcClient, {
                    host: internalJumpAlias,
                    remove: true,
                    metamaptype: {},
                });
            }
            if (original || globalStore.get(this.knownConnections).includes(alias)) {
                await this.env.rpc.ConnDisconnectCommand(TabRpcClient, alias, { timeout: 10000 }).catch(() => {});
            }
            await this.env.rpc.SetConnectionsConfigCommand(TabRpcClient, { host: alias, metamaptype: keywords });
            globalStore.set(this.connection, alias);
            globalStore.set(this.chosen, alias);
            globalStore.set(this.knownConnections, [...new Set([...globalStore.get(this.knownConnections), alias])]);
            this.setBilingualMessage("Host saved.", "主机已保存。");
            if (!saveOnly) await this.env.rpc.ConnConnectCommand(TabRpcClient, { host: alias, keywords }, { timeout: 120000 });
        }
        if (!saveOnly) await this.refresh();
        globalStore.set(this.editing, false);
    }

    async openFiles(targetConnection?: string, targetDir = "~") {
        const rawConn = targetConnection ?? globalStore.get(this.connection);
        const nextConn = !rawConn || rawConn === "local" ? null : rawConn;
        const cleanDir = (targetDir ?? "").trim() || "~";
        if (nextConn) {
            await this.env.rpc.ConnEnsureCommand(
                TabRpcClient,
                { connname: nextConn, logblockid: this.blockId },
                { timeout: 120000 }
            );
        }
        const tabId = globalStore.get(this.env.atoms.staticTabId);
        const tab = tabId ? globalStore.get(this.env.wos.getTermoveObjectAtom<Tab>(`tab:${tabId}`)) : null;
        const existingPreviewBlockId = (tab?.blockids ?? []).find((id) => {
            const blk = globalStore.get(this.env.wos.getTermoveObjectAtom<Block>(`block:${id}`));
            return blk?.meta?.view === "preview";
        });
        if (existingPreviewBlockId) {
            const vm = getBlockComponentModel(existingPreviewBlockId)?.viewModel;
            if (vm?.confirmDiscardChanges?.() === false) {
                return;
            }
            await this.env.rpc.SetMetaCommand(TabRpcClient, {
                oref: `block:${existingPreviewBlockId}`,
                meta: {
                    connection: nextConn,
                    file: cleanDir,
                    edit: false,
                    "cmd:cwd": null,
                },
            });
            refocusNode(existingPreviewBlockId);
            return;
        }
        await this.env.createBlock(
            {
                meta: {
                    view: "preview",
                    connection: nextConn,
                    file: cleanDir,
                },
            },
            false,
            false,
            "files"
        );
    }

    async open(id?: string, action: "attach" | "preview" | "team" | "devices" = "attach", explicitName?: string) {
        const conn = globalStore.get(this.connection);
        const fullConfig = globalStore.get(this.env.atoms.fullConfigAtom);
        const connCfg = conn ? fullConfig?.connections?.[conn] : undefined;
        const relayEp = (connCfg?.["relay:endpoint"] ?? "").trim();
        const hostLabel = conn
            ? (connCfg?.["display:name"] ?? "").trim() ||
              (connCfg?.["ssh:hostname"] ?? "").trim() ||
              relayEp ||
              conn
            : uiText("This computer", "本机");
        const matchedSession = id ? globalStore.get(this.sessions).find((s) => s.id === id) : undefined;
        const sessionName = (explicitName ?? matchedSession?.name ?? "").trim();
        const resolvedHelper = relayEp || globalStore.get(this.helper);
        await this.env.createBlock(
            sessionTerminal(resolvedHelper, conn, id, action, { sessionName, hostLabel }),
            false,
            false,
            "preview"
        );
    }

    async create() {
        const requestedName = globalStore.get(this.name);
        const item = await this.env.rpc.SessionCreateCommand(
            TabRpcClient,
            {
                connection: globalStore.get(this.connection),
                name: requestedName,
                cwd: globalStore.get(this.cwd),
            },
            { timeout: 30000 }
        );
        await this.refresh();
        await this.open(item.id, "attach", item.name || requestedName);
    }
}
