const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const skip =
    process.env.TERMOVE_SKIP_APP_DEPS === "1" || process.env.CF_PAGES === "1" || process.env.CF_PAGES === "true";

if (skip) {
    console.log("postinstall: skipping electron-builder install-app-deps");
    process.exit(0);
}

// Electron 45+ installs its runtime binary lazily on first require; download it once
// upfront here so parallel test runners do not race over the archive.
const electronDir = path.join(__dirname, "node_modules", "electron");
const electronPathFile = path.join(electronDir, "path.txt");
const electronInstallScript = path.join(electronDir, "install.js");
if (!fs.existsSync(electronPathFile) && fs.existsSync(electronInstallScript)) {
    execSync(`"${process.execPath}" "${electronInstallScript}"`, { stdio: "inherit" });
}

execSync("electron-builder install-app-deps", { stdio: "inherit" });
