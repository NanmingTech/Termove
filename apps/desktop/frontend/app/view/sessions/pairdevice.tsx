// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { useUiText } from "@/app/store/ui-language";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { SessionConnection } from "./sessionconfig";
import { connectionToShare, sessionLink } from "./sessionlink";

export function PairDevice({
    connection,
    configs,
    windows,
    sessionId,
    close,
    relay,
}: {
    connection: string;
    configs: Record<string, ConnKeywords>;
    windows: boolean;
    sessionId?: string;
    close: () => void;
    relay: () => void;
}) {
    const ui = useUiText();
    const [draft, setDraft] = useState<SessionConnection>(() => connectionToShare(connection, configs, windows));
    const [url, setUrl] = useState("");
    const [image, setImage] = useState("");
    const [error, setError] = useState("");
    const [receiver, setReceiver] = useState("");
    useEffect(() => {
        let current = true;
        setImage("");
        if (url)
            QRCode.toDataURL(url, { width: 248, margin: 4 })
                .then((data: string) => {
                    if (current) setImage(data);
                })
                .catch(() => {
                    if (current)
                        setError(
                            ui(
                                "Could not draw a QR code. Copy the link instead.",
                                "无法生成二维码，请直接复制下方链接。"
                            )
                        );
                });
        return () => {
            current = false;
        };
    }, [url]);
    function field(key: keyof SessionConnection, label: string) {
        return (
            <label className="flex flex-col gap-1 text-sm">
                {label}
                <input
                    className="rounded border border-border bg-transparent p-2"
                    value={draft[key] || ""}
                    onChange={(e) => {
                        setDraft({ ...draft, [key]: e.target.value });
                        setUrl("");
                        setError("");
                    }}
                />
            </label>
        );
    }
    return (
        <section
            aria-label={ui("Pair a device", "设备配对")}
            className="flex flex-col gap-3 rounded border border-border bg-black/15 p-3.5 text-sm"
        >
            <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold">
                    {sessionId ? ui("Open this session on another device", "在其他设备打开此会话") : ui("Share this connection", "分享此连接")}
                </h3>
                <button type="button" className="cursor-pointer text-secondary hover:text-primary" onClick={close}>
                    {ui("Close", "关闭")}
                </button>
            </div>

            <div className="rounded border border-border bg-black/10 p-2.5 text-xs text-secondary space-y-1">
                <div className="font-medium text-primary">
                    {ui("Platform prerequisites (choose your receiving device below):", "各端接续前置条件（请在下方选择接收设备）：")}
                </div>
                <div>
                    • <strong>Android</strong>:{" "}
                    {ui(
                        "Connect directly over SSH (LAN / VPN / Tailscale) OR through your Personal HTTPS Relay.",
                        "支持局域网 / VPN / Tailscale 直连 SSH，也支持个人 HTTPS 中继。"
                    )}
                </div>
                <div>
                    • <strong>iPhone / iPad</strong>:{" "}
                    {ui(
                        "Currently a local Xcode build (no public download yet). Connects through your Personal HTTPS Relay with a trusted TLS certificate.",
                        "目前仅提供本地 Xcode 构建（尚无公开下载），需通过配置了受信任 TLS 证书的个人 HTTPS 中继连接。"
                    )}
                </div>
                <div>
                    • <strong>{ui("Desktop", "桌面电脑")}</strong>:{" "}
                    {ui(
                        "Direct SSH, SSH jump host, Tailscale, or Personal HTTPS Relay.",
                        "支持直连 SSH、跳板机、Tailscale 或个人 HTTPS 中继。"
                    )}
                </div>
                <div className="pt-0.5 text-primary/90">
                    {ui(
                        "Security note: QR codes and pairing links carry ONLY the host/relay address and optional task ID — never passwords, SSH private keys, or device tokens.",
                        "安全说明：二维码和配对链接仅包含主机/中继地址与可选任务 ID，不包含密码、SSH 私钥或设备凭据（Token 需通过私密渠道单独交付）。"
                    )}
                </div>
            </div>

            <label className="flex flex-col gap-1">
                {ui("Receiving device", "接收设备")}
                <select
                    className="rounded border border-border bg-panel p-2"
                    value={receiver}
                    onChange={(e) => {
                        setReceiver(e.target.value);
                        setUrl("");
                    }}
                >
                    <option value="">{ui("Choose a device", "选择设备")}</option>
                    <option value="Android">Android</option>
                    <option value="iPhone or iPad">{ui("iPhone or iPad (local Xcode build)", "iPhone 或 iPad（本地 Xcode 构建）")}</option>
                    <option value="Desktop">{ui("Desktop", "桌面电脑")}</option>
                </select>
            </label>

            {receiver && receiver !== "Desktop" && (
                <div className="flex flex-col gap-2 rounded border border-accent/35 bg-accent/5 p-3">
                    <p className="text-xs text-secondary">
                        {receiver === "iPhone or iPad"
                            ? ui(
                                  "iPhone and iPad connect through your Personal HTTPS Relay. Click below to enroll this device, run a relay self-check, and show the relay QR code.",
                                  "iPhone 和 iPad 通过个人 HTTPS 中继连接。点击下方按钮进入中继设备管理，可登记设备、检测中继地址连通性并生成配对码。"
                              )
                            : ui(
                                  "Android can either pair via SSH below (simplest on LAN/Tailscale) or via your Personal HTTPS Relay.",
                                  "Android 既可使用下方的 SSH 配对码（局域网 / Tailscale 最简便），也可使用个人 HTTPS 中继。"
                              )}
                    </p>
                    <button
                        type="button"
                        className="self-start cursor-pointer rounded bg-accent/80 px-3 py-1.5 text-xs font-medium text-primary hover:bg-accent"
                        onClick={relay}
                    >
                        {ui("Open Personal Relay pairing & self-check", "进入个人中继配对与自检")}
                    </button>
                </div>
            )}

            {!receiver || receiver === "iPhone or iPad" ? null : (
                <>
                    <p className="text-xs text-secondary">
                        {ui(
                            "Enter an SSH address reachable from the receiving device (e.g. LAN IP or Tailscale IP/DNS). The recipient authenticates with their own SSH key or password.",
                            "填写接收设备可访问的 SSH 地址（例如局域网 IP 或 Tailscale IP/域名）。接收端需使用自己的 SSH 密钥或密码完成登录。"
                        )}
                    </p>
                    {field("host", ui("SSH host", "SSH 主机"))}
                    {field("user", ui("Target SSH user", "目标 SSH 用户"))}
                    {field("port", ui("Port", "端口"))}
                    {draft.mode === "jump" && (
                        <>
                            {field("jumpHost", ui("Jump host", "跳板主机"))}
                            {field("jumpUser", ui("Jump user", "跳板用户"))}
                            {field("jumpPort", ui("Jump port", "跳板端口"))}
                        </>
                    )}
                    <div className="flex flex-wrap gap-3">
                        <button
                            type="button"
                            className="cursor-pointer rounded bg-accent/80 px-3 py-1.5 text-primary hover:bg-accent"
                            onClick={() => {
                                try {
                                    if ((configs?.[connection]?.["ssh:proxyjump"]?.length || 0) > 1)
                                        throw new Error(
                                            ui(
                                                "This connection uses several jump hosts. Configure that route on the other device before opening the task.",
                                                "此连接使用了多级跳板机，请先在另一台设备上配置该跳板链路后再打开任务。"
                                            )
                                        );
                                    setUrl(sessionLink(draft, sessionId));
                                    setError("");
                                } catch (err) {
                                    setError(err.message);
                                }
                            }}
                        >
                            {ui("Show SSH pairing code", "生成 SSH 配对码")}
                        </button>
                    </div>
                    {error && (
                        <p role="alert" className="text-red-400">
                            {error}
                        </p>
                    )}
                    {url && (
                        <div className="flex flex-col gap-2">
                            {image && (
                                <img
                                    className="max-w-full self-start rounded bg-white p-1"
                                    width={248}
                                    height={248}
                                    src={image}
                                    alt={ui("Scan with your phone camera to open in Termove", "使用手机相机扫码并在 Termove 中打开")}
                                />
                            )}
                            <label className="flex flex-col gap-1">
                                {ui("SSH connection link (address + task ID only, no secrets)", "SSH 连接链接（仅含地址与任务 ID，无密钥）")}
                                <input
                                    className="rounded border border-border bg-transparent p-2 font-mono text-xs"
                                    readOnly
                                    value={url}
                                    onFocus={(e) => e.currentTarget.select()}
                                />
                            </label>
                            <button
                                type="button"
                                className="self-start cursor-pointer rounded border border-border px-3 py-1.5 text-xs hover:bg-hover"
                                onClick={() => navigator.clipboard.writeText(url).catch((e) => setError(String(e)))}
                            >
                                {ui("Copy SSH link", "复制 SSH 链接")}
                            </button>
                        </div>
                    )}
                </>
            )}
        </section>
    );
}
