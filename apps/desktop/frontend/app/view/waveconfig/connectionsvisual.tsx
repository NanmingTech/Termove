// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { useUiText } from "@/app/store/ui-language";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { isLocalConnName } from "@/util/util";
import { useAtomValue, useSetAtom } from "jotai";
import { useEffect, useState } from "react";
import type { TermoveConfigViewModel } from "./waveconfig-model";

const fieldClass =
    "mt-1 w-full rounded border border-white/20 bg-black/20 px-2.5 py-1.5 text-sm text-primary placeholder:text-muted-foreground/60 focus:border-accent focus:outline-none";
const btnClass =
    "cursor-pointer rounded border border-white/20 px-3 py-1 text-xs font-medium text-primary hover:bg-white/10 disabled:opacity-50";
const primaryBtnClass =
    "cursor-pointer rounded bg-accent/85 px-3.5 py-1.5 text-xs font-medium text-primary hover:bg-accent disabled:opacity-50";

export function parseListInput(raw: string): string[] {
    return raw
        .split(/[\n,]+/)
        .map((item) => item.trim())
        .filter(Boolean);
}

export function formatEndpointSummary(key: string, cfg: ConnKeywords): string {
    const host = cfg?.["ssh:hostname"]?.trim();
    if (!host) {
        if (cfg?.["relay:endpoint"]) {
            return String(cfg["relay:endpoint"]);
        }
        return key;
    }
    const user = cfg?.["ssh:user"]?.trim();
    const port = cfg?.["ssh:port"] != null ? String(cfg["ssh:port"]).trim() : "";
    const formattedHost = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
    const portPart = port && port !== "22" ? `:${port}` : port === "22" ? ":22" : "";
    return `${user ? `${user}@` : ""}${formattedHost}${portPart}`;
}

export function tryExtractUserHostPort(alias: string): { user?: string; host?: string; port?: string } {
    const trimmed = alias.trim();
    if (!trimmed || trimmed.startsWith("wsl://") || /\s/.test(trimmed)) {
        return {};
    }
    let rest = trimmed;
    let user: string | undefined;
    const atIdx = rest.lastIndexOf("@");
    if (atIdx > 0) {
        user = rest.slice(0, atIdx);
        rest = rest.slice(atIdx + 1);
    } else {
        return {};
    }
    if (!rest) {
        return { user };
    }
    if (rest.startsWith("[")) {
        const closeIdx = rest.indexOf("]");
        if (closeIdx > 1) {
            const host = rest.slice(1, closeIdx);
            const after = rest.slice(closeIdx + 1);
            const port = after.startsWith(":") ? after.slice(1) : undefined;
            return { user, host, port };
        }
    }
    const colonParts = rest.split(":");
    if (colonParts.length === 2 && /^\d+$/.test(colonParts[1])) {
        return { user, host: colonParts[0], port: colonParts[1] };
    }
    if (colonParts.length === 1) {
        return { user, host: rest };
    }
    return { user };
}

export function ConnectionsVisualContent({ model }: { model: TermoveConfigViewModel }) {
    const t = useUiText();
    const raw = useAtomValue(model.fileContentAtom);
    const saving = useAtomValue(model.isSavingAtom);
    const setActiveTab = useSetAtom(model.activeTabAtom);

    const [secrets, setSecrets] = useState<string[]>([]);
    const [editingKey, setEditingKey] = useState<string | null>(null);
    const [deletingKey, setDeletingKey] = useState<string>("");
    const [showExample, setShowExample] = useState<boolean>(false);
    const [error, setError] = useState<string>("");
    const [statusMsg, setStatusMsg] = useState<string>("");

    const [alias, setAlias] = useState<string>("");
    const [displayName, setDisplayName] = useState<string>("");
    const [hostname, setHostname] = useState<string>("");
    const [user, setUser] = useState<string>("");
    const [port, setPort] = useState<string>("22");
    const [identityFiles, setIdentityFiles] = useState<string>("");
    const [passwordSecret, setPasswordSecret] = useState<string>("");
    const [proxyJump, setProxyJump] = useState<string>("");
    const [wshEnabled, setWshEnabled] = useState<boolean>(true);

    useEffect(() => {
        let active = true;
        model.env.rpc
            .GetSecretsNamesCommand(TabRpcClient)
            .then((items) => {
                if (active) {
                    setSecrets(items ?? []);
                }
            })
            .catch(() => {
                // Secrets backend may be unavailable on headless Linux without keyring; keep optional dropdown usable
            });
        return () => {
            active = false;
        };
    }, [model]);

    let connections: Record<string, ConnKeywords>;
    try {
        connections = JSON.parse(raw?.trim() || "{}");
        if (!connections || Array.isArray(connections) || typeof connections !== "object") {
            throw new Error("not-object");
        }
    } catch {
        return (
            <div className="flex flex-col gap-3 p-4">
                <p className="text-sm text-warning">
                    {t(
                        "connections.json contains invalid JSON syntax. Switch to Raw JSON to fix syntax errors before using the visual editor.",
                        "connections.json 存在 JSON 语法错误。请先切换到「原始 JSON」修正语法错误，再使用可视化配置。"
                    )}
                </p>
                <div>
                    <button type="button" className={btnClass} onClick={() => setActiveTab("json")}>
                        {t("Open Raw JSON", "打开原始 JSON")}
                    </button>
                </div>
            </div>
        );
    }

    function openAddForm() {
        setAlias("");
        setDisplayName("");
        setHostname("");
        setUser("");
        setPort("22");
        setIdentityFiles("");
        setPasswordSecret("");
        setProxyJump("");
        setWshEnabled(true);
        setError("");
        setStatusMsg("");
        setDeletingKey("");
        setEditingKey("");
    }

    function openEditForm(key: string) {
        const cfg = connections[key] ?? {};
        setAlias(key);
        setDisplayName(cfg["display:name"] ?? "");
        setHostname(cfg["ssh:hostname"] ?? (!key.startsWith("wsl://") ? (tryExtractUserHostPort(key).host ?? "") : ""));
        setUser(cfg["ssh:user"] ?? (!key.startsWith("wsl://") ? (tryExtractUserHostPort(key).user ?? "") : ""));
        setPort(cfg["ssh:port"] != null ? String(cfg["ssh:port"]) : "22");
        setIdentityFiles(Array.isArray(cfg["ssh:identityfile"]) ? cfg["ssh:identityfile"].join(", ") : "");
        setPasswordSecret(cfg["ssh:passwordsecretname"] ?? "");
        setProxyJump(Array.isArray(cfg["ssh:proxyjump"]) ? cfg["ssh:proxyjump"].join(", ") : "");
        setWshEnabled(cfg["conn:wshenabled"] ?? true);
        setError("");
        setStatusMsg("");
        setDeletingKey("");
        setEditingKey(key);
    }

    async function persistConnections(next: Record<string, ConnKeywords>, savedLabel?: string) {
        globalStore.set(model.fileContentAtom, JSON.stringify(next, null, 2));
        model.markAsEdited();
        await model.saveFile();
        if (!globalStore.get(model.validationErrorAtom) && !globalStore.get(model.errorMessageAtom)) {
            setEditingKey(null);
            setDeletingKey("");
            setError("");
            if (savedLabel) {
                setStatusMsg(savedLabel);
            }
        }
    }

    function handleAliasBlur() {
        const parsed = tryExtractUserHostPort(alias);
        if (parsed.user && !user.trim()) {
            setUser(parsed.user);
        }
        if (parsed.host && !hostname.trim()) {
            setHostname(parsed.host);
        }
        if (parsed.port && (!port.trim() || port.trim() === "22")) {
            setPort(parsed.port);
        }
    }

    function handleSaveHost() {
        const trimmedAlias = alias.trim();
        if (!trimmedAlias) {
            setError(
                t(
                    "Enter a connection alias or user@host identifier (for example: prod-web or ubuntu@192.168.1.50).",
                    "请填写连接标识或别名（例如 prod-web 或 ubuntu@192.168.1.50）。"
                )
            );
            return;
        }
        if (/\s/.test(trimmedAlias)) {
            setError(
                t(
                    "Connection alias cannot contain spaces. Use hyphens or underscores instead (for example: prod-web).",
                    "连接标识不能包含空格，请使用连字符或下划线（例如 prod-web）。"
                )
            );
            return;
        }
        if (isLocalConnName(trimmedAlias) || trimmedAlias === "local" || trimmedAlias.startsWith("local:")) {
            setError(
                t(
                    `"${trimmedAlias}" is reserved for local connections. Choose another connection alias.`,
                    `“${trimmedAlias}”为本机保留名称，请换一个连接标识。`
                )
            );
            return;
        }
        if (trimmedAlias.startsWith("wsl://")) {
            setError(
                t(
                    'SSH host aliases cannot start with "wsl://". Use Raw JSON for WSL distro overrides.',
                    "SSH 主机标识不能以 wsl:// 开头；如需覆盖 WSL 配置请使用「原始 JSON」。"
                )
            );
            return;
        }
        if ((editingKey === "" || editingKey !== trimmedAlias) && Object.prototype.hasOwnProperty.call(connections, trimmedAlias)) {
            setError(
                t(
                    `Connection "${trimmedAlias}" already exists. Edit the existing host or choose a different alias.`,
                    `连接标识“${trimmedAlias}”已存在，请直接编辑该主机或换一个名称。`
                )
            );
            return;
        }

        const extracted = tryExtractUserHostPort(trimmedAlias);
        const resolvedHost = hostname.trim() || extracted.host || "";
        if (!resolvedHost) {
            setError(
                t(
                    "Enter the SSH server hostname or IP address (for example: 192.168.1.50 or server.example.com).",
                    "请填写 SSH 主机地址（IP 或域名，例如 192.168.1.50 或 server.example.com）。"
                )
            );
            return;
        }
        if (/^[a-z][a-z0-9+.-]*:\/\//i.test(resolvedHost) || /\s/.test(resolvedHost)) {
            setError(
                t(
                    "Enter only the hostname or IP address without a URL scheme (such as ssh://) or spaces.",
                    "请只填写主机域名或 IP 地址，不要包含 ssh:// 前缀或空格。"
                )
            );
            return;
        }

        const trimmedPort = port.trim() || extracted.port || "";
        if (trimmedPort !== "") {
            const portNum = Number(trimmedPort);
            if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
                setError(
                    t(
                        "SSH port must be a whole number between 1 and 65535 (default is 22).",
                        "SSH 端口必须是 1 到 65535 之间的整数（默认为 22）。"
                    )
                );
                return;
            }
        }

        const resolvedUser = user.trim() || extracted.user || "";
        const identityList = parseListInput(identityFiles);
        const proxyJumpList = parseListInput(proxyJump);

        const previousEntry = (editingKey ? connections[editingKey] : undefined) ?? {};
        const nextEntry: ConnKeywords = {
            ...previousEntry,
            "ssh:hostname": resolvedHost,
        };

        if (displayName.trim()) {
            nextEntry["display:name"] = displayName.trim();
        } else {
            delete nextEntry["display:name"];
        }

        if (resolvedUser) {
            nextEntry["ssh:user"] = resolvedUser;
        } else {
            delete nextEntry["ssh:user"];
        }

        if (trimmedPort && trimmedPort !== "22") {
            nextEntry["ssh:port"] = String(Number(trimmedPort));
        } else if (trimmedPort === "22" && previousEntry["ssh:port"] != null) {
            nextEntry["ssh:port"] = "22";
        } else {
            delete nextEntry["ssh:port"];
        }

        if (identityList.length > 0) {
            nextEntry["ssh:identityfile"] = identityList;
        } else {
            delete nextEntry["ssh:identityfile"];
        }

        if (passwordSecret.trim()) {
            nextEntry["ssh:passwordsecretname"] = passwordSecret.trim();
        } else {
            delete nextEntry["ssh:passwordsecretname"];
        }

        if (proxyJumpList.length > 0) {
            nextEntry["ssh:proxyjump"] = proxyJumpList;
        } else {
            delete nextEntry["ssh:proxyjump"];
        }

        if (!wshEnabled) {
            nextEntry["conn:wshenabled"] = false;
        } else if (previousEntry["conn:wshenabled"] !== undefined) {
            nextEntry["conn:wshenabled"] = true;
        }

        const nextConnections: Record<string, ConnKeywords> = {};
        if (editingKey && editingKey !== trimmedAlias) {
            for (const [k, v] of Object.entries(connections)) {
                if (k === editingKey) {
                    nextConnections[trimmedAlias] = nextEntry;
                } else {
                    nextConnections[k] = v;
                }
            }
        } else {
            Object.assign(nextConnections, connections, { [trimmedAlias]: nextEntry });
        }

        const labelForToast = displayName.trim() || trimmedAlias;
        void persistConnections(
            nextConnections,
            t(
                `Saved SSH host "${labelForToast}". You can now select it from any connection menu.`,
                `已保存 SSH 主机“${labelForToast}”，现在可在终端、文件与远程连接列表中直接选用。`
            )
        );
    }

    const entries = Object.entries(connections).filter(([, cfg]) => cfg && typeof cfg === "object" && !Array.isArray(cfg));

    return (
        <section className="flex h-full flex-col gap-4 overflow-auto p-4">
            <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-white/15 bg-white/[0.02] p-3.5">
                <div className="flex max-w-2xl flex-col gap-1">
                    <h3 className="text-sm font-semibold text-primary">
                        {t("SSH Hosts & Connections", "SSH 主机与远程连接")}
                    </h3>
                    <p className="text-xs leading-relaxed text-secondary">
                        {t(
                            "Add commonly used SSH servers without writing JSON. Saved hosts appear automatically in Terminal, Files, and Remote Ops connection menus, and remain fully compatible with ~/.ssh/config and Raw JSON.",
                            "无需手写 JSON 即可添加和管理常用 SSH 服务器。保存后的主机会自动出现在终端、文件面板与远程运维的连接列表中，并完全兼容本机 ~/.ssh/config 与「原始 JSON」编辑。"
                        )}
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        className={btnClass}
                        onClick={() => setShowExample((prev) => !prev)}
                    >
                        {showExample
                            ? t("Hide Guide & Example", "收起字段说明与示例")
                            : t("Field Guide & Example", "查看字段说明与示例")}
                    </button>
                    {editingKey === null && (
                        <button
                            type="button"
                            className={primaryBtnClass}
                            disabled={saving}
                            onClick={openAddForm}
                        >
                            <i className="fa-solid fa-plus mr-1.5" aria-hidden="true" />
                            {t("Add SSH Host", "添加 SSH 主机")}
                        </button>
                    )}
                </div>
            </div>

            {showExample && (
                <div className="flex flex-col gap-2 rounded-lg border border-accent/30 bg-accent/[0.06] p-3.5 text-xs">
                    <div className="font-semibold text-primary">
                        {t("Common SSH Host Fields & JSON Example", "常用 SSH 主机字段说明与配置示例")}
                    </div>
                    <ul className="list-disc space-y-1 pl-4 text-secondary">
                        <li>
                            <strong>{t("Connection alias", "连接标识")}</strong>:{" "}
                            {t(
                                'Unique key such as "prod-web" or "ubuntu@192.168.1.50".',
                                "在连接菜单中使用的唯一键名，例如 prod-web 或 ubuntu@192.168.1.50。"
                            )}
                        </li>
                        <li>
                            <strong>{t("Hostname & User & Port", "主机地址、用户名与端口")}</strong>:{" "}
                            {t(
                                "Maps to ssh:hostname, ssh:user, and ssh:port (string, default \"22\").",
                                "对应 ssh:hostname（域名或 IP）、ssh:user（登录名）与 ssh:port（字符串格式端口号，默认 \"22\"）。"
                            )}
                        </li>
                        <li>
                            <strong>{t("Authentication & Jump Host", "认证方式与跳板机")}</strong>:{" "}
                            {t(
                                "Use ssh:identityfile for key paths (e.g. ~/.ssh/id_ed25519), ssh:passwordsecretname for a Secret name, and ssh:proxyjump for bastion hosts.",
                                "支持私钥路径（ssh:identityfile，如 ~/.ssh/id_ed25519）、已保存密码凭据（ssh:passwordsecretname）以及跳板机（ssh:proxyjump）。"
                            )}
                        </li>
                    </ul>
                    <pre className="overflow-x-auto rounded bg-black/35 p-2.5 font-mono text-[11px] leading-relaxed text-primary select-text">
                        {`{
  "prod-web": {
    "display:name": "${t("Production Web", "生产服务器")}",
    "ssh:hostname": "192.168.1.50",
    "ssh:user": "ubuntu",
    "ssh:port": "22",
    "ssh:identityfile": ["~/.ssh/id_ed25519"]
  }
}`}
                    </pre>
                </div>
            )}

            {statusMsg && (
                <div
                    role="status"
                    className="flex items-center justify-between rounded border border-accent/40 bg-accent/10 px-3 py-2 text-xs text-primary"
                >
                    <span>
                        <i className="fa-solid fa-circle-check mr-1.5 text-accent" aria-hidden="true" />
                        {statusMsg}
                    </span>
                    <button
                        type="button"
                        className="cursor-pointer px-1 text-secondary hover:text-primary"
                        aria-label={t("Dismiss", "关闭提示")}
                        onClick={() => setStatusMsg("")}
                    >
                        ✕
                    </button>
                </div>
            )}

            {editingKey !== null ? (
                <form
                    className="flex flex-col gap-3.5 rounded-lg border border-white/20 bg-white/[0.02] p-4"
                    onSubmit={(e) => {
                        e.preventDefault();
                        handleSaveHost();
                    }}
                >
                    <div className="flex items-center justify-between border-b border-white/10 pb-2">
                        <h4 className="text-sm font-semibold text-primary">
                            {editingKey === ""
                                ? t("Add SSH Host", "添加 SSH 主机")
                                : t(`Edit SSH Host (${editingKey})`, `编辑 SSH 主机（${editingKey}）`)}
                        </h4>
                    </div>

                    <div className="grid grid-cols-1 gap-3.5 @w600:grid-cols-2">
                        <label className="flex flex-col text-xs font-medium text-primary">
                            <span>{t("Connection alias / ID *", "连接标识 / 别名 *")}</span>
                            <input
                                autoFocus
                                type="text"
                                className={fieldClass}
                                value={alias}
                                placeholder={t("e.g. prod-web or ubuntu@192.168.1.50", "例如：prod-web 或 ubuntu@192.168.1.50")}
                                onChange={(e) => setAlias(e.target.value)}
                                onBlur={handleAliasBlur}
                            />
                            <span className="mt-1 text-[11px] font-normal text-secondary">
                                {t(
                                    "Unique name used to identify this connection. Entering user@host will prefill the fields below.",
                                    "用于标识此主机的唯一名称；若输入 user@host 格式会自动帮您填入下方用户名与地址。"
                                )}
                            </span>
                        </label>

                        <label className="flex flex-col text-xs font-medium text-primary">
                            <span>{t("Display name (optional)", "显示名称（可选）")}</span>
                            <input
                                type="text"
                                className={fieldClass}
                                value={displayName}
                                placeholder={t("e.g. Production Web Server", "例如：华东生产服务器 / Mac mini")}
                                onChange={(e) => setDisplayName(e.target.value)}
                            />
                            <span className="mt-1 text-[11px] font-normal text-secondary">
                                {t(
                                    "Friendly label shown in connection dropdown menus.",
                                    "在连接选择菜单中展示的易读名称，方便区分多台主机。"
                                )}
                            </span>
                        </label>

                        <label className="flex flex-col text-xs font-medium text-primary">
                            <span>{t("Hostname or IP address *", "主机地址（域名或 IP）*")}</span>
                            <input
                                type="text"
                                className={fieldClass}
                                value={hostname}
                                placeholder={t("e.g. 192.168.1.50 or dev.example.com", "例如：192.168.1.50 或 dev.example.com")}
                                onChange={(e) => setHostname(e.target.value)}
                            />
                            <span className="mt-1 text-[11px] font-normal text-secondary">
                                {t(
                                    "Server IPv4, IPv6, or domain name (without ssh://).",
                                    "填写 SSH 服务器的 IPv4、IPv6 地址或域名（无需加 ssh://）。"
                                )}
                            </span>
                        </label>

                        <div className="grid grid-cols-3 gap-2.5">
                            <label className="col-span-2 flex flex-col text-xs font-medium text-primary">
                                <span>{t("SSH username", "SSH 用户名")}</span>
                                <input
                                    type="text"
                                    className={fieldClass}
                                    value={user}
                                    placeholder={t("e.g. ubuntu, root", "例如：ubuntu、root")}
                                    onChange={(e) => setUser(e.target.value)}
                                />
                                <span className="mt-1 text-[11px] font-normal text-secondary">
                                    {t(
                                        "Remote login user (optional if set in ~/.ssh/config).",
                                        "远端登录账号；留空时使用系统默认账号或 ~/.ssh/config 配置。"
                                    )}
                                </span>
                            </label>

                            <label className="col-span-1 flex flex-col text-xs font-medium text-primary">
                                <span>{t("SSH port", "SSH 端口")}</span>
                                <input
                                    type="text"
                                    inputMode="numeric"
                                    className={fieldClass}
                                    value={port}
                                    placeholder="22"
                                    onChange={(e) => setPort(e.target.value)}
                                />
                                <span className="mt-1 text-[11px] font-normal text-secondary">
                                    {t("Default 22", "默认 22")}
                                </span>
                            </label>
                        </div>

                        <label className="flex flex-col text-xs font-medium text-primary">
                            <span>{t("Private key file (optional)", "私钥文件路径（可选）")}</span>
                            <input
                                type="text"
                                className={fieldClass}
                                value={identityFiles}
                                placeholder={t("e.g. ~/.ssh/id_ed25519", "例如：~/.ssh/id_ed25519")}
                                onChange={(e) => setIdentityFiles(e.target.value)}
                            />
                            <span className="mt-1 text-[11px] font-normal text-secondary">
                                {t(
                                    "Local private key path. Separate multiple key files with commas; leave blank to use default keys / SSH agent.",
                                    "本机私钥文件路径（多个路径用逗号分隔）；留空则自动使用默认密钥或 SSH Agent。"
                                )}
                            </span>
                        </label>

                        <label className="flex flex-col text-xs font-medium text-primary">
                            <span>{t("Password from Secrets (optional)", "密码凭据（可选）")}</span>
                            <select
                                className={fieldClass}
                                value={passwordSecret}
                                onChange={(e) => setPasswordSecret(e.target.value)}
                            >
                                <option value="">
                                    {t("No saved password (use key or prompt)", "不使用已保存密码（使用密钥或连接时询问）")}
                                </option>
                                {Array.from(new Set([...secrets, ...(passwordSecret ? [passwordSecret] : [])])).map(
                                    (secretName) => (
                                        <option key={secretName} value={secretName}>
                                            {secretName}
                                        </option>
                                    )
                                )}
                            </select>
                            <span className="mt-1 text-[11px] font-normal text-secondary">
                                {t(
                                    "Select a password stored securely under Secrets so plaintext passwords never appear in connections.json.",
                                    "可先在左侧「凭据」页安全保存密码，再在此选用，避免明文密码写入配置文件。"
                                )}
                            </span>
                        </label>

                        <label className="flex flex-col text-xs font-medium text-primary @w600:col-span-2">
                            <span>{t("Jump host / ProxyJump (optional)", "SSH 跳板机 / 堡垒机（可选）")}</span>
                            <input
                                type="text"
                                className={fieldClass}
                                value={proxyJump}
                                placeholder={t("e.g. bastion@10.0.0.1:22", "例如：bastion@10.0.0.1:22")}
                                onChange={(e) => setProxyJump(e.target.value)}
                            />
                            <span className="mt-1 text-[11px] font-normal text-secondary">
                                {t(
                                    "Route SSH through one or more bastion hosts (comma-separated).",
                                    "通过跳板机中转连接内网服务器；多级跳板可用逗号按顺序分隔。"
                                )}
                            </span>
                        </label>
                    </div>

                    <label className="flex cursor-pointer items-start gap-2 rounded border border-white/10 bg-black/15 p-2.5 text-xs">
                        <input
                            type="checkbox"
                            className="mt-0.5 cursor-pointer"
                            checked={wshEnabled}
                            onChange={(e) => setWshEnabled(e.target.checked)}
                        />
                        <span className="flex flex-col gap-0.5">
                            <span className="font-medium text-primary">
                                {t("Enable Termove remote helper (wsh)", "启用 Termove 远程增强组件（wsh）")}
                            </span>
                            <span className="text-[11px] text-secondary">
                                {t(
                                    "Recommended for Linux and macOS servers to enable cross-device Files browsing, editing, and Git management. Uncheck for restricted or terminal-only hosts.",
                                    "推荐 Linux 与 macOS 远端主机开启，以支持跨设备文件浏览、编辑与 Git 仓库管理；受限环境或仅需纯终端时可取消勾选。"
                                )}
                            </span>
                        </span>
                    </label>

                    {error && (
                        <p
                            role="alert"
                            className="rounded border border-red-400/40 bg-red-500/15 px-3 py-2 text-xs text-red-200"
                        >
                            {error}
                        </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button type="submit" className={primaryBtnClass} disabled={saving}>
                            {saving
                                ? t("Saving…", "正在保存…")
                                : editingKey === ""
                                  ? t("Save SSH Host", "保存 SSH 主机")
                                  : t("Save Changes", "保存更改")}
                        </button>
                        <button
                            type="button"
                            className={btnClass}
                            disabled={saving}
                            onClick={() => {
                                setEditingKey(null);
                                setError("");
                            }}
                        >
                            {t("Cancel", "取消")}
                        </button>
                    </div>
                </form>
            ) : entries.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-white/20 bg-white/[0.015] px-6 py-10 text-center">
                    <i className="fa-solid fa-server text-2xl text-secondary" aria-hidden="true" />
                    <div className="flex max-w-md flex-col gap-1">
                        <div className="text-sm font-semibold text-primary">
                            {t("No SSH hosts configured in connections.json yet", "尚未在 connections.json 中配置 SSH 主机")}
                        </div>
                        <p className="text-xs leading-relaxed text-secondary">
                            {t(
                                "Click \"Add SSH Host\" to configure a server with guided fields, or Termove will also automatically discover hosts from your local ~/.ssh/config.",
                                "点击下方「添加 SSH 主机」即可按表单提示完成服务器配置；此外 Termove 也会自动识别您本机 ~/.ssh/config 中的主机。"
                            )}
                        </p>
                    </div>
                    <button type="button" className={primaryBtnClass} disabled={saving} onClick={openAddForm}>
                        <i className="fa-solid fa-plus mr-1.5" aria-hidden="true" />
                        {t("Add SSH Host", "添加 SSH 主机")}
                    </button>
                </div>
            ) : (
                <div className="flex flex-col gap-2.5">
                    {entries.map(([key, cfg]) => {
                        const isWsl = key.startsWith("wsl://");
                        const isRelayOnly = !cfg["ssh:hostname"] && Boolean(cfg["relay:endpoint"]);
                        const title = cfg["display:name"]?.trim() || key;
                        const endpoint = formatEndpointSummary(key, cfg);
                        const identityCount = Array.isArray(cfg["ssh:identityfile"])
                            ? cfg["ssh:identityfile"].length
                            : 0;
                        const jumpCount = Array.isArray(cfg["ssh:proxyjump"]) ? cfg["ssh:proxyjump"].length : 0;
                        const wshOff = cfg["conn:wshenabled"] === false;

                        return (
                            <div
                                key={key}
                                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/15 bg-white/[0.02] p-3"
                            >
                                <div className="flex min-w-0 flex-1 flex-col gap-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-semibold text-sm text-primary">{title}</span>
                                        {title !== key && (
                                            <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[11px] text-secondary">
                                                {key}
                                            </span>
                                        )}
                                        {isWsl && (
                                            <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[11px] text-accent">
                                                {t("WSL Distro", "WSL 发行版")}
                                            </span>
                                        )}
                                        {isRelayOnly && (
                                            <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[11px] text-accent">
                                                {t("Relay", "中继连接")}
                                            </span>
                                        )}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-secondary">
                                        <span className="font-mono">{endpoint}</span>
                                        {identityCount > 0 && (
                                            <span>
                                                {t(
                                                    `Key: ${cfg["ssh:identityfile"].join(", ")}`,
                                                    `私钥：${cfg["ssh:identityfile"].join(", ")}`
                                                )}
                                            </span>
                                        )}
                                        {cfg["ssh:passwordsecretname"] && (
                                            <span>
                                                {t(
                                                    `Password secret: ${cfg["ssh:passwordsecretname"]}`,
                                                    `密码凭据：${cfg["ssh:passwordsecretname"]}`
                                                )}
                                            </span>
                                        )}
                                        {jumpCount > 0 && (
                                            <span>
                                                {t(
                                                    `Jump: ${cfg["ssh:proxyjump"].join(" -> ")}`,
                                                    `跳板机：${cfg["ssh:proxyjump"].join(" -> ")}`
                                                )}
                                            </span>
                                        )}
                                        {wshOff && (
                                            <span>{t("Remote helper: Off", "远程增强 (wsh)：已关闭")}</span>
                                        )}
                                    </div>
                                </div>

                                <div className="flex shrink-0 flex-wrap items-center gap-2">
                                    {!isWsl && !isRelayOnly ? (
                                        <button
                                            type="button"
                                            className={btnClass}
                                            disabled={saving}
                                            onClick={() => openEditForm(key)}
                                        >
                                            {t("Edit", "编辑")}
                                        </button>
                                    ) : (
                                        <button
                                            type="button"
                                            className={btnClass}
                                            disabled={saving}
                                            onClick={() => setActiveTab("json")}
                                        >
                                            {t("Edit in JSON", "在 JSON 中编辑")}
                                        </button>
                                    )}
                                    {deletingKey === key ? (
                                        <>
                                            <button
                                                type="button"
                                                className="cursor-pointer rounded border border-red-400/50 bg-red-500/20 px-3 py-1 text-xs font-medium text-red-200 hover:bg-red-500/30"
                                                disabled={saving}
                                                onClick={() => {
                                                    const next = { ...connections };
                                                    delete next[key];
                                                    void persistConnections(
                                                        next,
                                                        t(`Removed "${title}".`, `已移除“${title}”。`)
                                                    );
                                                }}
                                            >
                                                {t("Confirm removal", "确认移除")}
                                            </button>
                                            <button
                                                type="button"
                                                className={btnClass}
                                                onClick={() => setDeletingKey("")}
                                            >
                                                {t("Cancel", "取消")}
                                            </button>
                                        </>
                                    ) : (
                                        <button
                                            type="button"
                                            className={btnClass}
                                            disabled={saving}
                                            onClick={() => setDeletingKey(key)}
                                        >
                                            {t("Remove…", "移除…")}
                                        </button>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </section>
    );
}
