// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { useUiText } from "@/app/store/ui-language";
import type { TermoveEnv } from "@/app/waveenv/waveenv";
import { cn } from "@/util/util";
import { atom, useAtomValue } from "jotai";
import { lazy, Suspense, useState } from "react";
import {
    type HostChoice,
    HostField,
    port,
    RemoteDangerBtnClass,
    RemoteInputClass,
    RemotePrimaryBtnClass,
    RemoteSecondaryBtnClass,
    RemoteSelectClass,
    useRemoteAction,
} from "./remote-form";

const VncScreen = lazy(() => import("./vnc").then((m) => ({ default: m.VncScreen })));

const EmptyFullConfigAtom = atom<FullConfigType>(null);

function quote(value: string, windows: boolean) {
    return "'" + value.replace(/'/g, windows ? "''" : "'\\''") + "'";
}

function toWslPathIfNeeded(filePath: string, useWsl: boolean): string {
    if (!useWsl || !filePath) return filePath;
    return filePath
        .replace(/^([a-z]):/i, (_, drive: string) => "/mnt/" + drive.toLowerCase())
        .split("\\")
        .join("/");
}

function isValidIpv6Literal(raw: string): boolean {
    const inner = raw.startsWith("[") && raw.endsWith("]") ? raw.slice(1, -1) : raw;
    if (!inner || !/^[0-9a-fA-F:.]+$/.test(inner)) return false;
    const colonCount = (inner.match(/:/g) ?? []).length;
    return colonCount >= 2 && colonCount <= 7 && !inner.includes(":::");
}

function isValidHostEndpoint(raw: string): boolean {
    if (!raw) return false;
    if (/^[a-zA-Z0-9_][a-zA-Z0-9._-]{0,252}$/.test(raw)) return true;
    return isValidIpv6Literal(raw);
}

function isValidSshTarget(raw: string): boolean {
    if (!raw) return false;
    const at = raw.lastIndexOf("@");
    const userPart = at >= 0 ? raw.slice(0, at) : "";
    const hostPart = at >= 0 ? raw.slice(at + 1) : raw;
    if (at >= 0 && !/^[a-zA-Z0-9_][\w.@-]{0,63}$/.test(userPart)) return false;
    return isValidHostEndpoint(hostPart);
}

type Preset = {
    name: string;
    protocol: string;
    host: string;
    port: string;
    gateway: string;
    serial: string;
    baud: string;
    client: string;
};

const CommonBaudRates = ["9600", "19200", "38400", "57600", "115200", "230400"];

export function ConnectTool({
    env,
    hosts,
    hostChoices,
    config,
}: {
    env: TermoveEnv;
    hosts: string[];
    hostChoices?: HostChoice[];
    config?: string;
}) {
    const ui = useUiText();
    const fullConfig = useAtomValue(env.atoms?.fullConfigAtom ?? EmptyFullConfigAtom);
    const [host, setHost] = useState("");
    const [networkPort, setNetworkPort] = useState("3389");
    const [protocol, setProtocol] = useState("RDP");
    const [vnc, setVnc] = useState<{ host: string; port: number }>(null);
    const [gateway, setGateway] = useState("");
    const [serial, setSerial] = useState("");
    const [ports, setPorts] = useState<string[]>([]);
    const [presetName, setPresetName] = useState("");
    const [showSavePreset, setShowSavePreset] = useState(false);
    const [presets, setPresets] = useState<Preset[]>(() => {
        try {
            const data = JSON.parse(localStorage.getItem("termove:remote-presets") || "[]");
            return Array.isArray(data) ? data : [];
        } catch {
            return [];
        }
    });
    const [x11Client, setX11Client] = useState(env.isWindows() ? "WSLg" : "System OpenSSH");
    const [baud, setBaud] = useState("115200");
    const { busy, message, setMessage, action } = useRemoteAction();
    const api = env.electron.remoteTools;

    const protocols = [
        { id: "RDP", icon: "fa-desktop", title: "RDP", sub: ui("Remote desktop", "远程桌面") },
        { id: "VNC", icon: "fa-display", title: "VNC", sub: ui("Built-in viewer", "内嵌画面") },
        { id: "Web gateway", icon: "fa-globe", title: ui("Web gateway", "网页网关"), sub: "HTTPS" },
        { id: "X11", icon: "fa-window-maximize", title: "X11", sub: ui("SSH GUI", "SSH 图形转发") },
        { id: "Serial", icon: "fa-microchip", title: ui("Serial", "串口"), sub: env.isWindows() ? "COM" : "/dev" },
    ];

    async function terminal(title: string, cmd: string) {
        await env.createBlock({
            meta: {
                view: "term",
                controller: "cmd",
                cmd,
                "frame:title": title,
                "cmd:runonce": true,
                "cmd:closeonexit": false,
                "term:durable": false,
                ...(env.isWindows() ? { "term:localshellpath": "powershell.exe" } : {}),
            },
        });
    }

    function resolveEndpointHost(raw: string): string {
        const trimmed = raw.trim();
        const savedHost = fullConfig?.connections?.[trimmed]?.["ssh:hostname"]?.trim();
        const target = savedHost || trimmed;
        if (!isValidHostEndpoint(target)) {
            throw new Error(ui("Enter a valid host name or IP address.", "请输入有效的主机名或 IP 地址。"));
        }
        return target.replace(/^\[|\]$/g, "");
    }

    async function connect() {
        const trimmedHost = host.trim();
        const trimmedPort = networkPort.trim();
        const trimmedGateway = gateway.trim();
        const trimmedSerial = serial.trim();
        const trimmedBaud = baud.trim();

        if (protocol === "Web gateway") {
            const url = new URL(trimmedGateway);
            if (url.protocol !== "https:" || url.username || url.password)
                throw new Error(
                    ui(
                        "Enter your gateway's HTTPS URL, without embedded credentials.",
                        "请输入网关的 HTTPS URL，且不要内嵌账号或密码。"
                    )
                );
            await env.createBlock({
                meta: { view: "web", url: url.href, "frame:title": ui("Remote desktop", "远程桌面") },
            });
        } else if (protocol === "VNC") {
            const targetHost = resolveEndpointHost(trimmedHost);
            setVnc({ host: targetHost, port: port(trimmedPort) });
        } else if (protocol === "RDP") {
            const targetHost = resolveEndpointHost(trimmedHost);
            setMessage((await api({ op: "viewer", protocol: "rdp", host: targetHost, port: port(trimmedPort) })).message);
        } else if (protocol === "X11") {
            const windows = env.isWindows();
            const useWsl = windows && x11Client === "WSLg";
            const client = useWsl ? "wsl.exe --exec ssh" : "ssh";
            const configPath = toWslPathIfNeeded(config || "", useWsl);
            const saved = !config ? fullConfig?.connections?.[trimmedHost] : undefined;
            const savedHostname = saved?.["ssh:hostname"]?.trim();
            let sshTarget = trimmedHost;
            let titleLabel = trimmedHost;
            let extraFlags = "";

            if (saved && savedHostname) {
                if (!isValidHostEndpoint(savedHostname)) {
                    throw new Error(ui("Saved host has an invalid address.", "已保存主机的地址无效。"));
                }
                const savedUser = saved["ssh:user"]?.trim();
                sshTarget = (savedUser ? `${savedUser}@` : "") + savedHostname.replace(/^\[|\]$/g, "");
                titleLabel = saved["display:name"]?.trim() || sshTarget;
                const effectivePort = trimmedPort
                    ? port(trimmedPort)
                    : saved["ssh:port"]
                      ? port(String(saved["ssh:port"]))
                      : undefined;
                if (effectivePort) extraFlags += " -p " + effectivePort;
                const jumpSpecs: string[] = [];
                const identities: string[] = [];
                for (const key of saved["ssh:identityfile"] ?? []) {
                    if (key?.trim()) identities.push(toWslPathIfNeeded(key.trim(), useWsl));
                }
                for (const jumpRef of saved["ssh:proxyjump"] ?? []) {
                    if (!jumpRef) continue;
                    const jumpCfg = fullConfig?.connections?.[jumpRef];
                    if (jumpCfg?.["ssh:hostname"]) {
                        const rawJumpHost = jumpCfg["ssh:hostname"].trim().replace(/^\[|\]$/g, "");
                        const formattedJumpHost = isValidIpv6Literal(rawJumpHost) ? `[${rawJumpHost}]` : rawJumpHost;
                        const jumpUser = jumpCfg["ssh:user"]?.trim();
                        const jumpPort = jumpCfg["ssh:port"] ? port(String(jumpCfg["ssh:port"])) : undefined;
                        jumpSpecs.push(`${jumpUser ? jumpUser + "@" : ""}${formattedJumpHost}${jumpPort ? ":" + jumpPort : ""}`);
                        for (const jKey of jumpCfg["ssh:identityfile"] ?? []) {
                            const mapped = jKey?.trim() ? toWslPathIfNeeded(jKey.trim(), useWsl) : "";
                            if (mapped && !identities.includes(mapped)) identities.push(mapped);
                        }
                    } else {
                        jumpSpecs.push(jumpRef);
                    }
                }
                if (jumpSpecs.length > 0) extraFlags += " -J " + quote(jumpSpecs.join(","), windows);
                for (const idFile of identities) extraFlags += " -i " + quote(idFile, windows);
            } else {
                if (!isValidSshTarget(trimmedHost)) {
                    throw new Error(ui("Enter an OpenSSH host or alias.", "请输入有效的 OpenSSH 主机或别名。"));
                }
                const at = trimmedHost.lastIndexOf("@");
                sshTarget =
                    (at >= 0 ? trimmedHost.slice(0, at + 1) : "") +
                    (at >= 0 ? trimmedHost.slice(at + 1) : trimmedHost).replace(/^\[|\]$/g, "");
                if (trimmedPort) extraFlags += " -p " + port(trimmedPort);
            }

            await terminal(
                "X11 · " + titleLabel,
                client +
                    " -X -t" +
                    (configPath ? " -F " + quote(configPath, windows) : "") +
                    extraFlags +
                    " -- " +
                    quote(sshTarget, windows)
            );
        } else {
            if (!/^\d{1,7}$/.test(trimmedBaud) || Number(trimmedBaud) < 1 || Number(trimmedBaud) > 4_000_000)
                throw new Error(
                    ui(
                        "Enter a baud rate between 1 and 4,000,000 supported by your device.",
                        "请输入设备支持的波特率（1 到 4,000,000）。"
                    )
                );
            const windows = env.isWindows();
            if (windows && !/^COM[1-9]\d{0,3}$/i.test(trimmedSerial))
                throw new Error(ui("Enter a COM port, for example COM3.", "请输入有效的 COM 端口号，例如 COM3。"));
            if (!windows && (!/^\/dev\/[a-zA-Z0-9_./-]+$/.test(trimmedSerial) || trimmedSerial.includes("..")))
                throw new Error(ui("Enter a serial device path under /dev.", "请输入 /dev 下的串口设备路径。"));
            const helper = env.electron.getDataDir() + (windows ? "\\bin\\wsh.exe" : "/bin/wsh");
            const executable = (windows ? "& " : "") + quote(helper, windows);
            await terminal(
                ui("Serial · ", "串口 · ") + trimmedSerial,
                executable + " serial --baud " + trimmedBaud + " -- " + quote(trimmedSerial, windows)
            );
        }
    }

    function selectProtocol(nextProtocol: string) {
        setProtocol(nextProtocol);
        setNetworkPort(nextProtocol === "RDP" ? "3389" : nextProtocol === "VNC" ? "5900" : "");
        setMessage("");
    }

    if (vnc) {
        return (
            <Suspense fallback={null}>
                <VncScreen env={env} {...vnc} close={() => setVnc(null)} />
            </Suspense>
        );
    }

    return (
        <section className="max-w-3xl space-y-4">
            <div
                className="grid grid-cols-2 @w450:grid-cols-3 @w600:grid-cols-5 gap-2"
                role="radiogroup"
                aria-label={ui("Protocol", "协议")}
            >
                {protocols.map((item) => {
                    const active = protocol === item.id;
                    return (
                        <button
                            key={item.id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => selectProtocol(item.id)}
                            className={cn(
                                "flex flex-col items-start gap-1 rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
                                active
                                    ? "border-accent/45 bg-accent/12 text-primary"
                                    : "border-white/10 bg-white/[0.025] text-secondary hover:border-white/20 hover:bg-white/[0.06] hover:text-primary"
                            )}
                        >
                            <div className="flex w-full items-center justify-between">
                                <i
                                    className={cn("fa text-xs", item.icon, active ? "text-accent" : "text-muted")}
                                    aria-hidden="true"
                                />
                                {active && <span className="h-1.5 w-1.5 rounded-full bg-accent" />}
                            </div>
                            <div className="text-xs font-semibold leading-tight">{item.title}</div>
                            <div className="text-[10px] text-muted leading-tight">{item.sub}</div>
                        </button>
                    );
                })}
            </div>

            {presets.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-muted mr-0.5">{ui("Presets:", "已保存预设：")}</span>
                    {presets.map((p) => (
                        <button
                            key={p.name}
                            type="button"
                            onClick={() => {
                                setPresetName(p.name);
                                setProtocol(p.protocol);
                                setHost(p.host);
                                setNetworkPort(p.port);
                                setGateway(p.gateway);
                                setSerial(p.serial);
                                setBaud(p.baud);
                                setX11Client(p.client);
                                setMessage("");
                            }}
                            className={cn(
                                "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] transition-colors cursor-pointer",
                                presetName === p.name
                                    ? "border-accent/45 bg-accent/15 text-accent"
                                    : "border-white/10 bg-white/[0.04] text-secondary hover:bg-white/[0.1] hover:text-primary"
                            )}
                        >
                            <span>{p.name}</span>
                            <span className="text-[10px] opacity-60">{p.protocol}</span>
                        </button>
                    ))}
                </div>
            )}

            <div className="rounded-xl border border-white/12 bg-white/[0.025] p-4 space-y-3.5">
                {protocol === "Web gateway" ? (
                    <label className="flex flex-col gap-1.5 text-xs font-medium text-secondary">
                        {ui("Remote desktop gateway URL (HTTPS)", "远程桌面网关网址（HTTPS）")}
                        <input
                            value={gateway}
                            onChange={(e) => setGateway(e.target.value)}
                            placeholder="https://gateway.example.com/"
                            className={cn(RemoteInputClass, "font-mono")}
                        />
                    </label>
                ) : protocol === "Serial" ? (
                    <div className="space-y-3">
                        <div className="grid grid-cols-1 @w450:grid-cols-3 gap-3 items-end">
                            <label className="@w450:col-span-2 flex flex-col gap-1 text-xs font-medium text-secondary">
                                {ui("Serial port device", "串口设备路径")}
                                <input
                                    value={serial}
                                    onChange={(e) => setSerial(e.target.value)}
                                    placeholder={env.isWindows() ? "COM3" : "/dev/ttyUSB0"}
                                    className={cn(RemoteInputClass, "font-mono")}
                                />
                            </label>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                    void action(async () => {
                                        const { serialPorts } = await api({ op: "serial-ports" });
                                        setPorts(serialPorts || []);
                                        if (!serialPorts?.length) {
                                            setMessage(
                                                ui(
                                                    "No serial devices found. Enter a device path manually.",
                                                    "未检测到串口设备，请手动输入设备路径。"
                                                )
                                            );
                                        }
                                    })
                                }
                                className={RemoteSecondaryBtnClass}
                            >
                                <i className="fa fa-magnifying-glass text-[10px]" aria-hidden="true" />
                                <span>{ui("Find serial ports", "扫描串口")}</span>
                            </button>
                        </div>

                        {ports.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] text-muted">{ui("Detected:", "已发现：")}</span>
                                {ports.map((p) => (
                                    <button
                                        key={p}
                                        type="button"
                                        onClick={() => setSerial(p)}
                                        className={cn(
                                            "rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors cursor-pointer",
                                            serial === p
                                                ? "border-accent/45 bg-accent/15 text-accent"
                                                : "border-white/10 bg-white/[0.04] text-secondary hover:bg-white/[0.1] hover:text-primary"
                                        )}
                                    >
                                        {p}
                                    </button>
                                ))}
                            </div>
                        )}

                        <div className="space-y-1.5">
                            <label className="flex flex-col gap-1 text-xs font-medium text-secondary">
                                {ui("Baud rate", "波特率")}
                                <input
                                    type="number"
                                    min={1}
                                    max={4000000}
                                    list="termove-serial-baud"
                                    value={baud}
                                    onChange={(e) => setBaud(e.target.value)}
                                    className={cn(RemoteInputClass, "max-w-[200px] font-mono")}
                                />
                                <datalist id="termove-serial-baud">
                                    {CommonBaudRates.map((s) => (
                                        <option key={s}>{s}</option>
                                    ))}
                                </datalist>
                            </label>
                            <div className="flex flex-wrap gap-1">
                                {CommonBaudRates.map((rate) => (
                                    <button
                                        key={rate}
                                        type="button"
                                        onClick={() => setBaud(rate)}
                                        className={cn(
                                            "rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors cursor-pointer",
                                            baud === rate
                                                ? "border-accent/45 bg-accent/15 text-accent"
                                                : "border-white/10 bg-white/[0.03] text-muted hover:bg-white/[0.08] hover:text-primary"
                                        )}
                                    >
                                        {rate}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <p className="text-[11px] text-muted">
                            {ui(
                                "8 data bits, no parity, 1 stop bit (8N1). Press Ctrl+] inside the terminal to disconnect.",
                                "参数固定为 8 位数据位、无校验、1 位停止位（8N1）。在终端内按 Ctrl+] 释放并断开串口。"
                            )}
                        </p>
                    </div>
                ) : (
                    <div className="space-y-3">
                        <div className="grid grid-cols-1 @w450:grid-cols-4 gap-3 items-start">
                            <div className="@w450:col-span-3">
                                {protocol === "X11" ? (
                                    <HostField
                                        host={host}
                                        hosts={hosts.filter((h) => !h.includes("://"))}
                                        hostChoices={hostChoices}
                                        change={setHost}
                                    />
                                ) : (
                                    <label className="flex flex-col gap-1.5 text-xs font-medium text-secondary">
                                        {ui("Host name or IP address", "主机名或 IP 地址")}
                                        <input
                                            value={host}
                                            onChange={(e) => setHost(e.target.value)}
                                            placeholder={ui("192.168.1.10 or host.example.com", "例如：192.168.1.10 或 host.example.com")}
                                            className={cn(RemoteInputClass, "font-mono")}
                                        />
                                    </label>
                                )}
                            </div>
                            <label className="flex flex-col gap-1.5 text-xs font-medium text-secondary">
                                {ui("Port", "端口")}
                                <input
                                    value={networkPort}
                                    placeholder={protocol === "X11" ? ui("Default 22", "默认 22") : ""}
                                    onChange={(e) => setNetworkPort(e.target.value)}
                                    className={cn(RemoteInputClass, "font-mono")}
                                />
                            </label>
                        </div>

                        {protocol === "X11" && env.isWindows() && (
                            <label className="flex flex-col gap-1.5 text-xs font-medium text-secondary max-w-[260px]">
                                {ui("X11 client", "X11 客户端")}
                                <select
                                    value={x11Client}
                                    onChange={(e) => setX11Client(e.target.value)}
                                    className={RemoteSelectClass}
                                >
                                    <option value="WSLg">WSLg</option>
                                    <option value="System OpenSSH">{ui("System OpenSSH", "系统 OpenSSH")}</option>
                                </select>
                            </label>
                        )}

                        {protocol === "RDP" && (
                            <p className="text-[11px] text-muted">
                                {ui(
                                    "Opens your installed RDP viewer. Choose Web gateway if you want remote desktop inside this workspace.",
                                    "将启动系统已安装的 RDP 客户端。若希望直接在工作区标签内打开，请改选「网页网关」。"
                                )}
                            </p>
                        )}
                        {protocol === "VNC" && (
                            <p className="text-[11px] text-muted">
                                {ui(
                                    "Connect opens a built-in VNC screen right here, or launch an external viewer.",
                                    "点击「连接」可直接在当前面板内嵌显示 VNC 画面，也可改用外部客户端打开。"
                                )}
                            </p>
                        )}
                        {protocol === "X11" && (
                            <p className="text-[11px] text-muted">
                                {env.isWindows() && x11Client === "WSLg"
                                    ? ui(
                                          "Uses OpenSSH, keys and graphical display from your default WSL distribution.",
                                          "使用默认 WSL 发行版中的 OpenSSH、密钥与 WSLg 图形显示。"
                                      )
                                    : ui("Start your local X server before connecting.", "连接前请确保本机 X 服务已启动。")}
                            </p>
                        )}
                    </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => void action(connect)}
                        className={RemotePrimaryBtnClass}
                    >
                        {busy && <i className="fa fa-spinner fa-spin" aria-hidden="true" />}
                        <span>{ui("Connect", "连接")}</span>
                    </button>

                    {protocol === "VNC" && (
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                                void action(async () =>
                                    setMessage(
                                        (
                                            await api({
                                                op: "viewer",
                                                protocol: "vnc",
                                                host: resolveEndpointHost(host),
                                                port: port(networkPort.trim()),
                                            })
                                        ).message
                                    )
                                )
                            }
                            className={RemoteSecondaryBtnClass}
                        >
                            {ui("Open external viewer", "外部客户端打开")}
                        </button>
                    )}

                    {["RDP", "VNC"].includes(protocol) && (
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                                void action(async () =>
                                    setMessage(
                                        (
                                            await api({
                                                op: "diagnose",
                                                host: resolveEndpointHost(host),
                                                port: port(networkPort.trim()),
                                            })
                                        ).message
                                    )
                                )
                            }
                            className={RemoteSecondaryBtnClass}
                        >
                            {ui("Test connection", "测试连通性")}
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={() => setShowSavePreset((v) => !v)}
                        className={cn(RemoteSecondaryBtnClass, "ml-auto")}
                    >
                        <i className="fa fa-bookmark text-[10px]" aria-hidden="true" />
                        <span>{ui("Save preset", "存为预设")}</span>
                    </button>
                </div>

                {showSavePreset && (
                    <div className="flex flex-wrap items-end gap-2 rounded-lg border border-white/10 bg-black/25 p-2.5">
                        <label className="flex-1 min-w-[180px] flex flex-col gap-1 text-[11px] text-secondary">
                            {ui("Preset name", "预设名称")}
                            <input
                                value={presetName}
                                onChange={(e) => setPresetName(e.target.value)}
                                placeholder={ui("e.g. Lab Desktop", "例如：测试机桌面")}
                                className={RemoteInputClass}
                            />
                        </label>
                        <button
                            type="button"
                            disabled={!presetName.trim()}
                            onClick={() =>
                                void action(async () => {
                                    if (gateway && protocol === "Web gateway") {
                                        const url = new URL(gateway);
                                        if (
                                            url.protocol !== "https:" ||
                                            url.username ||
                                            url.password ||
                                            url.search ||
                                            url.hash
                                        )
                                            throw Error(
                                                ui(
                                                    "Use a public HTTPS gateway address without credentials, query or fragment.",
                                                    "请使用不带凭据、查询参数或锚点的 HTTPS 网关地址。"
                                                )
                                            );
                                    }
                                    const name = presetName.trim();
                                    const next = [
                                        ...presets.filter((p) => p.name !== name),
                                        {
                                            name,
                                            protocol,
                                            host,
                                            port: networkPort,
                                            gateway: protocol === "Web gateway" ? gateway : "",
                                            serial,
                                            baud,
                                            client: x11Client,
                                        },
                                    ];
                                    localStorage.setItem("termove:remote-presets", JSON.stringify(next));
                                    setPresets(next);
                                    setMessage(ui("Connection preset saved.", "连接预设已保存。"));
                                    setShowSavePreset(false);
                                })
                            }
                            className={RemotePrimaryBtnClass}
                        >
                            {ui("Save", "保存")}
                        </button>
                        {presets.some((p) => p.name === presetName) && (
                            <button
                                type="button"
                                onClick={() => {
                                    const next = presets.filter((p) => p.name !== presetName);
                                    localStorage.setItem("termove:remote-presets", JSON.stringify(next));
                                    setPresets(next);
                                    setPresetName("");
                                }}
                                className={RemoteDangerBtnClass}
                            >
                                {ui("Remove", "删除")}
                            </button>
                        )}
                    </div>
                )}

                {message && (
                    <p
                        role="status"
                        className="rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs text-secondary break-words"
                    >
                        {message}
                    </p>
                )}
            </div>
        </section>
    );
}
