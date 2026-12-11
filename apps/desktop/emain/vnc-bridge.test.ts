import { EventEmitter, once } from "node:events";
import net from "node:net";
import { expect, it } from "vitest";
import { WebSocket } from "ws";
import { closeVnc, openVnc } from "./vnc-bridge";

it("binds one loopback capability to its workspace and only relays RFB after the server greeting", async () => {
    let remote: net.Socket;
    const server = net.createServer((s) => {
        remote = s;
        s.write("RFB 003.008\n");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const owner = Object.assign(new EventEmitter(), {
        id: 10,
        mainFrame: { url: "file:///Termove/index.html" },
    }) as unknown as Electron.WebContents;
    const result = await openVnc("127.0.0.1", (server.address() as net.AddressInfo).port, owner);
    try {
        const rejected = new WebSocket(result.vncUrl, { origin: "https://untrusted.invalid" });
        await once(rejected, "error");
        const ws = new WebSocket(result.vncUrl, { origin: "file://" });
        const [greeting] = await once(ws, "message");
        expect(greeting.toString()).toBe("RFB 003.008\n");
        const data = once(remote, "data");
        ws.send("RFB 003.008\n");
        expect((await data)[0].toString()).toBe("RFB 003.008\n");
        const ended = once(ws, "close");
        closeVnc(result.vncId, owner);
        await ended;
    } finally {
        closeVnc(result.vncId, owner);
        server.close();
    }
});
