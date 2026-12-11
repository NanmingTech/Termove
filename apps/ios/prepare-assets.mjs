import { copyFileSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const modules = resolve(process.argv[2] || resolve(root, "node_modules"));
const required = JSON.parse(readFileSync(resolve(root, "package.json"))).dependencies;
for (const [name, version] of Object.entries(required)) {
    const manifest = JSON.parse(readFileSync(resolve(modules, name, "package.json")));
    if (manifest.version !== version) throw new Error(`Install ${name}@${version} with npm ci`);
}
for (const [source, target] of [
    ["@xterm/xterm/lib/xterm.js", "xterm.js"],
    ["@xterm/xterm/css/xterm.css", "xterm.css"],
    ["@xterm/xterm/LICENSE", "xterm-LICENSE"],
    ["@xterm/addon-fit/lib/addon-fit.js", "addon-fit.js"],
    ["@xterm/addon-fit/LICENSE", "addon-fit-LICENSE"],
]) copyFileSync(resolve(modules, source), resolve(root, "TerminalResources", target));
