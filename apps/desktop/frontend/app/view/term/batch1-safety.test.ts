// @vitest-environment jsdom
// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { atom } from "jotai";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => {
    const mod = {
        app: {
            setName: vi.fn(),
            setPath: vi.fn(),
            isPackaged: false,
            getPath: vi.fn(() => "/tmp/termove-test"),
            getVersion: vi.fn(() => "0.4.2"),
            getName: vi.fn(() => "Termove"),
            exit: vi.fn(),
            on: vi.fn(),
            once: vi.fn(),
        },
        ipcMain: {
            on: vi.fn(),
            once: vi.fn(),
            handle: vi.fn(),
            removeHandler: vi.fn(),
        },
        dialog: {
            showMessageBox: vi.fn(async () => ({ response: 0 })),
            showMessageBoxSync: vi.fn(() => 0),
            showErrorBox: vi.fn(),
        },
        shell: {
            openExternal: vi.fn(async () => {}),
        },
        BrowserWindow: {
            getAllWindows: vi.fn(() => []),
            getFocusedWindow: vi.fn(() => null),
        },
        BaseWindow: class {},
        WebContentsView: class {},
        Menu: {
            buildFromTemplate: vi.fn(),
            setApplicationMenu: vi.fn(),
        },
        session: {
            defaultSession: { webRequest: { onBeforeSendHeaders: vi.fn() } },
            fromPartition: vi.fn(() => ({
                setPermissionRequestHandler: vi.fn(),
                setPermissionCheckHandler: vi.fn(),
            })),
        },
        webContents: {
            fromId: vi.fn(),
            getAllWebContents: vi.fn(() => []),
        },
        screen: {
            getAllDisplays: vi.fn(() => []),
        },
        nativeTheme: {
            themeSource: "dark",
            on: vi.fn(),
        },
        safeStorage: {
            isEncryptionAvailable: vi.fn(() => false),
        },
    };
    return { ...mod, default: mod };
});

vi.mock("../../../../emain/emain-log", () => ({
    log: vi.fn(),
    initLog: vi.fn(),
}));

vi.mock("../../../../emain/emain-window", () => ({
    getAllWaveWindows: vi.fn(() => []),
    focusedWaveWindow: null,
    getWaveWindowById: vi.fn(),
    getWaveWindowByWorkspaceId: vi.fn(),
    applyThemeToAllWindows: vi.fn(),
}));

vi.mock("../../../../emain/emain-tabview", () => ({
    getTermoveTabViewByWebContentsId: vi.fn(),
}));

vi.mock("../../../../emain/emain-platform", () => ({
    isDev: false,
    isWindowsStore: false,
    isWindows: false,
    isMac: false,
    isLinux: true,
    unamePlatform: "linux",
    unameArch: "x64",
    getElectronAppBasePath: () => "/tmp/termove-test",
    getWaveDataDir: () => "/tmp/termove-test",
    getWaveConfigDir: () => "/tmp/termove-test",
    getElectronAppResourcesPath: () => "/tmp/termove-test",
}));

vi.mock("electron-updater", () => ({
    autoUpdater: {
        autoDownload: false,
        autoInstallOnAppQuit: false,
        channel: "latest",
        logger: null,
        on: vi.fn(),
        checkForUpdates: vi.fn(async () => null),
        quitAndInstall: vi.fn(),
    },
}));

const { mockFullConfigAtom, mockStaticTabIdAtom, mockModalOpenAtom } = vi.hoisted(() => {
    // Use dynamic atom factory via vitest hoisted-safe import
    return {
        mockFullConfigAtom: null as any,
        mockStaticTabIdAtom: null as any,
        mockModalOpenAtom: null as any,
    };
});

vi.mock("@/app/store/global", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/app/store/global")>();
    const { atom: createAtom } = await import("jotai");
    const fullConfigAtom = createAtom<FullConfigType>({
        settings: {
            "app:language": "zh",
            "term:osc52": "focus",
            "app:shortcutscheme": "terminal-first",
        },
    } as unknown as FullConfigType);
    const staticTabIdAtom = createAtom("tab-1");
    const modalOpenAtom = createAtom(false);
    return {
        ...actual,
        atoms: {
            fullConfigAtom,
            staticTabId: staticTabIdAtom,
            modalOpen: modalOpenAtom,
        },
        getOverrideConfigAtom: (_blockId: string, key: string) =>
            createAtom((get) => (get(fullConfigAtom)?.settings as Record<string, any>)?.[key]),
        getSettingsKeyAtom: (key: string) =>
            createAtom((get) => (get(fullConfigAtom)?.settings as Record<string, any>)?.[key]),
    };
});

import { BlockModel } from "@/app/block/block-model";
import { atoms, globalStore } from "@/app/store/global";
import { classifyCodexConnectionError } from "@/app/aipanel/codexpanel";
import { normalizeFollowHostConn, resolveFollowedTerminalBlockId } from "@/app/view/preview/preview-directory";
import { getBestUnit, getLastModifiedTime } from "@/app/view/preview/preview-directory-utils";
import * as keyutil from "@/util/keyutil";
import { stringToBase64 } from "@/util/util";
import { buildTaskClosePrompt, evaluateTaskCloseGuard } from "../../../../emain/emain-taskguard";
import { evaluateUpdaterSecurityPolicy } from "../../../../emain/updater";
import { isAllowedWebviewNavigationUrl, isAllowedWebviewPermission } from "../../../../emain/emain-util";
import { handleOsc52Command } from "./osc-handlers";
import {
    describeSessionController,
    formatSharedSessionHeaderTitle,
    isSharedSessionAwaitingReconnect,
    parseSharedSessionMeta,
} from "./shared-session-state";

void mockFullConfigAtom;
void mockStaticTabIdAtom;
void mockModalOpenAtom;

describe("Batch 1 safety & input protection", () => {
    beforeEach(() => {
        BlockModel.resetInstance();
        globalStore.set(atoms.fullConfigAtom, {
            settings: {
                "app:language": "zh",
                "term:osc52": "focus",
                "app:shortcutscheme": "terminal-first",
            },
        } as unknown as FullConfigType);
        globalStore.set(atoms.staticTabId, "tab-1");
        globalStore.set(atoms.modalOpen, false);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        keyutil.setKeyUtilPlatform("darwin");
        keyutil.setShortcutScheme("terminal-first");
    });

    it("Item 1 & 3: buildTaskClosePrompt separates terminating local tasks from detaching persistent sessions", () => {
        const prompt = buildTaskClosePrompt(
            "tab",
            [
                {
                    blockid: "blk-1",
                    connection: "local",
                    kind: "local-command",
                    command: "ping.exe",
                    willterminate: true,
                },
                {
                    blockid: "blk-2",
                    connection: "prod-mac",
                    kind: "persistent-session",
                    sessionid: "11111111-2222-3333-4444-555555555555",
                    sessionname: "NightlyBuild",
                    willterminate: false,
                },
            ],
            {
                fullConfig: { settings: { "app:language": "zh" } } as unknown as FullConfigType,
            }
        );

        expect(prompt.defaultId).toBe(0);
        expect(prompt.cancelId).toBe(0);
        expect(prompt.type).toBe("warning");
        expect(prompt.message).toContain("ping.exe");
        expect(prompt.message).toContain("将会被终止");
        expect(prompt.message).toContain("NightlyBuild");
        expect(prompt.message).toContain("仅断开连接");
    });

    it("Item 1 fail-safe: RPC timeout or failure with task protection enabled prompts and defaults to Cancel across tab, block, window, and quit", () => {
        for (const scope of ["tab", "block", "window", "quit"] as const) {
            const decision = evaluateTaskCloseGuard({
                scope,
                protectRunningTasks: true,
                tasks: [],
                statusUnknown: true,
                fullConfig: { settings: { "app:language": "zh" } } as unknown as FullConfigType,
            });
            expect(decision.shouldPrompt).toBe(true);
            expect(decision.prompt).not.toBeNull();
            expect(decision.prompt!.defaultId).toBe(0);
            expect(decision.prompt!.cancelId).toBe(0);
            expect(decision.prompt!.type).toBe("warning");
            expect(decision.prompt!.message).toContain("无法确认");
        }

        // When protection is explicitly disabled and no dirty/transfer/alwaysConfirm, no prompt is shown even if unknown
        const unprotected = evaluateTaskCloseGuard({
            scope: "block",
            protectRunningTasks: false,
            tasks: [],
            statusUnknown: true,
        });
        expect(unprotected.shouldPrompt).toBe(false);

        // When status is known and no tasks/dirty/transfer/alwaysConfirm, closing proceeds without prompt
        const idleKnown = evaluateTaskCloseGuard({
            scope: "tab",
            protectRunningTasks: true,
            tasks: [],
            statusUnknown: false,
        });
        expect(idleKnown.shouldPrompt).toBe(false);
    });

    it("Item 32 & 33: file sizes format cleanly (77 B, 0 B) and localized Chinese date avoids US AM/PM format", () => {
        expect(getBestUnit(0)).toBe("0 B");
        expect(getBestUnit(77)).toBe("77 B");
        expect(getBestUnit(1536)).toBe("1.5 KB");
        const now = Date.now();
        const zhDate = getLastModifiedTime(now, true);
        expect(zhDate).toMatch(/^\d{2}-\d{2} \d{2}:\d{2}$/);
        expect(zhDate).not.toMatch(/AM|PM/i);
    });

    it("Item 2 & 5: BlockModel tracks modal input lock and persistent connection switch failure", () => {
        const bm = BlockModel.getInstance();
        expect(bm.isBlockInputLocked("blk-1")).toBe(false);
        bm.setBlockInputLocked("blk-1", true);
        expect(bm.isBlockInputLocked("blk-1")).toBe(true);
        bm.setBlockInputLocked("blk-1", false);
        expect(bm.isBlockInputLocked("blk-1")).toBe(false);

        bm.setBlockConnSwitchState("blk-1", {
            blockId: "blk-1",
            targetConn: "demo@127.0.0.1:9",
            currentHostLabel: "本机 (Alienware)",
            status: "error",
            error: "连接被拒绝",
            updatedAt: Date.now(),
        });
        const state = globalStore.get(bm.getBlockConnSwitchStateAtom("blk-1"));
        expect(state?.status).toBe("error");
        expect(state?.targetConn).toBe("demo@127.0.0.1:9");
        expect(state?.currentHostLabel).toContain("本机");
    });

    it("Item 4 & 16: shared session metadata parser detects awaiting reconnect and formats clean header", () => {
        const legacyMeta: MetaType = {
            view: "term",
            controller: "cmd",
            cmd: `& 'C:\\Users\\demo\\wsh.exe' session --protocol 1 attach '11111111-2222-3333-4444-555555555555' --takeover --device 'Termove desktop'`,
        };
        const parsed = parseSharedSessionMeta(legacyMeta);
        expect(parsed.isShared).toBe(true);
        expect(parsed.sessionId).toBe("11111111-2222-3333-4444-555555555555");
        expect(isSharedSessionAwaitingReconnect(legacyMeta, "init")).toBe(true);
        expect(isSharedSessionAwaitingReconnect(legacyMeta, "done")).toBe(true);
        expect(isSharedSessionAwaitingReconnect(legacyMeta, "running")).toBe(false);

        const cleanTitle = formatSharedSessionHeaderTitle(
            { ...parsed, sessionName: "TrainJob", hostLabel: "MacMini" },
            "macmini",
            "running",
            true
        );
        expect(cleanTitle).toBe("MacMini · TrainJob · 已接管");
        expect(cleanTitle).not.toContain("--protocol");
        expect(cleanTitle).not.toContain("wsh.exe");

        const noController = describeSessionController({
            version: 1,
            id: "11111111-2222-3333-4444-555555555555",
            name: "TrainJob",
            created: 0,
            running: true,
            claimed: false,
            device: "",
            rows: 24,
            cols: 80,
        });
        expect(noController.controlledByOther).toBe(false);

        const unknownDeviceController = describeSessionController({
            version: 1,
            id: "11111111-2222-3333-4444-555555555555",
            name: "TrainJob",
            created: 0,
            running: true,
            claimed: true,
            device: "Unknown",
            rows: 24,
            cols: 80,
        });
        expect(unknownDeviceController.controlledByOther).toBe(true);
        expect(unknownDeviceController.label).not.toContain("Unknown");
    });

    it("Item 11: OSC 52 defaults to focus, blocks unfocused/background/other-tab writes, and respects off mode", async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        Object.defineProperty(navigator, "clipboard", {
            value: { writeText },
            configurable: true,
        });
        const hasFocusSpy = vi.spyOn(document, "hasFocus").mockReturnValue(true);
        Object.defineProperty(document, "hidden", { value: false, configurable: true });

        const payload = `c;${stringToBase64("hello-clip")}`;
        const makeTermWrap = (focused: boolean, tabId = "tab-1") =>
            ({
                tabId,
                nodeModel: { isFocused: atom(focused) },
            }) as any;

        // 1. Same window, unfocused pane -> blocked under focus mode
        handleOsc52Command(payload, "blk-osc", true, makeTermWrap(false, "tab-1"));
        expect(writeText).not.toHaveBeenCalled();

        // 2. Background window (document not focused) -> blocked under focus mode
        hasFocusSpy.mockReturnValue(false);
        handleOsc52Command(payload, "blk-osc", true, makeTermWrap(true, "tab-1"));
        expect(writeText).not.toHaveBeenCalled();

        // 3. Background tab -> blocked under focus mode
        hasFocusSpy.mockReturnValue(true);
        handleOsc52Command(payload, "blk-osc", true, makeTermWrap(true, "tab-2"));
        expect(writeText).not.toHaveBeenCalled();

        // 4. Active tab, focused window, focused pane -> allowed
        handleOsc52Command(payload, "blk-osc", true, makeTermWrap(true, "tab-1"));
        expect(writeText).toHaveBeenCalledWith("hello-clip");

        // 5. Off mode -> blocked even when focused
        writeText.mockClear();
        globalStore.set(atoms.fullConfigAtom, {
            settings: { "term:osc52": "off" },
        } as unknown as FullConfigType);
        handleOsc52Command(payload, "blk-osc", true, makeTermWrap(true, "tab-1"));
        expect(writeText).not.toHaveBeenCalled();

        // 6. Query "?" -> always blocked
        globalStore.set(atoms.fullConfigAtom, {
            settings: { "term:osc52": "always" },
        } as unknown as FullConfigType);
        handleOsc52Command("c;?", "blk-osc", true, makeTermWrap(true, "tab-1"));
        expect(writeText).not.toHaveBeenCalled();
    });

    it("Item 34: non-macOS Alt keys are recognized as Alt-only for terminal-first yielding", () => {
        keyutil.setKeyUtilPlatform("win32");
        keyutil.setShortcutScheme("terminal-first");
        const altD = keyutil.adaptFromReactOrNativeKeyEvent(
            new KeyboardEvent("keydown", { key: "d", code: "KeyD", altKey: true })
        );
        const ctrlShiftD = keyutil.adaptFromReactOrNativeKeyEvent(
            new KeyboardEvent("keydown", { key: "D", code: "KeyD", ctrlKey: true, shiftKey: true })
        );
        expect(keyutil.isAltOnlyShortcut(altD)).toBe(true);
        expect(keyutil.isAltOnlyShortcut(ctrlShiftD)).toBe(false);
        expect(keyutil.checkKeyPressed(ctrlShiftD, "Ctrl:Shift:d")).toBe(true);
    });

    it("Item 6: updater fails closed when Windows standalone build lacks publisherName signature verification", () => {
        const unsignedWin = evaluateUpdaterSecurityPolicy({
            platform: "win32",
            isWindowsStore: false,
            updaterConfig: { provider: "generic", url: "https://example.com" },
        });
        expect(unsignedWin.verifiedAutoInstallAllowed).toBe(false);
        expect(unsignedWin.reason).toBe("missing-windows-publisher-signature");

        const signedWin = evaluateUpdaterSecurityPolicy({
            platform: "win32",
            isWindowsStore: false,
            updaterConfig: { provider: "generic", publisherName: ["Nanming Technology"] },
        });
        expect(signedWin.verifiedAutoInstallAllowed).toBe(true);

        const storeWin = evaluateUpdaterSecurityPolicy({
            platform: "win32",
            isWindowsStore: true,
            updaterConfig: null,
        });
        expect(storeWin.verifiedAutoInstallAllowed).toBe(false);
        expect(storeWin.reason).toBe("store-managed");

        const genericLinux = evaluateUpdaterSecurityPolicy({
            platform: "linux",
            isWindowsStore: false,
            updaterConfig: { provider: "generic" },
        });
        expect(genericLinux.verifiedAutoInstallAllowed).toBe(false);
    });

    it("Item 7: webview security denies sensitive permissions and non-http(s) guest navigations", () => {
        expect(isAllowedWebviewPermission("fullscreen")).toBe(true);
        for (const perm of [
            "media",
            "geolocation",
            "notifications",
            "clipboard-read",
            "usb",
            "hid",
            "serial",
            "openExternal",
        ]) {
            expect(isAllowedWebviewPermission(perm)).toBe(false);
        }
        expect(isAllowedWebviewNavigationUrl("https://termove.nanmingtech.com")).toBe(true);
        expect(isAllowedWebviewNavigationUrl("http://localhost:3000")).toBe(true);
        expect(isAllowedWebviewNavigationUrl("about:blank")).toBe(true);
        expect(isAllowedWebviewNavigationUrl("file:///C:/Windows/win.ini")).toBe(false);
        expect(isAllowedWebviewNavigationUrl("javascript:alert(1)")).toBe(false);
    });

    it("Item 38: desktop package metadata sets Nanming Tech author/email + Linux maintainer while preserving upstream attribution and Store override", () => {
        const desktopRoot = path.resolve(import.meta.dirname, "../../../..");
        const pkg = JSON.parse(readFileSync(path.join(desktopRoot, "package.json"), "utf8"));
        expect(pkg.author.name).toBe("Nanming Tech");
        expect(pkg.author.email).toBe("hello@nanmingtech.com");
        expect(pkg.contributors.some((c: { name: string }) => /Command Line Inc/i.test(c.name))).toBe(true);
        expect(pkg.build.appId).toBe("dev.commandline.termove");

        const notice = readFileSync(path.join(desktopRoot, "NOTICE"), "utf8");
        expect(notice).toContain("Command Line Inc.");
        expect(notice).toContain("Nanming Tech");

        const require = createRequire(import.meta.url);
        const configPath = path.join(desktopRoot, "electron-builder.config.cjs");
        delete require.cache[require.resolve(configPath)];
        const defaultCfg = require(configPath);
        expect(defaultCfg.linux.maintainer).toBe("Nanming Tech <hello@nanmingtech.com>");
        expect(defaultCfg.extraMetadata).toBeUndefined();

        const prevStore = process.env.RENDERER_VITE_STORE_PUBLISHER;
        try {
            process.env.RENDERER_VITE_STORE_PUBLISHER = "Wanying Zhang";
            delete require.cache[require.resolve(configPath)];
            const storeCfg = require(configPath);
            expect(storeCfg.extraMetadata.author.name).toBe("Wanying Zhang");
            expect(storeCfg.linux.maintainer).toBe("Nanming Tech <hello@nanmingtech.com>");
        } finally {
            if (prevStore === undefined) {
                delete process.env.RENDERER_VITE_STORE_PUBLISHER;
            } else {
                process.env.RENDERER_VITE_STORE_PUBLISHER = prevStore;
            }
            delete require.cache[require.resolve(configPath)];
        }
    });

    it("Item 15 & 20: SessionsView @container spans full flex width and TeamAccess uses GET reachability check", () => {
        const sessionsSrc = readFileSync(path.resolve(import.meta.dirname, "../sessions/sessions.tsx"), "utf8");
        expect(sessionsSrc).toMatch(/className="[^"]*@container[^"]*w-full[^"]*"/);
        const teamSrc = readFileSync(path.resolve(import.meta.dirname, "../sessions/teamaccess.tsx"), "utf8");
        expect(teamSrc).not.toContain("curl -fsSI");
        expect(teamSrc).toContain("curl -fsS -o /dev/null");
        const relaySrc = readFileSync(path.resolve(import.meta.dirname, "../sessions/relaydevices.tsx"), "utf8");
        expect(relaySrc).toContain("wsh session relay serve --listen 127.0.0.1:9443");
    });

    it("Item 18: classifyCodexConnectionError only blames missing CLI for explicit codex binary errors and classifies empty/cwd ENOENT safely", () => {
        expect(classifyCodexConnectionError("Install Codex CLI and make it available on PATH, then reconnect.")).toBe(
            "not-installed"
        );
        expect(classifyCodexConnectionError("请先安装 Codex CLI 并将其加入系统 PATH 环境变量，然后再重新连接。")).toBe(
            "not-installed"
        );
        expect(classifyCodexConnectionError("spawn codex ENOENT")).toBe("not-installed");
        expect(classifyCodexConnectionError("Error: spawn codex.exe ENOENT")).toBe("not-installed");
        expect(classifyCodexConnectionError("bash: codex: command not found")).toBe("not-installed");
        expect(classifyCodexConnectionError("'codex' is not recognized as an internal or external command")).toBe(
            "not-installed"
        );

        // Arbitrary ENOENT lines that happen to mention codex (config file or workspace dir) MUST NOT misdiagnose as CLI not installed!
        expect(classifyCodexConnectionError("ENOENT: no such file or directory, open /home/demo/.codex/config.toml")).not.toBe(
            "not-installed"
        );
        expect(classifyCodexConnectionError("Codex workspace directory unavailable: ENOENT")).toBe("workspace");
        expect(classifyCodexConnectionError("ENOENT: no such file or directory, chdir '/tmp/deleted-folder'")).toBe(
            "workspace"
        );
        // Empty error MUST be unknown, NEVER "not installed"!
        expect(classifyCodexConnectionError("")).toBe("unknown");
        expect(classifyCodexConnectionError("   ")).toBe("unknown");
        // Auth & permission & generic errors
        expect(classifyCodexConnectionError("HTTP 401 unauthorized token")).toBe("auth");
        expect(classifyCodexConnectionError("EACCES: permission denied")).toBe("permission");
        expect(classifyCodexConnectionError("socket hang up")).toBe("unknown");
    });

    it("Item 19: follow-terminal preserves recently focused T2 when clicking Files, normalizes local host, and never crosses SSH/WSL", () => {
        expect(normalizeFollowHostConn("")).toBe("local");
        expect(normalizeFollowHostConn(undefined)).toBe("local");
        expect(normalizeFollowHostConn("local")).toBe("local");
        expect(normalizeFollowHostConn("local:gitbash")).toBe("local");
        expect(normalizeFollowHostConn("dev@linux")).toBe("dev@linux");
        expect(normalizeFollowHostConn("wsl://Ubuntu")).toBe("wsl://Ubuntu");

        const blocks: Record<string, { meta: Record<string, any> }> = {
            "files-1": { meta: { view: "preview", connection: "" } },
            "t1": { meta: { view: "term", connection: "", "cmd:cwd": "/dirA" } },
            "t2": { meta: { view: "term", connection: "local", "cmd:cwd": "/dirB" } },
            "t-ssh": { meta: { view: "term", connection: "dev@linux", "cmd:cwd": "/srv/app" } },
            "t-wsl": { meta: { view: "term", connection: "wsl://Ubuntu", "cmd:cwd": "/home/u" } },
        };
        const blockIds = ["files-1", "t1", "t2", "t-ssh", "t-wsl"];
        const getBlock = (id: string) => blocks[id];

        // 1. User focuses T2 (same local host via "local" vs "") -> tracks T2
        const step1 = resolveFollowedTerminalBlockId({
            followTerminalMode: "auto",
            blockIds,
            focusedBlockId: "t2",
            lastFocusedTermBlockId: null,
            previewConn: "",
            getBlock,
        });
        expect(step1.targetBlockId).toBe("t2");
        expect(step1.nextLastFocusedTermBlockId).toBe("t2");

        // 2. User clicks into Files panel -> MUST keep T2, NEVER jump back to T1!
        const step2 = resolveFollowedTerminalBlockId({
            followTerminalMode: "auto",
            blockIds,
            focusedBlockId: "files-1",
            lastFocusedTermBlockId: step1.nextLastFocusedTermBlockId,
            previewConn: "",
            getBlock,
        });
        expect(step2.targetBlockId).toBe("t2");
        expect(step2.nextLastFocusedTermBlockId).toBe("t2");

        // 3. User focuses an SSH or WSL terminal -> local Files panel MUST NOT cross hosts and still preserves T2!
        const step3 = resolveFollowedTerminalBlockId({
            followTerminalMode: "auto",
            blockIds,
            focusedBlockId: "t-ssh",
            lastFocusedTermBlockId: step2.nextLastFocusedTermBlockId,
            previewConn: "",
            getBlock,
        });
        expect(step3.targetBlockId).toBe("t2");

        // 4. SSH Files panel follows ONLY the matching SSH terminal, never local or WSL
        const step4 = resolveFollowedTerminalBlockId({
            followTerminalMode: "auto",
            blockIds,
            focusedBlockId: "t2",
            lastFocusedTermBlockId: null,
            previewConn: "dev@linux",
            getBlock,
        });
        expect(step4.targetBlockId).toBe("t-ssh");

        // 5. WSL Files panel follows ONLY matching WSL terminal
        const step5 = resolveFollowedTerminalBlockId({
            followTerminalMode: "auto",
            blockIds,
            focusedBlockId: "t1",
            lastFocusedTermBlockId: null,
            previewConn: "wsl://Ubuntu",
            getBlock,
        });
        expect(step5.targetBlockId).toBe("t-wsl");

        // Verify stale-request & in-flight guards exist in preview-directory.tsx
        const dirSrc = readFileSync(path.resolve(import.meta.dirname, "../preview/preview-directory.tsx"), "utf8");
        expect(dirSrc).toContain("listRequestSeqRef");
        expect(dirSrc).toContain("listInFlightRef");
        expect(dirSrc).toContain("activeDirKeyRef");
    });

    it("Item 12, 30 & 32: no premature TestFlight claims, accurate Help release version split, and non-truncating transfer direction", () => {
        for (const rel of ["../helpview/helpview.tsx", "../sessions/pairdevice.tsx", "../sessions/sessions.tsx"]) {
            const src = readFileSync(path.resolve(import.meta.dirname, rel), "utf8");
            expect(src).not.toMatch(/TestFlight/i);
        }
        const helpSrc = readFileSync(path.resolve(import.meta.dirname, "../helpview/helpview.tsx"), "utf8");
        expect(helpSrc).toContain("CurrentOnboardingVersion");
        expect(helpSrc).toContain("0.4.2 Published Baseline Highlights");
        expect(helpSrc).not.toContain("Current Release: Termove 0.4.2 (with latest stability & safety fixes)");

        const transfersSrc = readFileSync(path.resolve(import.meta.dirname, "../remotetools/transfers.tsx"), "utf8");
        expect(transfersSrc).toContain('data-testid="transfer-direction-a"');
        expect(transfersSrc).toContain("whitespace-normal break-words");
        expect(transfersSrc).not.toMatch(/className="truncate">\s*<strong>\{ui\("Transfer direction:/);
    });
});
