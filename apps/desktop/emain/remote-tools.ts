import { app, dialog, ipcMain, shell } from "electron";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { connect } from "node:net";
import { basename, join } from "node:path";
import { getTermoveTabViewByWebContentsId } from "./emain-tabview";
import { ownedSftp, SftpSession } from "./sftp-session";
import { closeVnc, openVnc } from "./vnc-bridge";

type Tunnel = NonNullable<RemoteToolResult["tunnels"]>[number] & { process: ChildProcess; owner: number };
const tunnels = new Map<string, Tunnel>();
const configurations = new WeakMap<Electron.WebContents, Map<string, string>>();
function configOptions(sender: Electron.WebContents, id?: string) {
    if (!id) return [];
    const path = configurations.get(sender)?.get(id);
    if (!path) throw new Error("Choose the SSH config file again.");
    return ["-F", path];
}
const ssh =
    process.platform === "win32" ? join(process.env.SystemRoot, "System32", "OpenSSH", "ssh.exe") : "/usr/bin/ssh";
const options = [
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=8",
    "-o",
    "ServerAliveInterval=20",
    "-o",
    "ServerAliveCountMax=2",
];

function hostValue(value: string, login = false) {
    const parts = typeof value === "string" ? value.split("@") : [];
    const hostname = parts.pop() ?? "";
    if (
        (parts.length && (!login || parts.length !== 1 || !/^[a-zA-Z0-9_][\w.-]{0,63}$/.test(parts[0]))) ||
        !/^(?:[a-zA-Z0-9][a-zA-Z0-9.-]{0,252}|\[[a-fA-F0-9:]+\])$/.test(hostname)
    )
        throw new Error("Enter a host name, SSH alias, or bracketed IPv6 address.");
    return value;
}
function portValue(value: number) {
    if (!Number.isInteger(value) || value < 1 || value > 65535) throw new Error("Enter a port between 1 and 65535.");
    return value;
}
function tcp(host: string, port: number) {
    return new Promise<void>((resolve, reject) => {
        const socket = connect(port, host);
        socket.setTimeout(5000, () =>
            socket.destroy(new Error("Connection timed out. Check that the host is online and the port is reachable."))
        );
        socket.once("error", reject);
        socket.once("connect", () => {
            socket.destroy();
            resolve();
        });
    });
}
const commandStops = new Map<string, () => void>();
function remoteCommand(host: string, command: string, sender: Electron.WebContents, id?: string, config?: string) {
    if (typeof command !== "string" || !command.trim() || command.length > 8192 || command.includes("\0"))
        throw new Error("Enter a command of up to 8192 characters.");
    return new Promise<RemoteToolResult>((resolve, reject) => {
        const key = sender.id + "/" + (id || randomUUID());
        if (commandStops.has(key)) throw new Error("Command already running.");
        const child = spawn(ssh, [...configOptions(sender, config), ...options, "--", host, command], {
            windowsHide: true,
            stdio: ["ignore", "pipe", "pipe"],
        });
        let output = "";
        let truncated = false;
        const append = (chunk: string) => {
            if (output.length + chunk.length > 65536) truncated = true;
            output = (output + chunk).slice(-65536);
        };
        child.stdout.setEncoding("utf8").on("data", append);
        child.stderr.setEncoding("utf8").on("data", append);
        const stop = () => {
            child.kill();
        };
        sender.once("destroyed", stop);
        sender.once("render-process-gone", stop);
        commandStops.set(key, stop);
        const timeout = setTimeout(() => {
            append("\nCommand timed out after 60 seconds.");
            stop();
        }, 60000);
        child.once("error", reject);
        child.once("close", (code) => {
            clearTimeout(timeout);
            sender.removeListener("destroyed", stop);
            sender.removeListener("render-process-gone", stop);
            commandStops.delete(key);
            resolve({ exit: code ?? -1, message: output, truncated });
        });
    });
}

async function nativeViewer(protocol: "vnc" | "rdp", host: string, port: number) {
    if (protocol !== "vnc" && protocol !== "rdp") throw new Error("Choose RDP or VNC.");
    if (protocol === "vnc" && process.platform === "darwin") {
        await shell.openExternal("vnc://" + host + ":" + port);
        return;
    }
    if (protocol === "rdp" && process.platform === "darwin") {
        const dir = await mkdtemp(join(app.getPath("temp"), "termove-rdp-"));
        const file = join(dir, "session.rdp");
        try {
            await writeFile(file, "full address:s:" + host + ":" + port + "\r\nprompt for credentials:i:1\r\n", {
                mode: 0o600,
            });
            const error = await shell.openPath(file);
            if (error) throw new Error(error);
        } finally {
            setTimeout(() => {
                void rm(dir, { recursive: true, force: true }).catch(() => {});
            }, 60000).unref();
        }
        return;
    }
    const program =
        protocol === "vnc"
            ? "vncviewer"
            : process.platform === "win32"
              ? join(process.env.SystemRoot, "System32", "mstsc.exe")
              : "xfreerdp";
    const args = protocol === "vnc" ? [host + "::" + port] : ["/v:" + host + ":" + port];
    await new Promise<void>((resolve, reject) => {
        const child = spawn(program, args, { cwd: app.getPath("userData"), stdio: "ignore", detached: true });
        child.once("error", () =>
            reject(new Error("Install a compatible viewer (" + program + ") or use your web gateway."))
        );
        child.once("spawn", () => {
            child.unref();
            resolve();
        });
    });
}

export function registerRemoteTools() {
    app.once("will-quit", () => {
        for (const tunnel of tunnels.values()) tunnel.process.kill();
    });
    ipcMain.handle("remote-tools", async (event, action: RemoteToolAction): Promise<RemoteToolResult> => {
        if (!getTermoveTabViewByWebContentsId(event.sender.id) || event.senderFrame !== event.sender.mainFrame)
            throw new Error("Open Remote tools in your workspace.");
        switch (action.op) {
            case "sftp-connect": {
                const host = hostValue(action.host, true);
                const config = configOptions(event.sender, action.config);
                const argv = config.length ? ["--config", config[1]] : [];
                if (action.port) argv.push("--port", String(portValue(action.port)));
                argv.push("--", host);
                const { getTermoveDataDir } = await import("./emain-platform");
                const helper = join(getTermoveDataDir(), "bin", process.platform === "win32" ? "wsh.exe" : "wsh");
                const session = new SftpSession(helper, argv, event.sender);
                const home = await session.ready;
                return { sftp: { id: session.id, home: String(home) } };
            }
            case "sftp-request":
                return { sftpValue: await ownedSftp(action.id, event.sender).request(action.operation) };
            case "sftp-close":
                ownedSftp(action.id, event.sender).close();
                return {};
            case "vnc-open":
                return openVnc(hostValue(action.host), portValue(action.port), event.sender);
            case "vnc-close":
                closeVnc(action.id, event.sender);
                return {};
            case "select-ssh-config": {
                const selection = await dialog.showOpenDialog({
                    title: "Choose your OpenSSH configuration",
                    properties: ["openFile"],
                });
                if (selection.canceled || !selection.filePaths[0]) return {};
                const path = selection.filePaths[0];
                const stored = configurations.get(event.sender) ?? new Map<string, string>();
                const id = [...stored].find(([, existing]) => existing === path)?.[0] ?? randomUUID();
                stored.set(id, path);
                configurations.set(event.sender, stored);
                return { sshConfig: { id, name: basename(path), path } };
            }
            case "serial-ports": {
                if (process.platform === "win32") {
                    const exe = join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
                    const { stdout } = await promisify(execFile)(exe, ["-NoProfile","-NonInteractive","-Command","[IO.Ports.SerialPort]::GetPortNames()"], {windowsHide:true, timeout:6000});
                    return {serialPorts: stdout.split(/\s+/).filter(x => /^COM\d+$/i.test(x)).sort()};
                }
                const devices = (await readdir("/dev")).filter(x => /^(cu\.|tty(?:USB|ACM|S|AMA)\d)/.test(x));
                return {serialPorts: devices.sort().map(x => "/dev/" + x)};
            }
            case "save-host-archive": {
                if (typeof action.archive !== "string" || action.archive.length > 512 * 1024) throw Error("Invalid encrypted archive.");
                const parsed = JSON.parse(action.archive);
                if (parsed?.format !== "termove-hosts-v1" || typeof parsed.data !== "string") throw Error("Choose an encrypted Termove archive.");
                const destination = await dialog.showSaveDialog({title:"Export encrypted host archive",defaultPath:"termove-hosts.json", filters:[{name:"Termove encrypted archive",extensions:["json"]}]});
                if (destination.canceled || !destination.filePath) return {saved:false};
                await writeFile(destination.filePath,action.archive,{encoding:"utf8",mode:0o600});
                return {saved:true};
            }
            case "diagnose": {
                const host = hostValue(action.host).replace(/^\[|\]$/g, "");
                const port = portValue(action.port);
                const addresses = await lookup(host, { all: true });
                await tcp(host, port);
                return {
                    message:
                        "Resolved " +
                        addresses.map((a) => a.address).join(", ") +
                        ". TCP connection to port " +
                        port +
                        " succeeded.",
                };
            }
            case "viewer":
                await nativeViewer(action.protocol, hostValue(action.host), portValue(action.port));
                return { message: "Viewer started. Sign-in and connection status are shown in the external viewer." };
            case "run":
                return remoteCommand(
                    hostValue(action.host, true),
                    action.command,
                    event.sender,
                    action.id,
                    action.config
                );
            case "cancel-run":
                commandStops.get(event.sender.id + "/" + action.id)?.();
                return {};
            case "forward": {
                const host = hostValue(action.host, true);
                const local = portValue(action.localPort),
                    remote = portValue(action.remotePort);
                const dest = hostValue(action.destination);
                if (
                    [...tunnels.values()].some(
                        (t) =>
                            t.localPort === local &&
                            t.process.exitCode === null &&
                            !t.process.killed &&
                            t.status !== "Failed"
                    )
                )
                    throw new Error("A tunnel already uses that port.");
                const child = spawn(
                    ssh,
                    [
                        ...configOptions(event.sender, action.config),
                        ...options,
                        "-v",
                        "-N",
                        "-o",
                        "ExitOnForwardFailure=yes",
                        "-L",
                        "127.0.0.1:" + local + ":" + dest + ":" + remote,
                        "--",
                        host,
                    ],
                    { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] }
                );
                const tunnel: Tunnel = {
                    id: randomUUID(),
                    host,
                    localPort: local,
                    destination: dest,
                    remotePort: remote,
                    status: "Connecting",
                    process: child,
                    owner: event.sender.id,
                };
                tunnels.set(tunnel.id, tunnel);
                let detail = "";
                child.stderr.setEncoding("utf8").on("data", (line: string) => {
                    detail = (detail + line).slice(-4096);
                    if (detail.includes("Entering interactive session.") || detail.includes("pledge: network"))
                        tunnel.status = "Open";
                });
                child.once("error", (err) => {
                    tunnel.status = err.message;
                });
                child.once("close", (code) => {
                    tunnel.status =
                        code === 0
                            ? "Closed"
                            : detail
                                  .trim()
                                  .split("\n")
                                  .filter((l) => !l.startsWith("debug"))
                                  .slice(-1)[0] || "SSH ended (" + code + ")";
                });
                const dispose = () => {
                    child.kill();
                    tunnels.delete(tunnel.id);
                };
                event.sender.once("destroyed", dispose);
                child.once("close", () => event.sender.removeListener("destroyed", dispose));
                return {};
            }
            case "tunnels":
                return {
                    tunnels: [...tunnels.values()]
                        .map(({ process: _, owner, ...details }) => ({...details, own: owner === event.sender.id})),
                };
            case "show-tunnel-owner": {
                const tunnel = tunnels.get(action.id);
                const tab = tunnel && getTermoveTabViewByWebContentsId(tunnel.owner);
                const { getTermoveWindowByTabId } = await import("./emain-window");
                const win = tab && getTermoveWindowByTabId(tab.waveTabId);
                if (!win || win.isDestroyed()) throw new Error("The tab that opened this tunnel is closed.");
                if (win.isMinimized()) win.restore();
                win.show();
                win.focus();
                await win.setActiveTab(tab.waveTabId, true);
                return {};
            }
            case "stop": {
                const tunnel = tunnels.get(action.id);
                if (tunnel?.owner === event.sender.id) {
                    tunnel.process.kill();
                    tunnels.delete(action.id);
                }
                return {};
            }
            default:
                throw new Error("Unknown remote tool.");
        }
    });
}
