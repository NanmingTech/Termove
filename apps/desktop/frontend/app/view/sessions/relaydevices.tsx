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
        [busy, setBusy] = useState(false);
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
                <button className={btn + " self-start"}>{ui("Show relay pairing code", "显示中继配对码")}</button>
            </form>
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
