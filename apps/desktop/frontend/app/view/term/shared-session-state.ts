// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { uiText } from "@/app/store/ui-language";

export interface ParsedSharedSession {
    isShared: boolean;
    sessionId: string;
    sessionName: string;
    hostLabel: string;
    action: "attach" | "preview" | "team" | "devices";
    helper: string;
    rawCommand: string;
}

const SharedSessionCmdRe = /session\s+--protocol\s+1\s+(attach|preview)\s+'([0-9a-fA-F-]{36})'/;
const SharedSessionAdminRe = /session\s+--protocol\s+1\s+(team|devices)\b/;

export function parseSharedSessionMeta(meta?: MetaType): ParsedSharedSession {
    if (!meta) {
        return {
            isShared: false,
            sessionId: "",
            sessionName: "",
            hostLabel: "",
            action: "attach",
            helper: "",
            rawCommand: "",
        };
    }
    const rawCommand = typeof meta.cmd === "string" ? meta.cmd : "";
    const relayAttachId = typeof meta["session:relayattach"] === "string" ? meta["session:relayattach"].trim() : "";
    const explicitId = typeof meta["session:id"] === "string" ? meta["session:id"].trim() : "";
    const explicitName = typeof meta["session:name"] === "string" ? meta["session:name"].trim() : "";
    const explicitHost = typeof meta["session:hostlabel"] === "string" ? meta["session:hostlabel"].trim() : "";
    const explicitHelper = typeof meta["session:helper"] === "string" ? meta["session:helper"].trim() : "";
    const explicitAction = typeof meta["session:action"] === "string" ? meta["session:action"].trim() : "";
    const explicitShared = meta["session:shared"] === true;

    const cmdMatch = SharedSessionCmdRe.exec(rawCommand);
    const adminMatch = !cmdMatch ? SharedSessionAdminRe.exec(rawCommand) : null;

    const sessionId = explicitId || relayAttachId || (cmdMatch ? cmdMatch[2] : "");
    const isShared = explicitShared || Boolean(sessionId);
    let action: "attach" | "preview" | "team" | "devices" = "attach";
    if (
        explicitAction === "attach" ||
        explicitAction === "preview" ||
        explicitAction === "team" ||
        explicitAction === "devices"
    ) {
        action = explicitAction;
    } else if (cmdMatch && (cmdMatch[1] === "attach" || cmdMatch[1] === "preview")) {
        action = cmdMatch[1];
    } else if (adminMatch && (adminMatch[1] === "team" || adminMatch[1] === "devices")) {
        action = adminMatch[1];
    }

    return {
        isShared,
        sessionId,
        sessionName: explicitName,
        hostLabel: explicitHost,
        action,
        helper: explicitHelper,
        rawCommand,
    };
}

export function isSharedSessionAwaitingReconnect(meta?: MetaType, shellProcStatus?: string): boolean {
    const parsed = parseSharedSessionMeta(meta);
    if (!parsed.isShared) {
        return false;
    }
    if (parsed.action === "team" || parsed.action === "devices") {
        return false;
    }
    return shellProcStatus !== "running";
}

export function formatSharedSessionHeaderTitle(
    parsed: ParsedSharedSession,
    connection: string | undefined,
    shellProcStatus: string | undefined,
    isChinese: boolean
): string {
    const host =
        parsed.hostLabel ||
        (connection && connection !== "local" ? connection : isChinese ? "本机" : "Local");
    const name =
        parsed.sessionName ||
        (parsed.sessionId ? `#${parsed.sessionId.slice(0, 8)}` : isChinese ? "持久会话" : "Persistent session");
    let statusLabel: string;
    if (shellProcStatus === "running") {
        statusLabel =
            parsed.action === "preview"
                ? isChinese
                    ? "只读预览"
                    : "Preview"
                : isChinese
                  ? "已接管"
                  : "In control";
    } else {
        statusLabel = isChinese ? "历史画面 · 未连接" : "Snapshot · Not connected";
    }
    return `${host} · ${name} · ${statusLabel}`;
}

export function describeSessionController(session?: SessionInfo | null): {
    label: string;
    controlledByOther: boolean;
    controllerDevice: string;
} {
    if (!session) {
        return {
            label: uiText("Session status unavailable", "暂无法获取会话状态"),
            controlledByOther: false,
            controllerDevice: "",
        };
    }
    if (!session.running) {
        const exitSuffix =
            typeof session.exitcode === "number"
                ? uiText(` (exit ${session.exitcode})`, `（退出码 ${session.exitcode}）`)
                : "";
        return {
            label: uiText(`Session ended${exitSuffix}`, `会话已结束${exitSuffix}`),
            controlledByOther: false,
            controllerDevice: "",
        };
    }
    const rawDevice = (session.device ?? "").trim();
    if (!session.claimed) {
        return {
            label: uiText("Running on host · No active controller", "正在主机运行 · 当前无人控制"),
            controlledByOther: false,
            controllerDevice: "",
        };
    }
    if (!rawDevice || rawDevice.toLowerCase() === "unknown") {
        return {
            label: uiText(
                "Running on host · Controlled by another client (device name not provided)",
                "正在主机运行 · 正由其他客户端控制（未提供设备名）"
            ),
            controlledByOther: true,
            controllerDevice: uiText("another client", "其他客户端"),
        };
    }
    return {
        label: uiText(
            `Running on host · Controlled by ${rawDevice}`,
            `正在主机运行 · 当前控制者：${rawDevice}`
        ),
        controlledByOther: true,
        controllerDevice: rawDevice,
    };
}
