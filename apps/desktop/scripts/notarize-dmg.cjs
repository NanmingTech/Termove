// Copyright 2026, Nanming Tech
// SPDX-License-Identifier: Apache-2.0

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { notarize } = require("@electron/notarize");
const { appBuilderPath } = require("app-builder-bin");
const yaml = require("js-yaml");

async function finishImages(version) {
    const output = path.resolve("make");
    const images = new Map();
    for (const arch of ["arm64", "x64"]) {
        const name = `Termove-darwin-${arch}-${version}.dmg`;
        const file = path.join(output, name);
        execFileSync("codesign", ["--verify", "--strict", file]);
        console.log("Notarizing", name);
        await notarize({
            appPath: file,
            keychain: process.env.APPLE_KEYCHAIN,
            keychainProfile: process.env.APPLE_KEYCHAIN_PROFILE,
        });
        execFileSync("xcrun", ["stapler", "validate", file]);
        execFileSync("codesign", ["--verify", "--strict", file]);

        // Stapling changes the bytes after electron-builder writes the update metadata.
        const info = execFileSync(appBuilderPath, ["blockmap", "--input", file, "--output", file + ".blockmap"]);
        const { sha512, size } = JSON.parse(info);
        if (!sha512 || size !== fs.statSync(file).size) throw Error("Invalid blockmap for " + name);
        images.set(name, { sha512, size });
    }
    for (const filename of fs.readdirSync(output).filter((f) => f.endsWith("-mac.yml"))) {
        const file = path.join(output, filename);
        const data = yaml.load(fs.readFileSync(file, "utf8"));
        if (data.version !== version) throw Error("Unexpected version in " + filename);
        for (const entry of data.files) {
            if (images.has(entry.url)) Object.assign(entry, images.get(entry.url));
        }
        if (images.has(data.path)) data.sha512 = images.get(data.path).sha512;
        fs.writeFileSync(file, yaml.dump(data, { lineWidth: -1 }));
    }
}

finishImages(process.argv[2]).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
});
