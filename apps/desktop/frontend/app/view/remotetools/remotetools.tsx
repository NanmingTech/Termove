// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { Tooltip } from "@/app/element/tooltip";
import { uiText, useUiText } from "@/app/store/ui-language";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { savedSessionConnections } from "@/app/view/sessions/sessionconfig";
import type { TermoveEnv } from "@/app/waveenv/waveenv";
import { cn } from "@/util/util";
import { atom, useAtomValue } from "jotai";
import { useEffect, useState } from "react";
import { CommandTool } from "./command-tool";
import { ConnectTool } from "./connect-tool";
import "./remotetools.scss";
import { Transfers } from "./transfers";
import { TunnelTool } from "./tunnel-tool";

type RemoteTabId = "Files" | "SSH tunnels" | "Run command" | "Connect";

function shortConfigName(filePath: string): string {
    const parts = filePath.split(/[\\/]/).filter(Boolean);
    return parts.length > 0 ? parts[parts.length - 1] : filePath;
}

const EmptyFullConfigAtom = atom<FullConfigType>(null);
const EmptyConnStatusAtom = atom<ConnStatus[]>([]);

export type SftpEditorDirtyState = { dirty: boolean; saving: boolean };

export class RemoteToolsModel implements ViewModel {
    viewType = "remotetools";
    viewName = atom("Remote Ops");
    viewIcon = atom("network-wired");
    env: TermoveEnv;
    editorStates = new Map<string, SftpEditorDirtyState>();
    transferBusy = false;
    constructor({ waveEnv }: ViewModelInitType) {
        this.env = waveEnv;
    }
    get viewComponent(): ViewComponent {
        return RemoteTools;
    }
    setEditorState = (id: string, state: SftpEditorDirtyState | null) => {
        if (state == null || (!state.dirty && !state.saving)) {
            this.editorStates.delete(id);
        } else {
            this.editorStates.set(id, state);
        }
    };
    setTransferBusy = (busy: boolean) => {
        this.transferBusy = busy;
    };
    hasSavingEditors(): boolean {
        for (const state of this.editorStates.values()) {
            if (state.saving) return true;
        }
        return false;
    }
    hasDirtyEditors(): boolean {
        for (const state of this.editorStates.values()) {
            if (state.dirty) return true;
        }
        return false;
    }
    hasUnsavedEdits(): boolean {
        return this.hasDirtyEditors() || this.hasSavingEditors() || this.transferBusy;
    }
    confirmDiscardChanges(): boolean {
        if (this.hasSavingEditors()) {
            return false;
        }
        if (this.transferBusy && this.hasDirtyEditors()) {
            return window.confirm(
                uiText(
                    "A file transfer is running and you have unsaved SFTP edits. Cancel the transfer, discard changes, and close Remote Operations?",
                    "当前正在执行文件传输且有未保存的 SFTP 修改，确定取消传输、放弃修改并关闭远程运维面板吗？"
                )
            );
        }
        if (this.transferBusy) {
            return window.confirm(
                uiText(
                    "A file transfer is currently running. Cancel the transfer and close Remote Operations?",
                    "当前正在执行文件传输，确定取消传输并关闭远程运维面板吗？"
                )
            );
        }
        if (!this.hasDirtyEditors()) {
            return true;
        }
        return window.confirm(
            uiText(
                "You have unsaved SFTP edits. Discard changes and close Remote Operations?",
                "有尚未保存的 SFTP 修改，确定放弃修改并关闭远程运维面板吗？"
            )
        );
    }
}

function RemoteTools({ model }: { model: RemoteToolsModel }) {
    const ui = useUiText();
    const env = model.env;
    const fullConfig = useAtomValue(env.atoms?.fullConfigAtom ?? EmptyFullConfigAtom);
    const allConnStatus = useAtomValue(env.atoms?.allConnStatus ?? EmptyConnStatusAtom);
    const [tab, setTab] = useState<RemoteTabId>("Files");
    const [hosts, setHosts] = useState<string[]>([]);
    const [error, setMessage] = useState("");
    const [config, setConfig] = useState<RemoteToolResult["sshConfig"]>(null);
    const [visited, setVisited] = useState<Set<RemoteTabId>>(() => new Set(["Files"]));

    useEffect(() => {
        env.rpc
            .ConnListCommand(TabRpcClient)
            .then((all) => setHosts((all ?? []).filter((h) => h && h !== "local")))
            .catch((e) => setMessage(String(e)));
    }, [env, fullConfig?.connections]);

    const activeHosts = config ? (config.hosts ?? []) : hosts;
    const savedConnections: Record<string, ConnKeywords> = config ? {} : { ...(fullConfig?.connections ?? {}) };
    if (!config) {
        for (const status of allConnStatus ?? []) {
            const name = status?.connection;
            if (
                name &&
                name !== "local" &&
                !name.startsWith("local:") &&
                !name.includes("://") &&
                savedConnections[name] == null
            ) {
                savedConnections[name] = {};
            }
        }
    }
    const hostChoices = savedSessionConnections(activeHosts, savedConnections);

    const tabs: Array<{ id: RemoteTabId; icon: string; label: string; desc: string }> = [
        {
            id: "Files",
            icon: "fa-right-left",
            label: ui("File Transfer", "双栏传输"),
            desc: ui(
                "Copy files and folders between this computer and SSH/SFTP servers, or edit remote UTF-8 files inline.",
                "在本机与 SSH / SFTP 服务器之间双栏复制文件与目录，支持直接编辑远端 SFTP 文本文件。"
            ),
        },
        {
            id: "SSH tunnels",
            icon: "fa-route",
            label: ui("SSH Tunnels", "端口转发"),
            desc: ui(
                "Forward a remote service port through SSH to 127.0.0.1 on this computer.",
                "通过 SSH 将远端内网端口安全映射到本地 127.0.0.1，便于访问数据库或内部 Web 服务。"
            ),
        },
        {
            id: "Run command",
            icon: "fa-terminal",
            label: ui("Batch Command", "多机执行"),
            desc: ui(
                "Preview and run one command across up to 16 OpenSSH hosts sequentially, with per-host exit codes.",
                "向 1–16 台 OpenSSH 主机依次执行同一条命令，执行前先预览确认，逐台显示退出码和输出。"
            ),
        },
        {
            id: "Connect",
            icon: "fa-desktop",
            label: ui("Desktop & Serial", "远程桌面 / 串口"),
            desc: ui(
                "Open remote graphical desktops (RDP, built-in VNC, HTTPS web gateway, SSH X11) or connect to a local serial port.",
                "连接图形化远程桌面（RDP、内嵌 VNC、网页网关、SSH X11），或调试本地串口设备。"
            ),
        },
    ];

    const activeTabMeta = tabs.find((item) => item.id === tab) ?? tabs[0];

    return (
        <div className="remote-tools w-full h-full flex-1 min-w-0 min-h-0">
            <header className="shrink-0 border-b border-white/10 bg-white/[0.02] px-4 pt-3 pb-2.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-accent/25 bg-accent/15 text-accent">
                            <i className="fa fa-network-wired text-xs" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-primary leading-tight">
                                {ui("Remote Operations", "远程运维工具箱")}
                            </h3>
                            <p className="truncate text-[11px] text-secondary mt-0.5">
                                {ui(
                                    "SFTP transfer, SSH port forwarding, batch commands, remote desktop & serial",
                                    "SFTP 传文件、SSH 端口转发、多机批量命令、远程桌面与串口调试"
                                )}
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                        <Tooltip
                            content={
                                config
                                    ? ui(`Using SSH config: ${config.path}`, `当前 SSH 配置：${config.path}`)
                                    : ui("Choose a custom OpenSSH config file (default: ~/.ssh/config)", "可选用自定义 OpenSSH 配置文件（默认使用 ~/.ssh/config）")
                            }
                            placement="bottom"
                        >
                            <div className="inline-flex items-center rounded-lg border border-white/12 bg-white/[0.04] text-[11px]">
                                <button
                                    type="button"
                                    onClick={() =>
                                        env.electron
                                            .remoteTools({ op: "select-ssh-config" })
                                            .then((value) => {
                                                if (value.sshConfig) setConfig(value.sshConfig);
                                            })
                                            .catch((e) => setMessage(String(e)))
                                    }
                                    className="flex items-center gap-1.5 px-2.5 py-1 text-secondary hover:text-primary transition-colors cursor-pointer"
                                >
                                    <i className="fa fa-file-code text-[10px] text-accent/80" aria-hidden="true" />
                                    <span className="max-w-[140px] truncate">
                                        {config ? shortConfigName(config.path) : ui("SSH Config: Default", "SSH 配置：默认")}
                                    </span>
                                </button>
                                {config && (
                                    <button
                                        type="button"
                                        aria-label={ui("Use default config", "恢复默认 SSH 配置")}
                                        title={ui("Use default config", "恢复默认 SSH 配置")}
                                        onClick={() => setConfig(null)}
                                        className="border-l border-white/10 px-1.5 py-1 text-muted hover:text-primary cursor-pointer"
                                    >
                                        <i className="fa fa-xmark text-[10px]" aria-hidden="true" />
                                    </button>
                                )}
                            </div>
                        </Tooltip>

                        <Tooltip
                            content={ui("Manage saved SSH hosts and cross-device persistent sessions", "管理已保存的 SSH 主机与跨设备持久会话")}
                            placement="bottom"
                        >
                            <button
                                type="button"
                                onClick={() => void env.createBlock({ meta: { view: "sessions" } }, false, true)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1 text-[11px] text-secondary hover:bg-white/[0.1] hover:text-primary transition-colors cursor-pointer"
                            >
                                <i className="fa fa-laptop-mobile text-[10px] text-accent/80" aria-hidden="true" />
                                <span>{ui("Hosts & Sessions", "主机与会话")}</span>
                            </button>
                        </Tooltip>
                    </div>
                </div>

                <nav aria-label={ui("Remote tools", "远程工具")} className="flex flex-wrap gap-1.5">
                    {tabs.map((item) => {
                        const isActive = tab === item.id;
                        return (
                            <button
                                key={item.id}
                                type="button"
                                aria-pressed={isActive}
                                onClick={() => {
                                    setTab(item.id);
                                    setVisited((previous) => new Set([...previous, item.id]));
                                }}
                                className={cn(
                                    "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
                                    isActive
                                        ? "border-accent/45 bg-accent/15 text-accent"
                                        : "border-white/10 bg-white/[0.03] text-secondary hover:bg-white/[0.08] hover:text-primary"
                                )}
                            >
                                <i className={cn("fa text-[11px]", item.icon)} aria-hidden="true" />
                                <span>{item.label}</span>
                            </button>
                        );
                    })}
                </nav>

                <p className="text-xs text-muted leading-5">{activeTabMeta.desc}</p>
            </header>

            <div className="remote-tools-body @container">
                <div className={cn("p-4", tab === "Connect" && "h-full")}>
                    {error && (
                        <div
                            role="alert"
                            className="mb-3 flex items-start justify-between gap-2 rounded-lg border border-red-500/30 bg-red-950/40 px-3 py-2 text-xs text-red-300"
                        >
                            <span className="min-w-0 flex-1 break-words">{error}</span>
                            <button
                                type="button"
                                onClick={() => setMessage("")}
                                aria-label={ui("Dismiss error", "关闭错误")}
                                className="shrink-0 text-red-400 hover:text-red-200 cursor-pointer"
                            >
                                <i className="fa fa-xmark text-[10px]" aria-hidden="true" />
                            </button>
                        </div>
                    )}

                    <div data-remote-tab="Files" hidden={tab !== "Files"}>
                        <Transfers
                            env={env}
                            hosts={activeHosts}
                            config={config?.id}
                            onEditorStatusChange={model.setEditorState}
                            onTransferBusyChange={model.setTransferBusy}
                        />
                    </div>
                    {visited.has("SSH tunnels") && (
                        <div data-remote-tab="SSH tunnels" hidden={tab !== "SSH tunnels"}>
                            <TunnelTool
                                env={env}
                                hosts={activeHosts}
                                hostChoices={hostChoices}
                                visible={tab === "SSH tunnels"}
                                config={config?.id}
                            />
                        </div>
                    )}
                    {visited.has("Run command") && (
                        <div data-remote-tab="Run command" hidden={tab !== "Run command"}>
                            <CommandTool env={env} hosts={activeHosts} hostChoices={hostChoices} config={config?.id} />
                        </div>
                    )}
                    {visited.has("Connect") && (
                        <div data-remote-tab="Connect" hidden={tab !== "Connect"} className="h-full">
                            <ConnectTool env={env} hosts={activeHosts} hostChoices={hostChoices} config={config?.path} />
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
