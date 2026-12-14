import type { WebContents } from "electron";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import { emainText } from "./emain-i18n";

type Waiter = { resolve: (v: unknown) => void; reject: (error: Error) => void; timer: NodeJS.Timeout };
const sessions = new Map<string, SftpSession>();
export class SftpSession {
    private child: ChildProcessWithoutNullStreams;
    private pending = new Map<number, Waiter>();
    private sequence = 0;
    private stderr = "";
    readonly id = randomUUID();
    readonly ready: Promise<unknown>;
    constructor(
        helper: string,
        argv: string[],
        readonly owner: WebContents,
        readonly ownerTabId?: string
    ) {
        this.child = spawn(helper, ["sftp-bridge", ...argv], { stdio: "pipe", windowsHide: true });
        this.ready = this.wait(0);
        sessions.set(this.id, this);
        owner.once("destroyed", this.close);
        owner.once("render-process-gone", this.close);
        this.child.stderr.setEncoding("utf8").on("data", (chunk) => {
            this.stderr = (this.stderr + chunk).slice(-2048);
        });
        this.child.stdin.on("error", (err) => this.fail(err));
        this.child.once("error", (err) => this.fail(err));
        this.child.once("close", (code) =>
            this.fail(
                Error(
                    this.stderr.trim() ||
                        emainText(
                            "SFTP disconnected (" + code + "). Connect again to retry.",
                            "SFTP 已断开（退出码 " + code + "），请重新连接后重试。"
                        )
                )
            )
        );
        createInterface({ input: this.child.stdout }).on("line", (line) => {
            try {
                const reply = JSON.parse(line);
                const waiter = this.pending.get(reply.id);
                if (!waiter) return;
                this.pending.delete(reply.id);
                clearTimeout(waiter.timer);
                if (reply.error) waiter.reject(Error(reply.error));
                else waiter.resolve(reply.value);
            } catch {
                this.fail(Error(emainText("Unexpected response from the local SFTP client.", "本地 SFTP 客户端返回了异常响应。")));
                this.child.kill();
            }
        });
    }
    private wait(id: number) {
        return new Promise<unknown>((resolve, reject) => {
            const timer = setTimeout(() => {
                this.fail(Error(emainText("SFTP timed out. Reconnect and retry.", "SFTP 操作超时，请重新连接后重试。")));
                this.child.kill();
            }, 45000);
            this.pending.set(id, { resolve, reject, timer });
        });
    }
    private fail(error: Error) {
        for (const waiter of this.pending.values()) {
            clearTimeout(waiter.timer);
            waiter.reject(error);
        }
        this.pending.clear();
        sessions.delete(this.id);
        this.owner.removeListener("destroyed", this.close);
        this.owner.removeListener("render-process-gone", this.close);
    }
    request(operation: SftpOperation) {
        if (this.pending.size >= 20) throw Error(emainText("The SFTP connection is busy.", "当前 SFTP 连接正忙，请稍候。"));
        const id = ++this.sequence;
        const reply = this.wait(id);
        this.child.stdin.write(JSON.stringify({ ...operation, id }) + "\n");
        return reply;
    }
    close = () => {
        this.fail(Error(emainText("SFTP closed.", "SFTP 连接已关闭。")));
        this.child.stdin.end();
        const timer = setTimeout(() => this.child.kill(), 3000);
        timer.unref();
        this.child.once("close", () => clearTimeout(timer));
    };
}
export function ownedSftp(id: string, owner: WebContents) {
    const session = sessions.get(id);
    if (!session || session.owner !== owner)
        throw Error(emainText("SFTP disconnected. Connect again and retry.", "SFTP 已断开，请重新连接后重试。"));
    return session;
}

export function closeSftpSessionsForTab(ownerId: number, tabId: string) {
    if (!tabId) return;
    for (const session of [...sessions.values()]) {
        if (session.owner.id === ownerId && session.ownerTabId === tabId) {
            session.close();
        }
    }
}
