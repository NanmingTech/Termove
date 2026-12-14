import type { WebContents } from "electron";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { connect, type Socket } from "node:net";
import { createWebSocketStream, WebSocketServer, type WebSocket } from "ws";
import { emainText } from "./emain-i18n";

type Bridge = { owner: number; ownerTabId?: string; close: () => void };
const active = new Map<string, Bridge>();

export function closeVnc(id: string, sender: WebContents) {
    const bridge = active.get(id);
    if (bridge?.owner === sender.id) bridge.close();
}

export function closeVncForTab(ownerId: number, tabId: string) {
    if (!tabId) return;
    for (const bridge of [...active.values()]) {
        if (bridge.owner === ownerId && bridge.ownerTabId === tabId) {
            bridge.close();
        }
    }
}

// A one-use loopback WebSocket carries only the chosen RFB connection. The
// remote desktop block keeps its capability in memory until it disconnects.
export async function openVnc(host: string, port: number, sender: WebContents, ownerTabId?: string) {
    const key = randomBytes(32).toString("hex");
    const http = createServer((_, res) => {
        res.writeHead(404);
        res.end();
    });
    const server = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 1024 * 1024 });
    let client: WebSocket;
    let remote: Socket;
    let closed = false;
    const page = new URL(sender.mainFrame.url);
    const origins = page.protocol === "file:" ? ["null", "file://"] : [page.origin];
    const timeout = setTimeout(close, 20000);
    function close() {
        if (closed) return;
        closed = true;
        clearTimeout(timeout);
        active.delete(key);
        sender.removeListener("destroyed", close);
        sender.removeListener("render-process-gone", close);
        remote?.destroy();
        client?.terminate();
        server.close();
        if (http.listening) http.close();
    }
    http.on("upgrade", (req, socket, head) => {
        if (closed || client || req.url !== "/" + key || !origins.includes(req.headers.origin)) {
            socket.destroy();
            return;
        }
        server.handleUpgrade(req, socket, head, (ws) => {
            client = ws;
            http.close();
            ws.on("error", close);
            ws.once("close", close);
            remote = connect(port, host.replace(/^\[|\]$/g, ""));
            remote.on("error", close);
            remote.once("close", close);
            // Require an actual VNC server greeting before any renderer data
            // can reach the selected TCP service.
            let greeting = Buffer.alloc(0);
            function negotiate(chunk: Buffer) {
                greeting = Buffer.concat([greeting, chunk]);
                if (greeting.length < 12) return;
                if (!/^RFB \d{3}\.\d{3}\n$/.test(greeting.toString("ascii", 0, 12))) {
                    close();
                    return;
                }
                remote.pause();
                remote.removeListener("data", negotiate);
                clearTimeout(timeout);
                const stream = createWebSocketStream(ws);
                stream.on("error", close);
                stream.write(greeting);
                stream.pipe(remote);
                remote.pipe(stream);
            }
            remote.on("data", negotiate);
        });
    });
    sender.once("destroyed", close);
    sender.once("render-process-gone", close);
    active.set(key, { owner: sender.id, ownerTabId, close });
    try {
        await new Promise<void>((resolve, reject) => {
            http.once("error", reject);
            http.listen(0, "127.0.0.1", resolve);
        });
        const addr = http.address();
        if (closed || !addr || typeof addr === "string")
            throw new Error(emainText("The VNC connection was closed.", "VNC 连接已关闭。"));
        return { vncId: key, vncUrl: "ws://127.0.0.1:" + addr.port + "/" + key };
    } catch (e) {
        close();
        throw e;
    }
}
