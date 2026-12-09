// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const ConfigPath = "./electron-builder.config.cjs";

function setOptionalEnv(key: string, value: string | undefined) {
    if (value == null) {
        delete process.env[key];
    } else {
        process.env[key] = value;
    }
}

function loadConfig(env: NodeJS.ProcessEnv = {}) {
    const oldGithubRepository = process.env.GITHUB_REPOSITORY;
    const oldTermoveUpdateGithubRepository = process.env.TERMOVE_UPDATE_GITHUB_REPOSITORY;
    const oldTermoveUpdateUrl = process.env.TERMOVE_UPDATE_URL;

    setOptionalEnv("GITHUB_REPOSITORY", env.GITHUB_REPOSITORY);
    setOptionalEnv("TERMOVE_UPDATE_GITHUB_REPOSITORY", env.TERMOVE_UPDATE_GITHUB_REPOSITORY);
    setOptionalEnv("TERMOVE_UPDATE_URL", env.TERMOVE_UPDATE_URL);
    delete require.cache[require.resolve(ConfigPath)];
    const config = require(ConfigPath);

    setOptionalEnv("GITHUB_REPOSITORY", oldGithubRepository);
    setOptionalEnv("TERMOVE_UPDATE_GITHUB_REPOSITORY", oldTermoveUpdateGithubRepository);
    setOptionalEnv("TERMOVE_UPDATE_URL", oldTermoveUpdateUrl);

    return config;
}

describe("electron-builder publish config", () => {
    it("uses the public release feed when built in the source repository", () => {
        const config = loadConfig({ GITHUB_REPOSITORY: "wu-zhonghua/Termove" });

        expect(config.publish).toEqual({
            provider: "generic",
            url: "https://github.com/wu-zhonghua/Termove-Releases/releases/latest/download",
        });
    });

    it("uses the Termove repository outside GitHub Actions", () => {
        const config = loadConfig();

        expect(config.publish).toEqual({
            provider: "generic",
            url: "https://github.com/wu-zhonghua/Termove-Releases/releases/latest/download",
        });
    });
});
