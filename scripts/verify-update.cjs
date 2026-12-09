// Use the same YAML parser as the locked desktop packaging dependencies.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const yaml = require(require.resolve("js-yaml", { paths: [path.join(__dirname, "../apps/desktop")] }));
const [version, platform, ...manifests] = process.argv.slice(2);

async function verify() {
    const digests = new Map();
    for (const filename of manifests) {
        const data = yaml.load(fs.readFileSync(filename, "utf8"));
        const required = {
            mac: ["arm64", "x64"].map(arch => `Termove-darwin-${arch}-${version}.zip`),
            windows: [`Termove-win32-x64-${version}.exe`],
            linux: [`termove-linux-x86_64-${version}.AppImage`],
        }[platform];
        if (data.version !== version || !required.every(name => data.files.some(f => f.url === name))
            || !data.files.some(f => f.url === data.path && f.sha512 === data.sha512)) {
            throw Error(`Incomplete update metadata in ${filename}`);
        }
        for (const {url, sha512, size} of data.files) {
            if (typeof url !== "string" || !/^[\w.+-]+$/.test(url)) throw Error(`Invalid update URL in ${filename}`);
            const file = path.join(path.dirname(filename), url);
            if (!digests.has(file)) {
                const hash = crypto.createHash("sha512");
                for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
                digests.set(file, hash.digest("base64"));
            }
            if (digests.get(file) !== sha512 || fs.statSync(file).size !== size) throw Error(`Invalid update asset ${url}`);
        }
    }
}
verify().catch(e => { console.error(e.message); process.exitCode = 1; });
