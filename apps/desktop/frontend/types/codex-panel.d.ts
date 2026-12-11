// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

type CodexPermissionMode = "read-only" | "workspace-write" | "full-access";

type CodexApprovalDecision = "once" | "session" | "always" | "decline";

type CodexApprovalItem = {
    id: string;
    kind?: "command" | "file" | "permissions";
    title: string;
    detail: string;
    amendmentRule?: string;
};

type CodexPanelAction =
    | { type: "connect"; directory?: string }
    | { type: "login" | "cancelLogin" | "logout" | "directory" | "stop" | "newChat" | "history" | "state" }
    | { type: "resume"; id: string }
    | { type: "send"; text: string }
    | { type: "setPermissionMode"; mode: CodexPermissionMode }
    | { type: "review"; id: string; decision?: CodexApprovalDecision; allow?: boolean };

type CodexPanelState = {
    connected: boolean;
    directory: string;
    account: string;
    model?: string;
    permissionMode?: CodexPermissionMode;
    loginPending: boolean;
    busy: boolean;
    messages: { speaker: "You" | "Codex"; text: string; id: string }[];
    approvals: CodexApprovalItem[];
    history: { id: string; label: string; directory: string }[];
    threadId: string;
    error: string;
};
