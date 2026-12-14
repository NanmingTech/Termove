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
                    if (current) setError(ui("Could not draw a QR code. Copy the link instead.", "无法生成二维码，请直接复制下方链接。"));
                });
        return () => {
            current = false;
        };
    }, [url]);
    function field(key: keyof SessionConnection, label: string) {
        return (
            <label className="flex flex-col gap-1">
                {label}
                <input
                    className="rounded border border-white/20 bg-transparent p-2"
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
        <section aria-label={ui("Pair a device", "设备配对")} className="flex flex-col gap-3 rounded border border-white/20 p-3">
            <h3>{sessionId ? ui("Open this session on another device", "在其他设备打开此会话") : ui("Share this connection", "分享此连接")}</h3>
            <label>{ui("Receiving device", "接收设备")}<select value={receiver} onChange={e=>{setReceiver(e.target.value);setUrl("");}}>
                <option value="">{ui("Choose a device", "选择设备")}</option><option>Android</option><option value="iPhone or iPad">{ui("iPhone or iPad", "iPhone 或 iPad")}</option><option value="Desktop">{ui("Desktop", "桌面电脑")}</option>
            </select></label>
            {receiver && receiver !== "Desktop" && <div><p>{ui("Use the owner’s personal HTTPS relay to preview sessions and request control. Each device needs its own credential.", "通过主机所有者的 HTTPS 中继预览会话并申请控制。每台设备都需要独立凭据。")}</p>
                <button onClick={relay}>{ui("Pair with personal relay", "通过个人中继配对")}</button></div>}
            {!receiver || receiver === "iPhone or iPad" ? <button onClick={close}>{ui("Close", "关闭")}</button> : <>
            <p className="text-sm text-secondary">{ui("Use an SSH address reachable from the other device. The recipient can change the target SSH user and signs in with their own credentials.", "填写接收设备可以访问的 SSH 地址。接收人可更改 SSH 用户，并使用自己的凭据登录。")}</p>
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
                    className="cursor-pointer text-accent"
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
                >{ui("Show pairing code", "显示配对码")}</button>
                <button className="cursor-pointer" onClick={close}>{ui("Close", "关闭")}</button>
            </div>
            {error && <p role="alert">{error}</p>}
            {url && (
                <>
                    {image && (
                        <img
                            className="max-w-full self-start"
                            width={248}
                            height={248}
                            src={image}
                            alt={ui("Scan with your phone camera to open in Termove", "使用手机相机扫码并在 Termove 中打开")}
                        />
                    )}
                    <label className="flex flex-col gap-1">{ui("Connection link", "连接链接")}<input
                            className="rounded border border-white/20 bg-transparent p-2"
                            readOnly
                            value={url}
                            onFocus={(e) => e.currentTarget.select()}
                        />
                    </label>
                    <p className="text-sm text-secondary">{ui("Open the SSH link on Android or paste it in desktop Hosts and sessions.", "在 Android 打开 SSH 链接，或粘贴到桌面端的主机与会话页面。")}</p>
                    <button onClick={()=>navigator.clipboard.writeText(url).catch(e=>setError(String(e)))}>{ui("Copy SSH link", "复制 SSH 链接")}</button>
                </>
            )}
            </>}
        </section>
    );
}
