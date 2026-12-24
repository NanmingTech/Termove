import { EventEmitter } from "node:events";
import net from "node:net";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { registerRemoteTools } from "./remote-tools";

const hook = vi.hoisted(() => ({ handle: vi.fn() }));
vi.mock("electron", () => ({ ipcMain: hook, app: { once: vi.fn() }, shell: {} }));
vi.mock("./emain-tabview", () => ({ getTermoveTabViewByWebContentsId: () => ({}) }));

const sender = Object.assign(new EventEmitter(), { id: 7, mainFrame: {} });
const event = { sender, senderFrame: sender.mainFrame };
let request: (payload: RemoteToolAction) => Promise<RemoteToolResult>;
beforeAll(() => {
    registerRemoteTools();
    const route = hook.handle.mock.calls[0][1];
    request = (data) => route(event, data);
});
afterAll(() => sender.emit("destroyed"));

it("diagnoses only a concrete host and reachable port", async () => {
    const server = net.createServer((socket) => socket.end());
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
        const port = (server.address() as net.AddressInfo).port;
        expect((await request({ op: "diagnose", host: "127.0.0.1", port })).message).toContain("succeeded");
        await expect(request({ op: "diagnose", host: "-oProxyCommand=other", port })).rejects.toThrow("host name");
    } finally {
        server.close();
    }
});

it("probes Personal Relay over main-process HTTPS with strict TLS verification and rejects non-HTTPS", async () => {
    await expect(request({ op: "probe-relay", url: "http://127.0.0.1:9443" })).rejects.toThrow("https://");
    await expect(request({ op: "probe-relay", url: "https://user:pass@127.0.0.1:9443" })).rejects.toThrow("https://");

    // Plain TCP server speaking non-TLS should fail TLS handshake cleanly without bypassing certs
    const plainTcp = net.createServer((socket) => {
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.end();
    });
    await new Promise<void>((resolve) => plainTcp.listen(0, "127.0.0.1", resolve));
    try {
        const port = (plainTcp.address() as net.AddressInfo).port;
        const res = await request({ op: "probe-relay", url: `https://127.0.0.1:${port}` });
        expect(res.probeOk).toBe(false);
        expect(res.message).toMatch(/HTTPS\/TLS/i);
    } finally {
        plainTcp.close();
    }
});

it.skipIf(!process.env.TERMOVE_TEST_SSH_HOST)(
    "runs a confirmed command and forwards a local port through the selected OpenSSH host",
    async () => {
        const host = process.env.TERMOVE_TEST_SSH_HOST;
        const exec = await request({ op: "run", host, command: "printf termove-connected" });
        expect(exec.exit, exec.message).toBe(0);
        expect(exec.message).toContain("termove-connected");
        const allocator = net.createServer();
        await new Promise<void>((resolve) => allocator.listen(0, "127.0.0.1", resolve));
        const localPort = (allocator.address() as net.AddressInfo).port;
        await new Promise<void>((resolve) => allocator.close(() => resolve()));
        await request({ op: "forward", host, localPort, destination: "127.0.0.1", remotePort: 22 });
        const [job] = (await request({ op: "tunnels" })).tunnels;
        try {
            await vi.waitFor(async () => expect((await request({ op: "tunnels" })).tunnels[0].status).toBe("Open"), {
                timeout: 12000,
            });
            const greeting = await new Promise<string>((resolve, reject) => {
                const socket = net.connect(localPort, "127.0.0.1");
                socket.setTimeout(3000, () => socket.destroy(Error("no greeting")));
                socket.once("error", reject);
                socket.once("data", (data) => {
                    socket.destroy();
                    resolve(data.toString());
                });
            });
            expect(greeting).toMatch(/^SSH-/);
        } finally {
            await request({ op: "stop", id: job.id });
        }
        expect((await request({ op: "tunnels" })).tunnels).toHaveLength(0);
    },
    25000
);
