// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { dialog, ipcMain, shell, type WebContents } from "electron";
import { spawn } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { getTermoveTabViewByWebContentsId } from "./emain-tabview";
import { getTermoveWindowById } from "./emain-window";

function launchCodex() {
    const args = ["app-server", "--listen", "stdio://"];
    const dirs = (process.env.PATH ?? "").split(path.delimiter).filter((p) => path.isAbsolute(p));
    const name = process.platform === "win32" ? "codex.exe" : "codex";
    for (const dir of dirs) {
        const binary = path.join(dir, name);
        if (existsSync(binary)) return spawn(binary, args, { cwd: homedir(), windowsHide: true, stdio: "pipe" });
        if (process.platform === "win32") {
            const npmEntry = path.join(dir, "node_modules", "@openai", "codex", "bin", "codex.js");
            if (existsSync(npmEntry))
                return spawn(process.execPath, [npmEntry, ...args], {
                    cwd: homedir(),
                    windowsHide: true,
                    stdio: "pipe",
                    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
                });
        }
    }
    throw new Error("Install Codex CLI and make it available on PATH, then reconnect.");
}

export type CodexPendingReview = {
    rpcId: string | number;
    method: string;
    amendment?: string[];
    permissions?: {
        network?: Record<string, unknown> | null;
        fileSystem?: Record<string, unknown> | null;
    } | null;
};

const ValidPermissionModes = new Set<CodexPermissionMode>(["read-only", "workspace-write", "full-access"]);

const PermissionModeRank: Record<CodexPermissionMode, number> = {
    "read-only": 0,
    "workspace-write": 1,
    "full-access": 2,
};

export function shouldInterruptOnPermissionChange(
    busy: boolean,
    runningMode: CodexPermissionMode | undefined,
    currentMode: CodexPermissionMode | undefined,
    nextMode: CodexPermissionMode
): boolean {
    if (!busy) return false;
    const effectiveRank = Math.max(
        PermissionModeRank[runningMode ?? "read-only"] ?? 0,
        PermissionModeRank[currentMode ?? "read-only"] ?? 0
    );
    const nextRank = PermissionModeRank[nextMode] ?? 0;
    return nextRank < effectiveRank;
}

export function codexPermissionConfig(mode: CodexPermissionMode | undefined, cwd: string) {
    const writableRoots = cwd && path.isAbsolute(cwd) ? [cwd] : [];
    switch (mode) {
        case "workspace-write":
            return {
                approvalPolicy: "on-request" as const,
                sandbox: "workspace-write" as const,
                sandboxPolicy: {
                    type: "workspaceWrite" as const,
                    writableRoots,
                    networkAccess: false,
                    excludeTmpdirEnvVar: false,
                    excludeSlashTmp: false,
                },
            };
        case "full-access":
            return {
                approvalPolicy: "never" as const,
                sandbox: "danger-full-access" as const,
                sandboxPolicy: {
                    type: "dangerFullAccess" as const,
                },
            };
        case "read-only":
        default:
            return {
                approvalPolicy: "untrusted" as const,
                sandbox: "read-only" as const,
                sandboxPolicy: {
                    type: "readOnly" as const,
                    networkAccess: false,
                },
            };
    }
}

export function buildCodexApprovalReply(review: CodexPendingReview, decision: CodexApprovalDecision) {
    if (review.method === "item/permissions/requestApproval") {
        if (decision === "decline") {
            return { permissions: {}, scope: "turn" as const };
        }
        const granted: Record<string, unknown> = {};
        if (review.permissions?.network) granted.network = review.permissions.network;
        if (review.permissions?.fileSystem) granted.fileSystem = review.permissions.fileSystem;
        return {
            permissions: granted,
            scope: decision === "once" ? ("turn" as const) : ("session" as const),
        };
    }
    if (decision === "decline") {
        return { decision: "decline" as const };
    }
    if (decision === "once") {
        return { decision: "accept" as const };
    }
    if (
        decision === "always" &&
        review.method === "item/commandExecution/requestApproval" &&
        Array.isArray(review.amendment) &&
        review.amendment.length > 0
    ) {
        return {
            decision: {
                acceptWithExecpolicyAmendment: {
                    execpolicy_amendment: review.amendment,
                },
            },
        };
    }
    return { decision: "acceptForSession" as const };
}

class PanelSession {
    state: CodexPanelState;
    child: ReturnType<typeof launchCodex>;
    requests = new Map<number, { resolve: (r: any) => void; reject: (e: Error) => void }>();
    reviews = new Map<string, CodexPendingReview>();
    private itemDetails = new Map<string, string>();
    private pendingUpdate: ReturnType<typeof setTimeout>;
    sequence = 0;
    thread = "";
    turn = "";
    activeTurnMode: CodexPermissionMode | undefined;
    interrupting = false;
    stopRequested = false;
    loginId = "";
    closed = false;
    changing = false;
    constructor(
        readonly owner: WebContents,
        directory?: string
    ) {
        this.state = {
            directory:
                directory && path.isAbsolute(directory) && statSync(directory, { throwIfNoEntry: false })?.isDirectory()
                    ? directory
                    : homedir(),
            connected: false,
            account: "",
            permissionMode: "read-only",
            loginPending: false,
            busy: false,
            error: "",
            messages: [],
            approvals: [],
            history: [],
            threadId: "",
        };
        this.child = launchCodex();
        const lines = createInterface({ input: this.child.stdout });
        lines.on("line", (line) => {
            try {
                this.receive(JSON.parse(line));
            } catch {
                this.close("Codex sent an unreadable response. Reconnect to continue.");
            }
        });
        this.child.stderr.resume();
        this.child.once("exit", () => this.close("Codex exited. Reconnect to continue."));
        this.child.once("error", () => this.close("Could not start Codex CLI."));
        this.child.stdin.on("error", () => this.close("The connection to Codex closed."));
    }

    notify() {
        clearTimeout(this.pendingUpdate);
        this.pendingUpdate = undefined;
        this.state.threadId = this.thread;
        if (!this.owner.isDestroyed() && !this.owner.isCrashed() && !this.owner.mainFrame?.detached) {
            this.owner.send("codex-panel-state", this.state);
        }
    }

    close(reason: string) {
        if (this.closed) return;
        this.closed = true;
        this.child.kill();
        this.requests.forEach((req) => req.reject(new Error(reason)));
        this.requests.clear();
        this.reviews.clear();
        Object.assign(this.state, {
            connected: false,
            account: "",
            permissionMode: "read-only",
            loginPending: false,
            busy: false,
            approvals: [],
            error: reason,
        });
        this.activeTurnMode = undefined;
        this.interrupting = false;
        this.notify();
    }

    write(data: object) {
        if (this.closed) throw new Error("Reconnect to Codex to continue.");
        this.child.stdin.write(JSON.stringify(data) + "\n");
    }

    async call(method: string, params: object = {}): Promise<any> {
        const id = ++this.sequence;
        let timer: ReturnType<typeof setTimeout>;
        try {
            return await new Promise((resolve, reject) => {
                this.requests.set(id, { resolve, reject });
                timer = setTimeout(() => this.close("Codex stopped responding. Reconnect to continue."), 45000);
                this.write({ id, method, params });
            });
        } finally {
            clearTimeout(timer);
            this.requests.delete(id);
        }
    }

    async start() {
        await this.call("initialize", {
            clientInfo: { name: "termove_desktop", version: "1" },
            capabilities: { experimentalApi: true },
        });
        this.write({ method: "initialized" });
        await this.account();
        this.state.connected = true;
    }

    async account() {
        const { account } = await this.call("account/read", { refreshToken: false });
        const identity = account?.email || (account?.type === "apiKey" ? "Personal API key" : account?.type || "");
        if (this.state.account && this.state.account !== identity) {
            if (this.state.busy) await this.interrupt();
            this.thread = "";
            this.turn = "";
            this.activeTurnMode = undefined;
            this.interrupting = false;
            this.state.busy = false;
            this.state.messages = [];
            this.state.history = [];
        }
        if (this.state.account !== identity) {
            this.state.model = "";
            this.state.permissionMode = "read-only";
        }
        this.state.account = identity;
        this.notify();
    }

    clearReviews() {
        for (const review of this.reviews.values()) {
            this.write({ id: review.rpcId, result: buildCodexApprovalReply(review, "decline") });
        }
        this.reviews.clear();
        this.state.approvals = [];
    }

    receive(msg: any) {
        if (!msg.method) {
            const wait = this.requests.get(msg.id);
            if (msg.error) wait?.reject(new Error(msg.error.message || "Codex request failed."));
            else wait?.resolve(msg.result);
            return;
        }
        const p = msg.params ?? {};
        if (msg.id != null) {
            const supported = [
                "item/commandExecution/requestApproval",
                "item/fileChange/requestApproval",
                "item/permissions/requestApproval",
            ].includes(msg.method);
            if (supported && this.state.busy && !this.interrupting && p.threadId === this.thread) {
                const pendingReview: CodexPendingReview = {
                    rpcId: msg.id,
                    method: msg.method,
                    permissions: msg.method === "item/permissions/requestApproval" ? p.permissions : undefined,
                };
                if (this.state.permissionMode === "full-access") {
                    this.write({
                        id: msg.id,
                        result: buildCodexApprovalReply(pendingReview, "session"),
                    });
                    return;
                }
                const id = String(msg.id);
                const amendment =
                    msg.method === "item/commandExecution/requestApproval" &&
                    Array.isArray(p.proposedExecpolicyAmendment) &&
                    p.proposedExecpolicyAmendment.length > 0 &&
                    p.proposedExecpolicyAmendment.every((part: unknown) => typeof part === "string")
                        ? (p.proposedExecpolicyAmendment as string[])
                        : undefined;
                this.reviews.set(id, {
                    ...pendingReview,
                    amendment,
                });
                const kind: CodexApprovalItem["kind"] = msg.method.includes("commandExecution")
                    ? "command"
                    : msg.method.includes("fileChange")
                      ? "file"
                      : "permissions";
                const detail = [
                    p.command || this.itemDetails.get(p.itemId),
                    p.cwd,
                    p.grantRoot,
                    p.reason,
                    p.additionalPermissions && JSON.stringify(p.additionalPermissions, null, 2),
                    p.permissions && JSON.stringify(p.permissions, null, 2),
                ]
                    .filter(Boolean)
                    .join("\n");
                this.state.approvals.push({
                    id,
                    kind,
                    title:
                        kind === "command"
                            ? "Run command?"
                            : kind === "file"
                              ? "Allow file changes?"
                              : "Grant additional permissions?",
                    detail: detail || "Codex did not supply a command or file preview.",
                    ...(amendment ? { amendmentRule: amendment.join(" ") } : {}),
                });
            } else if (supported) {
                this.write({
                    id: msg.id,
                    result: buildCodexApprovalReply({ rpcId: msg.id, method: msg.method }, "decline"),
                });
            } else this.write({ id: msg.id, error: { code: -32601, message: "Unsupported interaction in Termove." } });
        } else if (msg.method === "account/login/completed") {
            if (p.loginId && this.loginId && p.loginId !== this.loginId) return;
            this.loginId = "";
            this.state.loginPending = false;
            if (!p.success) this.state.error = p.error || "Sign-in was cancelled.";
            void this.account().catch(() => {});
        } else if (msg.method === "account/updated") {
            void this.account().catch(() => {});
        } else if (p.threadId !== this.thread || !this.thread) {
            return;
        } else if (msg.method === "turn/started") {
            this.turn = p.turn.id;
            if (this.stopRequested) void this.interrupt().catch(() => {});
        } else if (msg.method === "turn/completed") {
            this.itemDetails.clear();
            this.turn = "";
            this.activeTurnMode = undefined;
            this.interrupting = false;
            this.stopRequested = false;
            this.state.busy = false;
            this.reviews.clear();
            this.state.approvals = [];
            if (p.turn.error) this.state.error = p.turn.error.message;
        } else if (msg.method === "serverRequest/resolved") {
            this.reviews.delete(String(p.requestId));
            this.state.approvals = this.state.approvals.filter((a) => a.id !== String(p.requestId));
        } else if (msg.method === "item/started") {
            const item = p.item;
            if (item?.type === "commandExecution") this.itemDetails.set(item.id, item.command);
            if (item?.type === "fileChange") {
                const changes = (item.changes ?? []).map((change) => `${change.path}\n${change.diff || ""}`).join("\n");
                this.itemDetails.set(
                    item.id,
                    changes.length > 16000 ? changes.slice(0, 16000) + "\n[preview truncated]" : changes
                );
            }
            return;
        } else if (msg.method === "item/agentMessage/delta") {
            if (typeof p.itemId !== "string" || typeof p.delta !== "string") return;
            const message = this.state.messages.find((m) => m.id === p.itemId);
            if (message) message.text += p.delta;
            else this.state.messages.push({ id: p.itemId, speaker: "Codex", text: p.delta });
            if (!this.pendingUpdate) this.pendingUpdate = setTimeout(() => this.notify(), 100);
            return;
        } else if (msg.method === "item/completed") {
            this.itemDetails.delete(p.item?.id);
            if (p.item?.type !== "agentMessage") return;
            const message = this.state.messages.find((m) => m.id === p.item.id);
            if (message) message.text = p.item.text;
            else this.state.messages.push({ id: p.item.id, speaker: "Codex", text: p.item.text });
        } else return;
        this.notify();
    }

    async interrupt() {
        this.interrupting = true;
        this.clearReviews();
        if (this.turn) {
            this.stopRequested = false;
            await this.call("turn/interrupt", { threadId: this.thread, turnId: this.turn });
        } else this.stopRequested = true;
    }

    async action(a: CodexPanelAction) {
        this.state.error = "";
        if (a.type === "state" || a.type === "connect") return;
        if (!this.state.connected) throw new Error("Reconnect to Codex to continue.");
        if (this.state.busy && !["review", "stop", "setPermissionMode"].includes(a.type))
            throw new Error("Wait for the current response or stop it first.");
        switch (a.type) {
            case "login": {
                if (this.loginId) return;
                const login = await this.call("account/login/start", { type: "chatgpt" });
                this.loginId = login.loginId;
                this.state.loginPending = true;
                try {
                    const url = new URL(login.authUrl);
                    if (
                        url.protocol !== "https:" ||
                        !["auth.openai.com", "auth0.openai.com", "chatgpt.com"].includes(url.hostname)
                    )
                        throw new Error("Unexpected Codex sign-in address.");
                    await shell.openExternal(url.href);
                } catch (err) {
                    await this.action({ type: "cancelLogin" });
                    throw err;
                }
                break;
            }
            case "cancelLogin":
                if (this.loginId) await this.call("account/login/cancel", { loginId: this.loginId });
                this.loginId = "";
                this.state.loginPending = false;
                break;
            case "logout":
                await this.call("account/logout");
                this.thread = "";
                this.activeTurnMode = undefined;
                this.interrupting = false;
                this.state.permissionMode = "read-only";
                this.state.history = [];
                this.state.messages = [];
                await this.account();
                break;
            case "setPermissionMode": {
                if (!ValidPermissionModes.has(a.mode)) throw new Error("Invalid Codex permission mode.");
                const mustInterrupt = shouldInterruptOnPermissionChange(
                    this.state.busy,
                    this.activeTurnMode,
                    this.state.permissionMode,
                    a.mode
                );
                this.state.permissionMode = a.mode;
                if (this.state.busy && a.mode === "full-access") {
                    this.activeTurnMode = "full-access";
                }
                if (mustInterrupt) {
                    await this.interrupt();
                }
                break;
            }
            case "directory": {
                const parent = getTermoveWindowById(getTermoveTabViewByWebContentsId(this.owner.id)?.waveWindowId);
                const options: Electron.OpenDialogOptions = {
                    properties: ["openDirectory"],
                    defaultPath: this.state.directory,
                };
                const result = parent
                    ? await dialog.showOpenDialog(parent, options)
                    : await dialog.showOpenDialog(options);
                if (result.canceled) return;
                this.state.directory = result.filePaths[0];
                this.thread = "";
                this.state.messages = [];
                break;
            }
            case "newChat":
                this.thread = "";
                this.state.messages = [];
                break;
            case "history": {
                const result = await this.call("thread/list", {
                    limit: 40,
                    sortKey: "updated_at",
                    sourceKinds: ["cli", "vscode", "appServer", "exec"],
                });
                this.state.history = (result.data ?? []).map((t) => ({
                    id: t.id,
                    label: (t.name || t.preview || "Untitled chat").slice(0, 140),
                    directory: t.cwd,
                }));
                break;
            }
            case "resume": {
                if (!this.state.history.some((t) => t.id === a.id))
                    throw new Error("Choose a chat from this computer.");
                const perm = codexPermissionConfig(this.state.permissionMode, this.state.directory);
                const result = await this.call("thread/resume", {
                    threadId: a.id,
                    approvalPolicy: perm.approvalPolicy,
                    sandbox: perm.sandbox,
                    approvalsReviewer: "user",
                });
                this.thread = result.thread.id;
                this.state.model = result.model || "";
                this.state.directory = result.thread.cwd;
                this.state.messages = [];
                for (const turn of result.thread.turns ?? []) {
                    for (const item of turn.items ?? []) {
                        if (item.type === "agentMessage")
                            this.state.messages.push({ id: item.id, speaker: "Codex", text: item.text });
                        if (item.type === "userMessage")
                            this.state.messages.push({
                                id: item.id,
                                speaker: "You",
                                text: (item.content ?? [])
                                    .filter((c) => c.type === "text")
                                    .map((c) => c.text)
                                    .join("\n"),
                            });
                    }
                }
                break;
            }
            case "send": {
                if (!this.state.account) throw new Error("Sign in to Codex first.");
                if (typeof a.text !== "string" || !a.text.trim() || a.text.length > 100000)
                    throw new Error("Enter a message under 100,000 characters.");
                const mode = this.state.permissionMode ?? "read-only";
                this.activeTurnMode = mode;
                this.interrupting = false;
                this.state.busy = true;
                this.notify();
                try {
                    const perm = codexPermissionConfig(mode, this.state.directory);
                    if (!this.thread) {
                        const result = await this.call("thread/start", {
                            cwd: this.state.directory,
                            approvalPolicy: perm.approvalPolicy,
                            sandbox: perm.sandbox,
                            approvalsReviewer: "user",
                        });
                        this.thread = result.thread.id;
                        this.state.model = result.model || "";
                    }
                    if (this.stopRequested) {
                        this.stopRequested = false;
                        this.interrupting = false;
                        this.activeTurnMode = undefined;
                        this.state.busy = false;
                        break;
                    }
                    this.state.messages.push({ speaker: "You", id: "user-" + ++this.sequence, text: a.text });
                    const turnResult = await this.call("turn/start", {
                        threadId: this.thread,
                        cwd: this.state.directory,
                        approvalPolicy: perm.approvalPolicy,
                        sandboxPolicy: perm.sandboxPolicy,
                        approvalsReviewer: "user",
                        input: [{ type: "text", text: a.text }],
                    });
                    if (turnResult?.turn?.id && !this.turn) {
                        this.turn = turnResult.turn.id;
                    }
                    if (this.stopRequested) {
                        await this.interrupt();
                    }
                } catch (error) {
                    this.state.busy = false;
                    this.activeTurnMode = undefined;
                    this.interrupting = false;
                    this.stopRequested = false;
                    throw error;
                }
                break;
            }
            case "stop":
                if (this.state.busy) await this.interrupt();
                break;
            case "review": {
                const review = this.reviews.get(a.id);
                const decision: CodexApprovalDecision =
                    a.decision ?? (typeof a.allow === "boolean" ? (a.allow ? "once" : "decline") : undefined);
                if (!review || !decision || !["once", "session", "always", "decline"].includes(decision)) {
                    throw new Error("This approval has expired.");
                }
                this.write({ id: review.rpcId, result: buildCodexApprovalReply(review, decision) });
                this.reviews.delete(a.id);
                this.state.approvals = this.state.approvals.filter((r) => r.id !== a.id);
                break;
            }
            default:
                throw new Error("Unknown Codex action.");
        }
    }
}

export function registerCodexPanel() {
    const sessions = new Map<number, PanelSession>();
    ipcMain.handle("codex-panel-action", async (event, action: CodexPanelAction) => {
        const owner = event.sender;
        if (!getTermoveTabViewByWebContentsId(owner.id) || event.senderFrame !== owner.mainFrame)
            throw new Error("Open Codex in a Termove workspace.");
        let session = sessions.get(owner.id);
        if (action.type === "connect" && (!session || session.closed)) {
            const id = owner.id;
            if (!session)
                owner.once("destroyed", () => {
                    sessions.get(id)?.close("");
                    sessions.delete(id);
                });
            session = new PanelSession(owner, action.directory);
            sessions.set(id, session);
            try {
                await session.start();
            } catch (err) {
                session.close("Could not initialize Codex.");
                throw err;
            }
        } else if (!session) throw new Error("Connect to Codex first.");
        else if (["state", "stop", "review", "setPermissionMode"].includes(action.type)) await session.action(action);
        else {
            if (session.changing) throw new Error("Wait for the previous Codex action to finish.");
            session.changing = true;
            try {
                await session.action(action);
            } finally {
                session.changing = false;
            }
        }
        session.notify();
        return session.state;
    });
}
