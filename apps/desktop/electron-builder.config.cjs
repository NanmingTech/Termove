const pkg = require("./package.json");
const fs = require("fs");
const path = require("path");

const storePublisher = process.env.RENDERER_VITE_STORE_PUBLISHER;
const windowsShouldSign = !!process.env.SM_CODE_SIGNING_CERT_SHA1_HASH;
const defaultUpdateUrl = "https://github.com/NanmingTech/Termove-Releases/releases/latest/download";

function getPublishConfig() {
    if (process.env.TERMOVE_UPDATE_URL) {
        return {
            provider: "generic",
            url: process.env.TERMOVE_UPDATE_URL,
        };
    }

    const githubRepository = process.env.TERMOVE_UPDATE_GITHUB_REPOSITORY;
    if (githubRepository && /^[^/\s]+\/[^/\s]+$/.test(githubRepository)) {
        return {
            provider: "generic",
            url: `https://github.com/${githubRepository}/releases/latest/download`,
        };
    }

    return {
        provider: "generic",
        url: defaultUpdateUrl,
    };
}

/**
 * @type {import('electron-builder').Configuration}
 * @see https://www.electron.build/configuration/configuration
 */
const config = {
    appId: pkg.build.appId,
    ...(storePublisher && {
        extraMetadata: {
            author: { name: storePublisher, email: null },
            description: `Cross-device AI terminal by ${storePublisher}`,
        },
    }),
    productName: pkg.productName,
    executableName: pkg.productName,
    artifactName: "${productName}-${platform}-${arch}-${version}.${ext}",
    generateUpdatesFilesForAllChannels: true,
    npmRebuild: false,
    nodeGypRebuild: false,
    electronCompile: false,
    files: [
        {
            from: "./dist",
            to: "./dist",
            filter: ["**/*", "!**/*.map", "!bin/*", "!Termove-desktop-notices.zip", "bin/wavesrv.${arch}*", "bin/wsh*", "!tsunamiscaffold/**/*"],
        },
        {
            from: ".",
            to: ".",
            filter: ["package.json"],
        },
        "!node_modules", // We don't need electron-builder to package in Node modules as Vite has already bundled any code that our program is using.
    ],
    extraResources: [
        { from: "dist/Termove-desktop-notices.zip", to: "Termove-desktop-notices.zip" },
        {
            from: "dist/tsunamiscaffold",
            to: "tsunamiscaffold",
            filter: ["**/*", "!dist/**/*.map", "!dist/tw/*.go", "!dist/tw/*.tsx"],
        },
    ],
    directories: {
        output: "make",
    },
    asarUnpack: [
        "dist/bin/**/*", // wavesrv and wsh binaries
        "dist/schema/**/*", // schema files for Monaco editor
    ],
    mac: {
        // Keep the certificate fingerprint selected by the packager. Its default
        // signer substitutes the full account name in the codesign arguments.
        ...(process.env.CSC_KEYCHAIN && process.env.APPLE_KEYCHAIN_PROFILE
            ? { sign: (options) => require("app-builder-lib/out/codeSign/macCodeSign").sign(options) }
            : {}),
        target: [
            {
                target: "zip",
                arch: ["arm64", "x64"],
            },
            {
                target: "dmg",
                arch: ["arm64", "x64"],
            },
        ],
        category: "public.app-category.developer-tools",
        minimumSystemVersion: "10.15.0",
        mergeASARs: true,
        singleArchFiles: "**/dist/bin/wavesrv.*",
        entitlements: "build/entitlements.mac.plist",
        entitlementsInherit: "build/entitlements.mac.plist",
        extendInfo: {
            NSContactsUsageDescription: "A CLI application running in Termove wants to use your contacts.",
            NSRemindersUsageDescription: "A CLI application running in Termove wants to use your reminders.",
            NSLocationWhenInUseUsageDescription:
                "A CLI application running in Termove wants to use your location information while active.",
            NSLocationAlwaysUsageDescription:
                "A CLI application running in Termove wants to use your location information, even in the background.",
            NSCameraUsageDescription: "A CLI application running in Termove wants to use the camera.",
            NSMicrophoneUsageDescription: "A CLI application running in Termove wants to use your microphone.",
            NSCalendarsUsageDescription: "A CLI application running in Termove wants to use Calendar data.",
            NSLocationUsageDescription: "A CLI application running in Termove wants to use your location information.",
            NSAppleEventsUsageDescription: "A CLI application running in Termove wants to use AppleScript.",
        },
    },
    linux: {
        artifactName: "${name}-${platform}-${arch}-${version}.${ext}",
        category: "TerminalEmulator",
        executableName: pkg.name,
        maintainer: "Nanming Tech <hello@nanmingtech.com>",
        target: ["zip", "deb", "rpm", "snap", "AppImage", "pacman"],
        synopsis: pkg.description,
        description: null,
        desktop: {
            entry: {
                Name: pkg.productName,
                Comment: pkg.description,
                Keywords: "developer;terminal;emulator;",
                Categories: "Development;Utility;",
            },
        },
        executableArgs: ["--enable-features", "UseOzonePlatform", "--ozone-platform-hint", "auto"], // Hint Electron to use Ozone abstraction layer for native Wayland support
    },
    deb: {
        afterInstall: "build/deb-postinstall.tpl",
    },
    win: {
        target: ["nsis", "msi", "zip"],
        signtoolOptions: windowsShouldSign && {
            signingHashAlgorithms: ["sha256"],
            publisherName: process.env.WIN_CERT_SUBJECT_NAME || "Nanming Technology",
            certificateSubjectName: process.env.WIN_CERT_SUBJECT_NAME || "Nanming Technology",
            certificateSha1: process.env.SM_CODE_SIGNING_CERT_SHA1_HASH,
        },
    },
    appImage: {
        license: "LICENSE",
    },
    snap: {
        base: "core22",
        confinement: "classic",
        allowNativeWayland: true,
        artifactName: "${name}_${version}_${arch}.${ext}",
    },
    rpm: {
        // this should remove /usr/lib/.build-id/ links which can conflict with other electron apps like slack
        fpm: ["--rpm-rpmbuild-define", "_build_id_links none"],
    },
    publish: getPublishConfig(),
    beforePack: () => {
        // Tailwind scans these files for class names when a user builds a scaffold.
        const tw = path.join(__dirname, "dist/tsunamiscaffold/dist/tw");
        const inputs = fs.readdirSync(tw).filter((name) => /\.(go|tsx)$/.test(name)).map((name) => ({
            content: fs.readFileSync(path.join(tw, name), "utf8"),
            extension: path.extname(name).slice(1),
        }));
        const { Scanner } = require("@tailwindcss/oxide");
        const candidates = new Scanner({ sources: [] }).scanFiles(inputs);
        fs.writeFileSync(path.join(tw, "classes.txt"), candidates.sort().join("\n"));
    },
    afterPack: (context) => {
        // This is a workaround to restore file permissions to the wavesrv binaries on macOS after packaging the universal binary.
        if (context.electronPlatformName === "darwin" && context.arch === require("electron-builder").Arch.universal) {
            const packageBinDir = path.resolve(
                context.appOutDir,
                `${pkg.productName}.app/Contents/Resources/app.asar.unpacked/dist/bin`
            );

            // Reapply file permissions to the wavesrv binaries in the final app package
            fs.readdirSync(packageBinDir, {
                recursive: true,
                withFileTypes: true,
            })
                .filter((f) => f.isFile() && f.name.startsWith("wavesrv"))
                .forEach((f) => fs.chmodSync(path.resolve(f.parentPath ?? f.path, f.name), 0o755)); // 0o755 corresponds to -rwxr-xr-x
        }
    },
};

module.exports = config;
