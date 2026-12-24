// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { useUiText } from "@/app/store/ui-language";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { TermoveEnv } from "@/app/waveenv/waveenv";
import QRCode from "qrcode";
import { useEffect, useState } from "react";

import {relayPairingLink} from "./sessionlink";
export function RelayDevices({
    env,
    connection,
    tasks,
    selectedTask = "",
    close,
}: {
    env: TermoveEnv;
    connection: string;
    tasks: SessionInfo[];
    selectedTask?:string;
    close: () => void;
}) {
    const ui = useUiText();
    const [devices, setDevices] = useState<RelayDevice[]>([]),
        [name, setName] = useState(""),
        [endpoint, setEndpoint] = useState(""),
        [id, setId] = useState(selectedTask);
    const [credential, setCredential] = useState(""),
        [enrolled, setEnrolled] = useState(""),
        [show, setShow] = useState(false),
        [revoke, setRevoke] = useState("");
    const [link, setLink] = useState(""),
        [qr, setQr] = useState(""),
        [message, setMessage] = useState(""),
        [checkStatus, setCheckStatus] = useState<{ ok: boolean; text: string } | null>(null),
        [checking, setChecking] = useState(false),
        [busy, setBusy] = useState(false);

    async function checkRelayEndpoint() {
        const raw = endpoint.trim();
        if (!raw) {
            setCheckStatus({
                ok: false,
                text: ui("Enter an https:// relay address first.", "请先输入 https:// 个人中继地址。"),
            });
            return;
        }
        let parsed: URL;
        try {
            parsed = new URL(raw);
            if (parsed.protocol !== "https:") {
                throw new Error("https");
            }
        } catch {
            setCheckStatus({
                ok: false,
                text: ui(
                    "Invalid relay URL. Use an https:// origin with a hostname matching your TLS certificate (e.g. https://relay.example.com:9443).",
                    "地址格式无效。请使用与 TLS 证书主机名一致的 https:// 源地址（如 https://relay.example.com:9443）。"
                ),
            });
            return;
        }
        setChecking(true);
        setCheckStatus(null);
        try {
            const port = parsed.port ? Number(parsed.port) : 443;
            let tcpMessage = "";
            try {
                const tcpRes = await env.electron.remoteTools({
                    op: "diagnose",
                    host: parsed.hostname,
                    port,
                });
                tcpMessage = tcpRes?.message || "";
            } catch (tcpErr) {
                setCheckStatus({
                    ok: false,
                    text: ui(
                        `Port check failed (${parsed.hostname}:${port}): ${String(tcpErr)}. Confirm termove-session relay is running and reachable on your private network.`,
                        `端口连通性检测失败（${parsed.hostname}:${port}）：${String(tcpErr)}。请确认中继进程已启动且私有网络/防火墙放行该端口。`
                    ),
                });
                return;
            }
            // Main-process HTTPS/TLS probe with standard TLS verification (avoids renderer CORS/CSP false negatives and never bypasses certs).
            const probeRes = await env.electron.remoteTools({
                op: "probe-relay",
                url: parsed.origin,
            });
            setCheckStatus({
                ok: Boolean(probeRes?.probeOk),
                text:
                    probeRes?.message ||
                    (probeRes?.probeOk
                        ? ui(`Relay reachable (${parsed.origin}).`, `中继地址可达（${parsed.origin}）。`)
                        : ui(`Relay check failed (${parsed.origin}).`, `中继连通性校验失败（${parsed.origin}）。`)),
            });
        } catch (err) {
            setCheckStatus({ ok: false, text: String(err) });
        } finally {
            setChecking(false);
        }
    }
    useEffect(() => {
        if (selectedTask) {
            setId(selectedTask);
            setLink("");
        }
    }, [selectedTask]);
    const call = (action: string, deviceId?: string) =>
        env.rpc.SessionDevicesCommand(TabRpcClient, { connection, action, name, id: deviceId }, { timeout: 12000 });
    useEffect(() => {
        let active = true;
        setBusy(true);
        call("list")
            .then((r) => {
                if (active) setDevices(r.devices || []);
            })
            .catch((e) => {
                if (active) setMessage(String(e));
            })
            .finally(() => {
                if (active) setBusy(false);
            });
        return () => {
            active = false;
        };
    }, [env, connection]);
    async function apply(action: string, deviceId?: string) {
        setBusy(true);
        setMessage("");
        try {
            const r = await call(action, deviceId);
            setDevices(r.devices || []);
            setRevoke("");
            if (action === "enroll") {
                setCredential(r.credential);
                setEnrolled(r.enrolledid);
                setShow(false);
                setName("");
                setMessage(
                    ui(
                        "Device enrolled. Give this device its credential separately.",
                        "设备已登记，请将该设备的访问凭据通过私密渠道单独交付。"
                    )
                );
            }
            if (action === "revoke" && deviceId === enrolled) {
                setCredential("");
                setEnrolled("");
            }
        } catch (e) {
            setMessage(String(e));
        } finally {
            setBusy(false);
        }
    }
    const btn = "cursor-pointer text-accent disabled:opacity-50",
        field = "rounded border border-white/20 bg-transparent px-2 py-1";
    return (
        <section className="flex flex-col gap-3 rounded border border-white/20 p-3" aria-label={ui("Personal relay devices", "个人中继设备")}>
            <div className="flex justify-between">
                <h3>{ui("Personal relay devices", "个人中继设备")}</h3>
                <button className={btn} onClick={close}>{ui("Close", "关闭")}</button>
            </div>
            <p>{ui("Each enrolled device can control this account’s sessions on this host. Use a separate device credential for each phone or tablet. Enrollment shows its credential once. Deliver it privately before closing this panel or enrolling another device. The pairing link contains only the relay address and optional task.", "每台登记设备均可控制此主机上本账号的会话。请为每台手机或平板单独登记。凭据仅展示一次，请在关闭页面或登记下一台设备前通过私密渠道交付。配对链接只包含中继地址和可选任务。")}</p>
            <details open className="rounded border border-border bg-black/15 p-2.5 text-xs space-y-2">
                <summary className={btn + " font-medium"}>
                    {ui(
                        "Step 1: Start your Personal HTTPS Relay on the host (required before pairing)",
                        "步骤 1：在托管主机上启动个人 HTTPS 中继（配对前完成）"
                    )}
                </summary>
                <p className="text-secondary leading-5">
                    {ui(
                        "Choose either a private-network TLS certificate or default loopback behind your own TLS reverse proxy (such as Tailscale Serve, Caddy, or Nginx). Never expose plain HTTP to the public internet or skip TLS verification.",
                        "可二选一：在私网直接提供 TLS 证书，或监听默认回环端口并接入你自己的 TLS 反向代理（如 Tailscale Serve、Caddy 或 Nginx）。切勿将明文 HTTP 暴露到公网或跳过证书校验。"
                    )}
                </p>
                <div className="space-y-1">
                    <div className="text-secondary">
                        {ui("Option A · Loopback + TLS reverse proxy (recommended):", "方式 A · 回环监听 + 个人 TLS 反向代理（推荐）：")}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <code className="select-text break-all rounded bg-black/30 px-2 py-1 font-mono text-primary">
                            wsh session relay serve --listen 127.0.0.1:9443
                        </code>
                        <button
                            type="button"
                            className={btn}
                            onClick={() =>
                                void navigator.clipboard
                                    .writeText("wsh session relay serve --listen 127.0.0.1:9443")
                                    .then(() => setMessage(ui("Loopback relay command copied.", "回环中继启动命令已复制。")))
                                    .catch((e) => setMessage(String(e)))
                            }
                        >
                            {ui("Copy", "复制")}
                        </button>
                    </div>
                </div>
                <div className="space-y-1">
                    <div className="text-secondary">
                        {ui("Option B · Direct TLS on your LAN / VPN:", "方式 B · 局域网 / VPN 直接绑定 TLS 证书：")}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <code className="select-text break-all rounded bg-black/30 px-2 py-1 font-mono text-primary">
                            wsh session relay serve --listen 10.0.0.8:9443 --cert host-chain.pem --key host-key.pem
                        </code>
                        <button
                            type="button"
                            className={btn}
                            onClick={() =>
                                void navigator.clipboard
                                    .writeText("wsh session relay serve --listen 10.0.0.8:9443 --cert host-chain.pem --key host-key.pem")
                                    .then(() => setMessage(ui("Direct TLS relay command copied.", "TLS 中继启动命令已复制。")))
                                    .catch((e) => setMessage(String(e)))
                            }
                        >
                            {ui("Copy", "复制")}
                        </button>
                    </div>
                </div>
            </details>
            <div className="text-xs font-medium text-secondary">
                {ui("Step 2: Enroll this phone/tablet and deliver the one-time credential privately", "步骤 2：登记设备并私下交付仅显示一次的设备凭据")}
            </div>
            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    void apply("enroll");
                }}
            >
                <label>{ui("Device name", "设备名称")}{" "}
                    <input
                        className={field}
                        required
                        maxLength={64}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                    />
                </label>{" "}
                <button className={btn} disabled={busy || !name.trim()}>{ui("Enroll device", "登记设备")}</button>
            </form>
            {credential && (
                <div>
                    <label>{ui("New device credential", "新设备凭据")}{" "}
                        <input
                            className={field}
                            readOnly
                            autoComplete="off"
                            type={show ? "text" : "password"}
                            value={credential}
                        />
                    </label>
                    <button className={btn + " ml-2"} onClick={() => setShow(!show)}>
                        {show ? ui("Hide", "隐藏") : ui("Show", "显示")}
                    </button>{" "}
                    <button
                        className={btn}
                        onClick={() =>
                            navigator.clipboard.writeText(credential).then(
                                () => setMessage(ui("Credential copied.", "凭据已复制。")),
                                () => setMessage(ui("Select Show to read the credential.", "请点击「显示」查看凭据内容。"))
                            )
                        }
                    >{ui("Copy credential", "复制凭据")}</button>
                    <p className="text-sm text-secondary">{ui("This credential is displayed only here after enrollment. Share it privately, separately from the address.", "凭据仅在本次登记后展示。请通过私密渠道交付，与地址分开发送。")}</p>
                </div>
            )}
            <div className="text-xs font-medium text-secondary">
                {ui(
                    "Step 3: Enter your https:// relay URL, run the TLS self-check, then show the QR code (address & task ID only, never the credential)",
                    "步骤 3：填写 https:// 中继地址，先做 TLS 连通性自检，再生成二维码（仅含地址和可选任务 ID，绝不含凭据）"
                )}
            </div>
            <form
                className="flex flex-col gap-2"
                onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                        const l = relayPairingLink(endpoint, id);
                        setQr(await QRCode.toDataURL(l, { width: 228, margin: 4 }));
                        setLink(l);
                        setMessage("");
                    } catch (err) {
                        setMessage(String(err));
                    }
                }}
            >
                <label>{ui("Personal relay HTTPS address", "个人中继 HTTPS 地址")}{" "}
                    <input
                        type="url"
                        className={field}
                        required
                        placeholder="https://relay.example:9443"
                        value={endpoint}
                        onChange={(e) => {
                            setEndpoint(e.target.value);
                            setLink("");
                        }}
                    />
                </label>
                <label>{ui("Open on phone", "在手机上打开")}{" "}
                    <select
                        className={field}
                        value={id}
                        onChange={(e) => {
                            setId(e.target.value);
                            setLink("");
                        }}
                    >
                        <option value="">{ui("Session list", "会话列表")}</option>
                        {tasks.map((t) => (
                            <option key={t.id} value={t.id}>
                                {t.name} · {t.id.slice(0, 8)}
                            </option>
                        ))}
                    </select>
                </label>
                <div className="flex flex-wrap gap-3">
                    <button
                        type="button"
                        className={btn}
                        disabled={checking || !endpoint.trim()}
                        onClick={() => void checkRelayEndpoint()}
                    >
                        {checking
                            ? ui("Checking relay & TLS…", "正在自检中继与 TLS 证书…")
                            : ui("Test relay & TLS certificate", "自检中继连通性与 TLS 证书")}
                    </button>
                    <button className={btn}>{ui("Show relay pairing code", "显示中继配对码")}</button>
                </div>
            </form>
            {checkStatus && (
                <p
                    role="status"
                    className={`rounded border px-2.5 py-2 text-xs ${
                        checkStatus.ok
                            ? "border-accent/40 bg-accent/10 text-primary"
                            : "border-red-400/40 bg-red-500/10 text-red-300"
                    }`}
                >
                    {checkStatus.text}
                </p>
            )}
            {link && (
                <div>
                    <img src={qr} width={228} height={228} alt={ui("Scan to import your relay address", "扫码导入个人中继地址")} />
                    <label>{ui("Public relay link", "公开中继链接")}{" "}
                        <input
                            className={field + " w-full"}
                            readOnly
                            value={link}
                            onFocus={(e) => e.currentTarget.select()}
                        />
                    </label>
                </div>
            )}
            {message && <p role="status">{message}</p>}
            <h4>{ui("Enrolled devices", "已登记设备")}</h4>
            {!devices.length && <p>{ui("No devices enrolled.", "尚未登记设备。")}</p>}
            {devices.map((d) => (
                <div key={d.id} className="flex flex-wrap gap-3">
                    <span>
                        {d.name} · {d.id.slice(0, 8)}
                    </span>
                    {revoke === d.id ? (
                        <>
                            <span>{ui("Disconnect this device and revoke its credential?", "断开此设备并撤销其凭据？")}</span>
                            <button className={btn} disabled={busy} onClick={() => apply("revoke", d.id)}>{ui("Confirm revoke", "确认撤销")}</button>
                            <button className={btn} onClick={() => setRevoke("")}>{ui("Cancel", "取消")}</button>
                        </>
                    ) : (
                        <button className={btn} disabled={busy} onClick={() => setRevoke(d.id)}>{ui("Revoke", "撤销")}</button>
                    )}
                </div>
            ))}
            <button className={btn + " self-start"} disabled={busy} onClick={() => apply("list")}>{ui("Refresh devices", "刷新设备")}</button>
        </section>
    );
}
