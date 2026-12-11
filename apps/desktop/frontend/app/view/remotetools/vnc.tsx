// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { useUiText } from "@/app/store/ui-language";
import type { TermoveEnv } from "@/app/waveenv/waveenv";
import { cn } from "@/util/util";
import { useEffect, useRef, useState } from "react";
import { RemoteDangerBtnClass, RemoteInputClass, RemotePrimaryBtnClass, RemoteSecondaryBtnClass } from "./remote-form";

type Viewer = {
    scaleViewport: boolean;
    resizeSession: boolean;
    addEventListener(type: string, callback: (event: CustomEvent) => void): void;
    sendCredentials(value: Record<string, string>): void;
    sendCtrlAltDel(): void;
    approveServer(): void;
    disconnect(): void;
};

export function VncScreen({
    env,
    host,
    port,
    close,
}: {
    env: TermoveEnv;
    host: string;
    port: number;
    close: () => void;
}) {
    const ui = useUiText();
    const surface = useRef<HTMLDivElement>(null);
    const viewer = useRef<Viewer>(null);
    const [state, setState] = useState("Connecting…");
    const [fields, setFields] = useState<string[]>([]);
    const [credentials, setCredentials] = useState<Record<string, string>>({});
    const [fingerprint, setFingerprint] = useState("");
    const [connected, setConnected] = useState(false);
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let disposed = false;
        let reason = "";
        let capability: string;
        const api = env.electron.remoteTools;
        (async () => {
            const { default: RFB } = await import("@novnc/novnc");
            if (disposed) return;
            const result = await api({ op: "vnc-open", host, port });
            capability = result.vncId;
            if (disposed) {
                await api({ op: "vnc-close", id: capability });
                return;
            }
            const rfb: Viewer = new RFB(surface.current, result.vncUrl, { shared: true });
            viewer.current = rfb;
            rfb.scaleViewport = true;
            rfb.addEventListener("connect", () => {
                if (!disposed) {
                    setConnected(true);
                    setState("Connected");
                }
            });
            rfb.addEventListener("disconnect", (e) => {
                if (!disposed) {
                    setConnected(false);
                    setFields([]);
                    setCredentials({});
                    setFingerprint("");
                    setState(
                        reason ||
                            (e.detail.clean
                                ? "Disconnected"
                                : "Connection lost. Check the address, viewer credentials, and server.")
                    );
                }
            });
            rfb.addEventListener("credentialsrequired", (e) => {
                if (!disposed) setFields(e.detail.types);
            });
            rfb.addEventListener("securityfailure", (e) => {
                reason = e.detail.reason || "Server rejected authentication.";
                if (!disposed) setState(reason);
            });
            rfb.addEventListener("serververification", async (e) => {
                const digest = await crypto.subtle.digest("SHA-256", e.detail.publickey);
                if (!disposed)
                    setFingerprint(
                        Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, "0")).join(":")
                    );
            });
        })().catch((e) => {
            if (!disposed) setState(String(e));
            if (capability) void api({ op: "vnc-close", id: capability }).catch(() => {});
        });
        return () => {
            disposed = true;
            viewer.current?.disconnect();
            viewer.current = null;
            if (capability) void api({ op: "vnc-close", id: capability }).catch(() => {});
        };
    }, [env, host, port, attempt]);

    return (
        <section className="remote-vnc gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/12 bg-white/[0.03] px-3 py-2">
                <div className="flex items-center gap-2 min-w-0">
                    <span
                        className={cn(
                            "h-2 w-2 shrink-0 rounded-full",
                            connected ? "bg-accent" : state === "Connecting…" ? "bg-amber-400 animate-pulse" : "bg-red-400"
                        )}
                    />
                    <strong className="font-mono text-xs text-primary">
                        {host}:{port}
                    </strong>
                    <span role="status" className="truncate text-xs text-secondary">
                        {state}
                    </span>
                </div>
                <div className="flex items-center gap-1.5">
                    {connected && (
                        <button
                            type="button"
                            onClick={() => viewer.current?.sendCtrlAltDel()}
                            className={RemoteSecondaryBtnClass}
                        >
                            Ctrl+Alt+Delete
                        </button>
                    )}
                    {!connected && state !== "Connecting…" && !fields.length && (
                        <button
                            type="button"
                            onClick={() => {
                                setState("Connecting…");
                                setAttempt((n) => n + 1);
                            }}
                            className={RemotePrimaryBtnClass}
                        >
                            {ui("Reconnect", "重新连接")}
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={close}
                        className={connected ? RemoteDangerBtnClass : RemoteSecondaryBtnClass}
                    >
                        {connected ? ui("Disconnect", "断开") : ui("Back", "返回")}
                    </button>
                </div>
            </div>

            {fields.length > 0 && (
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        viewer.current?.sendCredentials(credentials);
                        setCredentials({});
                        setFields([]);
                    }}
                    className="flex flex-wrap items-end gap-2 rounded-xl border border-white/12 bg-white/[0.03] p-3"
                >
                    {fields.map((field) => (
                        <label key={field} className="flex flex-col gap-1 text-xs text-secondary">
                            {field}
                            <input
                                autoFocus={fields[0] === field}
                                type={field === "password" ? "password" : "text"}
                                value={credentials[field] ?? ""}
                                onChange={(e) => setCredentials({ ...credentials, [field]: e.target.value })}
                                className={RemoteInputClass}
                            />
                        </label>
                    ))}
                    <button type="submit" className={RemotePrimaryBtnClass}>
                        {ui("Sign in", "登录")}
                    </button>
                </form>
            )}

            {fingerprint && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2 text-xs">
                    <div className="font-medium text-amber-200">
                        {ui("Verify the server key fingerprint with the host owner.", "请与主机所有者核对服务器密钥指纹。")}
                    </div>
                    <pre className="rounded bg-black/40 p-2 font-mono text-[11px] text-primary break-all">
                        {fingerprint}
                    </pre>
                    <button
                        type="button"
                        onClick={() => {
                            viewer.current?.approveServer();
                            setFingerprint("");
                        }}
                        className={RemotePrimaryBtnClass}
                    >
                        {ui("Trust this connection", "信任此次连接")}
                    </button>
                </div>
            )}

            <div className="remote-vnc-screen rounded-xl border border-white/10" ref={surface} />
        </section>
    );
}
