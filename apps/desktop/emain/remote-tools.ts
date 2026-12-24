import { app, dialog, ipcMain, shell } from "electron";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import https from "node:https";
import { connect, isIP } from "node:net";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { promisify } from "node:util";
import { emainText } from "./emain-i18n";
import { getTermoveTabViewByWebContentsId } from "./emain-tabview";
import { closeSftpSessionsForTab, ownedSftp, SftpSession } from "./sftp-session";
import { closeVnc, closeVncForTab, openVnc } from "./vnc-bridge";

type Tunnel = NonNullable<RemoteToolResult["tunnels"]>[number] & {
    process: ChildProcess;
    owner: number;
    ownerTabId?: string;
};
const tunnels = new Map<string, Tunnel>();

export function cleanupRemoteToolsForClosedTab(ownerId: number, tabId: string) {
    if (!tabId) return;
    for (const [id, tunnel] of [...tunnels.entries()]) {
        if (tunnel.owner === ownerId && tunnel.ownerTabId === tabId) {
            tunnel.process.kill();
            tunnels.delete(id);
        }
    }
    closeSftpSessionsForTab(ownerId, tabId);
    closeVncForTab(ownerId, tabId);
}
const configurations = new WeakMap<Electron.WebContents, Map<string, string>>();
function configOptions(sender: Electron.WebContents, id?: string) {
    if (!id) return [];
    const path = configurations.get(sender)?.get(id);
    if (!path) throw new Error(emainText("Choose the SSH config file again.", "请重新选择 SSH 配置文件。"));
    return ["-F", path];
}
function resolveSshBinary() {
    const candidate =
        process.platform === "win32"
            ? join(process.env.SystemRoot || "C:\\Windows", "System32", "OpenSSH", "ssh.exe")
            : "/usr/bin/ssh";
    return existsSync(candidate) ? candidate : "ssh";
}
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

function isValidHostToken(hostname: string): boolean {
    if (/^[a-zA-Z0-9_][a-zA-Z0-9._-]{0,252}$/.test(hostname)) {
        return true;
    }
    if (hostname.startsWith("[") && hostname.endsWith("]")) {
        return isIP(hostname.slice(1, -1)) === 6;
    }
    return isIP(hostname) === 6;
}

function hostValue(value: string, login = false) {
    const trimmed = typeof value === "string" ? value.trim() : "";
    const atIndex = login ? trimmed.lastIndexOf("@") : -1;
    const userPart = atIndex >= 0 ? trimmed.slice(0, atIndex) : "";
    const hostname = atIndex >= 0 ? trimmed.slice(atIndex + 1) : trimmed;
    if (
        (atIndex >= 0 && !/^[a-zA-Z0-9_][\w.@-]{0,63}$/.test(userPart)) ||
        (!login && trimmed.includes("@")) ||
        !isValidHostToken(hostname)
    ) {
        throw new Error(emainText("Enter a host name, SSH alias, or IPv6 address.", "请输入有效的主机名、SSH 别名或 IPv6 地址。"));
    }
    return trimmed;
}

function sshTargetHost(validated: string): string {
    const atIndex = validated.lastIndexOf("@");
    const prefix = atIndex >= 0 ? validated.slice(0, atIndex + 1) : "";
    const host = atIndex >= 0 ? validated.slice(atIndex + 1) : validated;
    return prefix + host.replace(/^\[|\]$/g, "");
}

function bracketHostIfIpv6(host: string): string {
    const raw = host.replace(/^\[|\]$/g, "");
    return isIP(raw) === 6 ? `[${raw}]` : raw;
}

function expandHomePath(filePath: string): string {
    if (filePath === "~") return homedir();
    if (filePath.startsWith("~/") || filePath.startsWith("~\\")) {
        return join(homedir(), filePath.slice(2));
    }
    return filePath;
}

export function parseSshConfigHosts(content: string): string[] {
    const seen = new Set<string>();
    const result: string[] = [];
    for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.replace(/#.*$/, "").trim();
        const match = /^Host(?:\s+|=)(.+)$/i.exec(line);
        if (!match) continue;
        for (const token of match[1].trim().split(/\s+/)) {
            const clean = token.replace(/^["']|["']$/g, "");
            if (!clean || clean.startsWith("-") || /[*?!]/.test(clean) || seen.has(clean)) continue;
            seen.add(clean);
            result.push(clean);
        }
    }
    return result;
}

type ResolvedSavedSsh = {
    target: string;
    port?: number;
    identities: string[];
    jump?: string;
};

async function resolveSavedConnection(name: string): Promise<ResolvedSavedSsh | null> {
    try {
        const { getTermoveConfigDir } = await import("./emain-platform");
        const file = join(getTermoveConfigDir(), "connections.json");
        if (!existsSync(file)) return null;
        const all = JSON.parse(await readFile(file, "utf8")) as Record<string, ConnKeywords>;
        const entry = all?.[name];
        const rawHost = entry?.["ssh:hostname"]?.trim();
        if (!entry || !rawHost) return null;
        const validHost = hostValue(rawHost, false).replace(/^\[|\]$/g, "");
        const user = entry["ssh:user"]?.trim();
        if (user && !/^[a-zA-Z0-9_][\w.@-]{0,63}$/.test(user)) return null;
        const target = (user ? `${user}@` : "") + validHost;
        const rawPort = entry["ssh:port"] ? Number(entry["ssh:port"]) : undefined;
        const port = rawPort && Number.isInteger(rawPort) && rawPort >= 1 && rawPort <= 65535 ? rawPort : undefined;
        const identities: string[] = [];
        for (const idFile of entry["ssh:identityfile"] ?? []) {
            if (typeof idFile === "string" && idFile.trim() && !/[\x00-\x1f\x7f]/.test(idFile)) {
                identities.push(expandHomePath(idFile.trim()));
            }
        }
        const jumps: string[] = [];
        for (const jumpRef of entry["ssh:proxyjump"] ?? []) {
            if (!jumpRef || typeof jumpRef !== "string") continue;
            const jumpCfg = all[jumpRef];
            if (jumpCfg?.["ssh:hostname"]) {
                const jHost = bracketHostIfIpv6(hostValue(jumpCfg["ssh:hostname"], false));
                const jUser = jumpCfg["ssh:user"]?.trim();
                const jPort = jumpCfg["ssh:port"] ? portValue(Number(jumpCfg["ssh:port"])) : undefined;
                jumps.push(`${jUser ? jUser + "@" : ""}${jHost}${jPort ? ":" + jPort : ""}`);
                for (const jKey of jumpCfg["ssh:identityfile"] ?? []) {
                    if (typeof jKey === "string" && jKey.trim() && !/[\x00-\x1f\x7f]/.test(jKey)) {
                        const expanded = expandHomePath(jKey.trim());
                        if (!identities.includes(expanded)) identities.push(expanded);
                    }
                }
            } else {
                jumps.push(sshTargetHost(hostValue(jumpRef, true)));
            }
        }
        return { target, port, identities, jump: jumps.length > 0 ? jumps.join(",") : undefined };
    } catch {
        return null;
    }
}

function savedToSshArgs(saved: ResolvedSavedSsh | null, overridePort?: number): string[] {
    if (!saved) {
        return overridePort ? ["-p", String(overridePort)] : [];
    }
    const args: string[] = [];
    const effectivePort = overridePort || saved.port;
    if (effectivePort) args.push("-p", String(effectivePort));
    if (saved.jump) args.push("-J", saved.jump);
    for (const key of saved.identities) args.push("-i", key);
    return args;
}

function portValue(value: number) {
    if (!Number.isInteger(value) || value < 1 || value > 65535)
        throw new Error(emainText("Enter a port between 1 and 65535.", "请输入 1 到 65535 之间的端口号。"));
    return value;
}
function tcp(host: string, port: number) {
    return new Promise<void>((resolve, reject) => {
        const socket = connect(port, host);
        socket.setTimeout(5000, () =>
            socket.destroy(
                new Error(
                    emainText(
                        "Connection timed out. Check that the host is online and the port is reachable.",
                        "连接超时，请确认目标主机在线且端口可达。"
                    )
                )
            )
        );
        socket.once("error", reject);
        socket.once("connect", () => {
            socket.destroy();
            resolve();
        });
    });
}
const commandStops = new Map<string, () => void>();
async function remoteCommand(
    host: string,
    command: string,
    sender: Electron.WebContents,
    id?: string,
    config?: string
) {
    if (typeof command !== "string" || !command.trim() || command.length > 8192 || command.includes("\0"))
        throw new Error(emainText("Enter a command of up to 8192 characters.", "请输入不超过 8192 个字符的命令。"));
    const cfgArgs = configOptions(sender, config);
    const saved = cfgArgs.length === 0 ? await resolveSavedConnection(host) : null;
    const target = saved ? saved.target : sshTargetHost(hostValue(host, true));
    const extraArgs = savedToSshArgs(saved);
    return new Promise<RemoteToolResult>((resolve, reject) => {
        const key = sender.id + "/" + (id || randomUUID());
        if (commandStops.has(key)) throw new Error(emainText("Command already running.", "命令正在执行中。"));
        const child = spawn(resolveSshBinary(), [...cfgArgs, ...options, ...extraArgs, "--", target, command], {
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
        let cleaned = false;
        const timeout = setTimeout(() => {
            append(emainText("\nCommand timed out after 60 seconds.", "\n命令执行超过 60 秒已超时。"));
            stop();
        }, 60000);
        const cleanup = () => {
            if (cleaned) return;
            cleaned = true;
            clearTimeout(timeout);
            sender.removeListener("destroyed", stop);
            sender.removeListener("render-process-gone", stop);
            commandStops.delete(key);
        };
        sender.once("destroyed", stop);
        sender.once("render-process-gone", stop);
        commandStops.set(key, stop);
        child.once("error", (err) => {
            cleanup();
            reject(err);
        });
        child.once("close", (code) => {
            cleanup();
            resolve({ exit: code ?? -1, message: output, truncated });
        });
    });
}

function spawnDetachedViewer(program: string, args: string[]): Promise<void> {
    const cwd = app.getPath ? app.getPath("userData") : homedir();
    return new Promise<void>((resolve, reject) => {
        const child = spawn(program, args, { cwd, stdio: "ignore", detached: true });
        child.once("error", reject);
        child.once("spawn", () => {
            child.unref();
            resolve();
        });
    });
}

async function nativeViewer(protocol: "vnc" | "rdp", host: string, port: number) {
    if (protocol !== "vnc" && protocol !== "rdp") throw new Error(emainText("Choose RDP or VNC.", "请选择 RDP 或 VNC 协议。"));
    const formattedHost = bracketHostIfIpv6(host);
    if (protocol === "vnc" && process.platform === "darwin") {
        await shell.openExternal("vnc://" + formattedHost + ":" + port);
        return;
    }
    if (protocol === "rdp" && process.platform === "darwin") {
        const dir = await mkdtemp(join(app.getPath("temp"), "termove-rdp-"));
        const file = join(dir, "session.rdp");
        try {
            await writeFile(
                file,
                "full address:s:" + formattedHost + ":" + port + "\r\nprompt for credentials:i:1\r\n",
                {
                    mode: 0o600,
                }
            );
            const error = await shell.openPath(file);
            if (error) throw new Error(error);
        } finally {
            setTimeout(() => {
                void rm(dir, { recursive: true, force: true }).catch(() => {});
            }, 60000).unref();
        }
        return;
    }
    const candidates: Array<[string, string[]]> =
        protocol === "vnc"
            ? [["vncviewer", [formattedHost + "::" + port]]]
            : process.platform === "win32"
              ? [
                    [
                        join(process.env.SystemRoot || "C:\\Windows", "System32", "mstsc.exe"),
                        ["/v:" + formattedHost + ":" + port],
                    ],
                ]
              : [
                    ["xfreerdp3", ["/v:" + formattedHost + ":" + port]],
                    ["xfreerdp", ["/v:" + formattedHost + ":" + port]],
                    ["remmina", ["-c", "rdp://" + formattedHost + ":" + port]],
                ];
    for (const [program, args] of candidates) {
        try {
            await spawnDetachedViewer(program, args);
            return;
        } catch {
            continue;
        }
    }
    throw new Error(
        emainText(
            "Install a compatible viewer (" + candidates.map(([p]) => p).join(" / ") + ") or use your web gateway.",
            "请安装兼容的客户端（" + candidates.map(([p]) => p).join(" / ") + "）或改用网页网关。"
        )
    );
}

export function registerRemoteTools() {
    app.once("will-quit", () => {
        for (const tunnel of tunnels.values()) tunnel.process.kill();
    });
    ipcMain.handle("remote-tools", async (event, action: RemoteToolAction): Promise<RemoteToolResult> => {
        if (!getTermoveTabViewByWebContentsId(event.sender.id) || event.senderFrame !== event.sender.mainFrame)
            throw new Error(emainText("Open Remote tools in your workspace.", "请在工作区中打开远程运维面板。"));
        switch (action.op) {
            case "sftp-connect": {
                const rawHost = typeof action.host === "string" ? action.host.trim() : "";
                const config = configOptions(event.sender, action.config);
                const saved = config.length === 0 ? await resolveSavedConnection(rawHost) : null;
                const target = saved ? saved.target : sshTargetHost(hostValue(rawHost, true));
                const argv = config.length ? ["--config", config[1]] : [];
                const effectivePort = action.port ? portValue(action.port) : saved?.port;
                if (effectivePort) argv.push("--port", String(effectivePort));
                if (saved?.jump) argv.push("--jump", saved.jump);
                for (const key of saved?.identities ?? []) argv.push("--identity", key);
                argv.push("--", target);
                const { getTermoveDataDir } = await import("./emain-platform");
                const helper = join(getTermoveDataDir(), "bin", process.platform === "win32" ? "wsh.exe" : "wsh");
                const senderTabId = getTermoveTabViewByWebContentsId(event.sender.id)?.waveTabId;
                const session = new SftpSession(helper, argv, event.sender, senderTabId);
                const home = await session.ready;
                return { sftp: { id: session.id, home: String(home) } };
            }
            case "sftp-request":
                return { sftpValue: await ownedSftp(action.id, event.sender).request(action.operation) };
            case "sftp-close":
                ownedSftp(action.id, event.sender).close();
                return {};
            case "vnc-open": {
                const rawHost = typeof action.host === "string" ? action.host.trim() : "";
                const saved = await resolveSavedConnection(rawHost);
                const vncHost = saved
                    ? saved.target.slice(saved.target.lastIndexOf("@") + 1)
                    : hostValue(rawHost).replace(/^\[|\]$/g, "");
                const senderTabId = getTermoveTabViewByWebContentsId(event.sender.id)?.waveTabId;
                return openVnc(vncHost, portValue(action.port), event.sender, senderTabId);
            }
            case "vnc-close":
                closeVnc(action.id, event.sender);
                return {};
            case "select-ssh-config": {
                const selection = await dialog.showOpenDialog({
                    title: emainText("Choose your OpenSSH configuration", "选择 OpenSSH 配置文件"),
                    properties: ["openFile"],
                });
                if (selection.canceled || !selection.filePaths[0]) return {};
                const path = selection.filePaths[0];
                let hosts: string[] = [];
                try {
                    hosts = parseSshConfigHosts(await readFile(path, "utf8"));
                } catch {}
                const stored = configurations.get(event.sender) ?? new Map<string, string>();
                const id = [...stored].find(([, existing]) => existing === path)?.[0] ?? randomUUID();
                stored.set(id, path);
                configurations.set(event.sender, stored);
                return { sshConfig: { id, name: basename(path), path, hosts } };
            }
            case "serial-ports": {
                if (process.platform === "win32") {
                    const exe = join(
                        process.env.SystemRoot || "C:\\Windows",
                        "System32",
                        "WindowsPowerShell",
                        "v1.0",
                        "powershell.exe"
                    );
                    const { stdout } = await promisify(execFile)(
                        exe,
                        ["-NoProfile", "-NonInteractive", "-Command", "[IO.Ports.SerialPort]::GetPortNames()"],
                        { windowsHide: true, timeout: 6000 }
                    );
                    return { serialPorts: stdout.split(/\s+/).filter((x) => /^COM\d+$/i.test(x)).sort() };
                }
                const devices = (await readdir("/dev")).filter((x) => /^(cu\.|tty(?:USB|ACM|S|AMA)\d)/.test(x));
                return { serialPorts: devices.sort().map((x) => "/dev/" + x) };
            }
            case "save-host-archive": {
                if (typeof action.archive !== "string" || action.archive.length > 512 * 1024)
                    throw Error(emainText("Invalid encrypted archive.", "无效的加密归档文件。"));
                const parsed = JSON.parse(action.archive);
                if (parsed?.format !== "termove-hosts-v1" || typeof parsed.data !== "string")
                    throw Error(emainText("Choose an encrypted Termove archive.", "请选择有效的 Termove 加密归档文件。"));
                const destination = await dialog.showSaveDialog({
                    title: emainText("Export encrypted host archive", "导出加密主机归档"),
                    defaultPath: "termove-hosts.json",
                    filters: [{ name: emainText("Termove encrypted archive", "Termove 加密归档"), extensions: ["json"] }],
                });
                if (destination.canceled || !destination.filePath) return { saved: false };
                await writeFile(destination.filePath, action.archive, { encoding: "utf8", mode: 0o600 });
                return { saved: true };
            }
            case "probe-relay": {
                const rawUrl = typeof action.url === "string" ? action.url.trim() : "";
                let parsed: URL;
                try {
                    parsed = new URL(rawUrl);
                } catch {
                    throw new Error(
                        emainText(
                            "Enter a valid https:// Personal Relay origin.",
                            "请输入有效的 https:// 个人中继地址。"
                        )
                    );
                }
                if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
                    throw new Error(
                        emainText(
                            "Personal Relay must use https:// without embedded credentials.",
                            "个人中继地址必须使用 https://，且不得包含内嵌凭据。"
                        )
                    );
                }
                const port = parsed.port ? portValue(Number(parsed.port)) : 443;
                const probeHost = parsed.hostname.replace(/^\[|\]$/g, "");
                const targetUrl = `${parsed.origin}/v1/sessions`;
                return await new Promise<RemoteToolResult>((resolve) => {
                    const req = https.request(
                        targetUrl,
                        {
                            method: "GET",
                            host: probeHost,
                            port,
                            path: "/v1/sessions",
                            servername: isIP(probeHost) ? undefined : probeHost,
                            rejectUnauthorized: true,
                            timeout: 6000,
                            headers: { Accept: "application/json" },
                        },
                        (res) => {
                            res.resume();
                            const status = res.statusCode ?? 0;
                            if (status === 401 || status === 403) {
                                resolve({
                                    probeOk: true,
                                    probeStatus: status,
                                    message: emainText(
                                        `Relay reachable and TLS certificate verified (${parsed.origin} returned HTTP ${status} awaiting device token). Ready to pair!`,
                                        `中继地址可达且 TLS 证书校验通过（${parsed.origin} 返回 HTTP ${status}，正在等待设备凭据）。可以开始配对！`
                                    ),
                                });
                            } else {
                                resolve({
                                    probeOk: false,
                                    probeStatus: status,
                                    message: emainText(
                                        `HTTPS connected (${parsed.origin}) but returned unexpected HTTP ${status}. Confirm this port serves Termove Personal Relay.`,
                                        `HTTPS 已连接（${parsed.origin}），但返回了异常状态码 HTTP ${status}。请确认该端口运行的是 Termove 个人中继。`
                                    ),
                                });
                            }
                        }
                    );
                    req.on("timeout", () => {
                        req.destroy(new Error("TLS/HTTPS request timed out after 6s"));
                    });
                    req.on("error", (err: NodeJS.ErrnoException) => {
                        const code = err.code ? ` (${err.code})` : "";
                        resolve({
                            probeOk: false,
                            message: emainText(
                                `HTTPS/TLS verification failed for ${parsed.origin}${code}: ${err.message}. Ensure the TLS certificate is trusted and matches ${probeHost}.`,
                                `对 ${parsed.origin} 的 HTTPS/TLS 校验失败${code}：${err.message}。请确认 TLS 证书受系统信任且证书域名/SAN 与 ${probeHost} 匹配。`
                            ),
                        });
                    });
                    req.end();
                });
            }
            case "diagnose": {
                const rawHost = typeof action.host === "string" ? action.host.trim() : "";
                const saved = await resolveSavedConnection(rawHost);
                const hostToCheck = saved
                    ? saved.target.slice(saved.target.lastIndexOf("@") + 1)
                    : hostValue(rawHost).replace(/^\[|\]$/g, "");
                const port = portValue(action.port);
                const addresses = await lookup(hostToCheck, { all: true });
                await tcp(hostToCheck, port);
                const addrList = addresses.map((a) => a.address).join(", ");
                return {
                    message: emainText(
                        "Resolved " + addrList + ". TCP connection to port " + port + " succeeded.",
                        "已解析地址 " + addrList + "，端口 " + port + " 的 TCP 连接成功。"
                    ),
                };
            }
            case "viewer": {
                const rawHost = typeof action.host === "string" ? action.host.trim() : "";
                const saved = await resolveSavedConnection(rawHost);
                const viewerHost = saved
                    ? saved.target.slice(saved.target.lastIndexOf("@") + 1)
                    : hostValue(rawHost).replace(/^\[|\]$/g, "");
                await nativeViewer(action.protocol, viewerHost, portValue(action.port));
                return {
                    message: emainText(
                        "Viewer started. Sign-in and connection status are shown in the external viewer.",
                        "已启动外部远程桌面客户端，请在外部窗口中完成登录并查看连接状态。"
                    ),
                };
            }
            case "run":
                return remoteCommand(
                    typeof action.host === "string" ? action.host.trim() : "",
                    action.command,
                    event.sender,
                    action.id,
                    action.config
                );
            case "cancel-run":
                commandStops.get(event.sender.id + "/" + action.id)?.();
                return {};
            case "forward": {
                const rawHost = typeof action.host === "string" ? action.host.trim() : "";
                const cfgArgs = configOptions(event.sender, action.config);
                const saved = cfgArgs.length === 0 ? await resolveSavedConnection(rawHost) : null;
                const target = saved ? saved.target : sshTargetHost(hostValue(rawHost, true));
                const displayHost = saved ? rawHost : target;
                const local = portValue(action.localPort),
                    remote = portValue(action.remotePort);
                const dest = bracketHostIfIpv6(hostValue(action.destination));
                if (
                    [...tunnels.values()].some(
                        (t) => t.localPort === local && t.process.exitCode === null && !t.process.killed
                    )
                )
                    throw new Error(emainText("A tunnel already uses that port.", "已有另一条隧道正在使用该本地端口。"));
                const child = spawn(
                    resolveSshBinary(),
                    [
                        ...cfgArgs,
                        ...options,
                        ...savedToSshArgs(saved),
                        "-v",
                        "-N",
                        "-o",
                        "ExitOnForwardFailure=yes",
                        "-L",
                        "127.0.0.1:" + local + ":" + dest + ":" + remote,
                        "--",
                        target,
                    ],
                    { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] }
                );
                const senderTabView = getTermoveTabViewByWebContentsId(event.sender.id);
                const tunnel: Tunnel = {
                    id: randomUUID(),
                    host: displayHost,
                    localPort: local,
                    destination: dest,
                    remotePort: remote,
                    status: "Connecting",
                    process: child,
                    owner: event.sender.id,
                    ownerTabId: senderTabView?.waveTabId,
                };
                tunnels.set(tunnel.id, tunnel);
                let detail = "";
                let muxReadyTimer: NodeJS.Timeout;
                const scheduleReadyCheck = () => {
                    if (muxReadyTimer || tunnel.status === "Open") return;
                    muxReadyTimer = setTimeout(() => {
                        if (child.exitCode === null && !child.killed && tunnel.status === "Connecting") {
                            tunnel.status = "Open";
                        }
                    }, 250);
                    muxReadyTimer.unref();
                };
                child.stderr.setEncoding("utf8").on("data", (line: string) => {
                    detail = (detail + line).slice(-4096);
                    if (detail.includes("Entering interactive session.") || detail.includes("pledge: network")) {
                        clearTimeout(muxReadyTimer);
                        tunnel.status = "Open";
                    } else if (
                        detail.includes("mux_client_forwards:") ||
                        detail.includes("Local connections to ")
                    ) {
                        scheduleReadyCheck();
                    }
                });
                child.once("error", (err) => {
                    clearTimeout(muxReadyTimer);
                    tunnel.status = err.message;
                });
                const dispose = () => {
                    clearTimeout(muxReadyTimer);
                    child.kill();
                    tunnels.delete(tunnel.id);
                };
                event.sender.once("destroyed", dispose);
                event.sender.once("render-process-gone", dispose);
                child.once("close", (code) => {
                    clearTimeout(muxReadyTimer);
                    event.sender.removeListener("destroyed", dispose);
                    event.sender.removeListener("render-process-gone", dispose);
                    tunnel.status =
                        code === 0
                            ? "Closed"
                            : detail
                                  .trim()
                                  .split(/\r?\n/)
                                  .filter((l) => !l.startsWith("debug"))
                                  .slice(-1)[0] || "SSH ended (" + code + ")";
                });
                return {};
            }
            case "tunnels":
                return {
                    tunnels: [...tunnels.values()].map(({ process: proc, owner, ownerTabId: _ownerTabId, ...details }) => ({
                        ...details,
                        own: owner === event.sender.id,
                        active: proc.exitCode === null && !proc.killed,
                    })),
                };
            case "show-tunnel-owner": {
                const tunnel = tunnels.get(action.id);
                const tab = tunnel && getTermoveTabViewByWebContentsId(tunnel.owner);
                const targetTabId = tunnel?.ownerTabId || tab?.waveTabId;
                const { findTermoveWindowForTabId, getTermoveWindowById } = await import("./emain-window");
                const win =
                    (targetTabId && (await findTermoveWindowForTabId(targetTabId))) ||
                    (tab?.waveWindowId ? getTermoveWindowById(tab.waveWindowId) : null);
                if (!win || win.isDestroyed() || !targetTabId || !(await win.hasWorkspaceTab(targetTabId))) {
                    throw new Error(
                        emainText("The tab that opened this tunnel is closed.", "创建此隧道的标签页已关闭。")
                    );
                }
                if (win.isMinimized()) win.restore();
                win.show();
                win.focus();
                await win.setActiveTab(targetTabId, true);
                return {};
            }
            case "stop": {
                const tunnel = tunnels.get(action.id);
                const exited = tunnel != null && (tunnel.process.exitCode !== null || tunnel.process.killed);
                if (tunnel && (tunnel.owner === event.sender.id || exited)) {
                    tunnel.process.kill();
                    tunnels.delete(action.id);
                }
                return {};
            }
            default:
                throw new Error(emainText("Unknown remote tool.", "未知的远程工具操作。"));
        }
    });
}
