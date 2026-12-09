// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("keeps GitHub Actions entry points disabled", () => {
    const dir = new URL("../../.github/workflows/", import.meta.url);
    expect(existsSync(dir) ? readdirSync(dir).filter((name) => /\.ya?ml$/.test(name)) : []).toEqual([]);
});

it("checks updater metadata against both macOS architectures and the packaged bytes", () => {
    const dir = mkdtempSync(join(tmpdir(), "termove-update-"));
    try {
        const script = fileURLToPath(new URL("../../scripts/verify-update.cjs", import.meta.url));
        const manifest = join(dir, "latest-mac.yml");
        const files = ["arm64", "x64"].map((arch) => {
            const url = `Termove-darwin-${arch}-1.0.0.zip`;
            writeFileSync(join(dir, url), arch);
            return { url, sha512: createHash("sha512").update(arch).digest("base64"), size: arch.length };
        });
        const metadata = { version: "1.0.0", files, path: files[0].url, sha512: files[0].sha512 };
        const verify = () => spawnSync(process.execPath, [script, "1.0.0", "mac", manifest]).status;
        writeFileSync(manifest, JSON.stringify(metadata));
        expect(verify()).toBe(0);
        writeFileSync(manifest, JSON.stringify({ ...metadata, files: files.slice(0, 1) }));
        expect(verify()).toBe(1);
        writeFileSync(manifest, JSON.stringify(metadata));
        writeFileSync(join(dir, files[1].url), "bad");
        expect(verify()).toBe(1);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
