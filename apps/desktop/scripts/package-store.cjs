// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

function packageVersion(version) {
    // Store reserves the fourth field and rejects a zero major. Offset every major to preserve ordering.
    if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
        throw new Error("Microsoft Store requires a stable desktop version");
    }
    const fields = version.split(".").map(Number);
    fields[0]++;
    if (fields.some((field) => field > 65535)) throw new Error("MSIX version overflow");
    return fields.join(".") + ".0";
}

async function build() {
    if (process.platform !== "win32" || process.arch !== "x64") throw new Error("Use native Windows x64");
    process.chdir(path.resolve(__dirname, ".."));
    const { version } = require("../package.json");
    const identity = packageVersion(version);
    const makeappx = process.env.MAKEAPPX || "makeappx.exe";
    const template = fs.readFileSync("build/store/AppxManifest.xml", "utf8");
    const publisher = template.match(/<PublisherDisplayName>([^<&]+)<\/PublisherDisplayName>/)?.[1].trim();
    if (!publisher) throw new Error("Missing Store publisher display name");
    const env = { ...process.env, RENDERER_VITE_STORE_PUBLISHER: publisher, CSC_IDENTITY_AUTO_DISCOVERY: "false" };
    for (const key of ["SM_CODE_SIGNING_CERT_SHA1_HASH", "CSC_LINK", "WIN_CSC_LINK"]) delete env[key];
    execFileSync("task", ["package", "--", "--win", "dir", "--x64", "-c.directories.output=make/store"], {
        env,
        stdio: "inherit",
    });

    const sharp = require("sharp");
    const dir = "make/store/win-unpacked";
    for (const file of [
        "Termove.exe",
        "resources/app.asar",
        "resources/Termove-desktop-notices.zip",
        "resources/app.asar.unpacked/dist/bin/wavesrv.x64.exe",
        `resources/app.asar.unpacked/dist/bin/wsh-${version}-windows.x64.exe`,
    ]) {
        if (!fs.statSync(path.join(dir, file)).size) throw new Error("Empty " + file);
    }
    const unpackedBinDir = path.join(dir, "resources/app.asar.unpacked/dist/bin");
    for (const name of fs.readdirSync(unpackedBinDir)) {
        if (/^wsh-.*-windows\..+\.exe$/i.test(name) && !name.toLowerCase().endsWith("-windows.x64.exe")) {
            const rawPath = path.join(unpackedBinDir, name);
            fs.writeFileSync(rawPath + ".gz", zlib.gzipSync(fs.readFileSync(rawPath), { level: 9 }));
            fs.rmSync(rawPath, { force: true });
        }
    }
    fs.rmSync(path.join(dir, "resources/app-update.yml"), { force: true });
    fs.writeFileSync(path.join(dir, "AppxManifest.xml"), template.replace("@VERSION@", identity));
    fs.mkdirSync(path.join(dir, "Assets"), { recursive: true });
    for (const [name, size] of [["StoreLogo", 50], ["Square44x44Logo", 44], ["Square150x150Logo", 150]]) {
        await sharp("build/icons/512x512.png").resize(size).toFile(path.join(dir, "Assets", name + ".png"));
    }
    const output = `make/store/Termove-${version}-x64.msix`;
    execFileSync(makeappx, ["pack", "/d", dir, "/p", output, "/o"], { stdio: "inherit" });
    console.log(`Unsigned Store package ${output} (Identity ${identity})`);
}

module.exports = { packageVersion };
if (require.main === module) {
    build().catch((error) => {
        console.error(error.message);
        process.exitCode = 1;
    });
}
