// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { createRequire } from "node:module";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { configureAutoUpdater, getResolvedUpdateChannel, updater } from "./emain/updater";

const { packageVersion } = createRequire(import.meta.url)("./scripts/package-store.cjs");
const { config, check, setPath } = vi.hoisted(() => ({ config: vi.fn(), check: vi.fn(), setPath: vi.fn() }));
vi.mock("electron", () => ({
    app: { isPackaged: true, getPath: (name: string) => name, setName: vi.fn(), setPath },
    ipcMain: { on: vi.fn() },
}));
vi.mock("fs", () => ({ existsSync: () => true }));
vi.mock("./frontend/util/keyutil", () => ({ setKeyUtilPlatform: vi.fn() }));
vi.mock("./emain/keyringmigration", () => ({}));
vi.mock("electron-updater", () => ({ autoUpdater: { checkForUpdates: check, channel: "beta" } }));
vi.mock("./frontend/app/store/wshclientapi", () => ({ RpcApi: { GetFullConfigCommand: config } }));
vi.mock("./frontend/util/isdev", () => ({ isDev: () => false }));
vi.mock("./frontend/util/util", () => ({}));
vi.mock("./emain/emain-activity", () => ({}));
vi.mock("./emain/emain-i18n", () => ({}));
vi.mock("./emain/emain-util", () => ({}));
vi.mock("./emain/emain-window", () => ({}));
vi.mock("./emain/emain-wsh", () => ({}));

describe("Microsoft Store", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("keeps Store identities ordered across the first major release", () => {
        expect(packageVersion("0.4.1")).toBe("1.4.1.0");
        expect(packageVersion("1.0.0")).toBe("2.0.0.0");
        for (const version of ["0.4.1-beta", "1.0.1.1", "65535.0.0", "1.65536.0", "1.0.65536"]) {
            expect(() => packageVersion(version)).toThrow();
        }
    });

    it("skips updater configuration and downloads under package identity", async () => {
        vi.stubGlobal("process", Object.assign(Object.create(process), { windowsStore: true }));
        await configureAutoUpdater();
        expect(getResolvedUpdateChannel()).toBe("Microsoft Store");
        expect(config).not.toHaveBeenCalled();
        expect(check).not.toHaveBeenCalled();
        expect(updater).toBeUndefined();
    });

    it("isolates the Store profile even when an existing website profile and overrides are present", async () => {
        const env = { ...process.env, TERMOVE_HOME: "legacy", TERMOVE_CONFIG_HOME: "settings", TERMOVE_DATA_HOME: "db" };
        vi.stubGlobal("process", Object.assign(Object.create(process), { windowsStore: true, env }));
        const { getTermoveConfigDir, getTermoveDataDir } = await import("./emain/emain-platform");
        const root = join("home", ".termove-store");
        expect(getTermoveConfigDir()).toBe(join(root, "config"));
        expect(getTermoveDataDir()).toBe(join(root, "data"));
        expect(setPath).toHaveBeenCalledWith("userData", join(root, "electron"));
        expect(setPath).toHaveBeenCalledWith("sessionData", join(root, "electron"));
    });

    it("retains the configured website update channel outside MSIX", () => {
        expect(getResolvedUpdateChannel()).toBe("beta");
    });
});
