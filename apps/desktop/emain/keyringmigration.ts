// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { app, safeStorage } from "electron";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export const previousProducts = ["TermBay", "Waddle"] as const;
type PreviousProduct = typeof previousProducts[number];

function decodeStore(ciphertext: string): string {
    const data = safeStorage.decryptString(Buffer.from(ciphertext, "base64"));
    const parsed = JSON.parse(data);
    if (!parsed || Array.isArray(parsed) || typeof parsed !== "object" ||
        Object.values(parsed).some((value) => typeof value !== "string")) {
        throw new Error("Invalid encrypted settings");
    }
    return data;
}

// Chromium selects one OS keyring identity per Electron process. Both worker
// operations return only ciphertext. Cleartext travels solely to the local
// encrypting process over its inherited IPC pipe, never via argv or a file.
async function runWorker(operation: PreviousProduct | "encrypt", data: string): Promise<string> {
    const profile = await mkdtemp(path.join(os.tmpdir(), "termove-keyring-"));
    try {
        const args = app.isPackaged ? [] : [app.getAppPath()];
        args.push("--user-data-dir=" + profile);
        const store = app.commandLine.getSwitchValue("password-store");
        if (store) args.push("--password-store=" + store);
        const child = spawn(process.execPath, args, {
            env: { ...process.env, TERMOVE_KEYRING_OPERATION: operation },
            stdio: ["ignore", "ignore", "ignore", "ipc"],
        });
        return await new Promise<string>((resolve, reject) => {
            let result: string;
            child.once("message", (message) => {
                if (typeof message === "string") result = message;
            });
            child.once("error", reject);
            child.once("close", (code) => {
                if (code === 0 && result) resolve(result);
                else reject(new Error("Could not migrate the desktop keyring"));
            });
            child.send(data);
        });
    } finally {
        await rm(profile, { recursive: true, force: true });
    }
}

export function runKeyringWorker() {
    const previous = previousProducts.find(name => name === process.env.TERMOVE_KEYRING_OPERATION);
    const name = previous ?? "Termove";
    app.setName(app.isPackaged ? name : name + " (Dev)");
    process.once("message", async (data) => {
        try {
            await app.whenReady();
            if (typeof data !== "string" || !safeStorage.isEncryptionAvailable()) throw new Error();
            const result = previous
                ? await runWorker("encrypt", decodeStore(data))
                : safeStorage.encryptString(data).toString("base64");
            process.send(result, (err) => app.exit(err ? 1 : 0));
        } catch {
            app.exit(1);
        }
    });
    process.once("disconnect", () => app.exit());
}

export async function migrateEncryptedSettings(config: string) {
    if (process.platform === "win32") return; // DPAPI uses the moved Chromium profile and the Windows account.
    const file = path.join(config, "secrets.enc");
    let original: string;
    try {
        original = await readFile(file, "utf8");
    } catch (error) {
        if (error.code === "ENOENT") return;
        throw error;
    }
    await app.whenReady();
    try {
        decodeStore(original);
        return;
    } catch {
        // A renamed installation can still have settings sealed to its previous OS keyring.
    }
    let updated: string;
    for (const name of previousProducts) {
        try {
            updated = await runWorker(name, original);
            break;
        } catch {
            // Each predecessor has a separate OS keyring identity.
        }
    }
    if (!updated) throw new Error("Unlock the previous desktop keyring and allow access, then restart Termove to retry.");
    decodeStore(updated);
    const stage = await mkdtemp(path.join(config, ".keyring-"));
    try {
        const next = path.join(stage, "secrets.enc");
        await writeFile(next, updated, { mode: 0o600 });
        if (await readFile(file, "utf8") !== original) throw new Error("Encrypted settings changed during migration");
        await rename(next, file);
    } finally {
        await rm(stage, { recursive: true, force: true });
    }
}
