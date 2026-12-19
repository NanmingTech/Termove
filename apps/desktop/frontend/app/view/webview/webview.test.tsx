// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { globalStore } from "@/app/store/jotaiStore";
import { makeMockTermoveEnv } from "@/preview/mock/mockwaveenv";
import { atom } from "jotai";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StoreHome, StoreStartPage, webHomepage } from "./storehome";
import { getWebPreviewDisplayUrl, WebViewModel, WebViewPreviewFallback } from "./webview";

const TestDir = dirname(fileURLToPath(import.meta.url));

describe("web homepage default", () => {
    it("only replaces the built-in homepage in Store builds", () => {
        const homepage = "https://termove.nanmingtech.com/";
        expect(webHomepage(homepage, "Wanying Zhang")).toBe(StoreHome);
        expect(webHomepage(homepage)).toBe(homepage);
        expect(webHomepage("https://example.org/", "Wanying Zhang")).toBe("https://example.org/");
    });

    it.each([false, true])("distinguishes both publishers on the local Store page (zh=%s)", (chinese) => {
        const markup = renderToStaticMarkup(<StoreStartPage publisher="Wanying Zhang" chinese={chinese} />);
        expect(markup).toContain("Microsoft Store");
        expect(markup).toContain(chinese ? "个人开发者 Wanying Zhang 发布" : "Wanying Zhang publishes this edition");
        expect(markup).toContain(chinese ? "南溟科技发布的官网版" : "Nanming Tech publishes the separate website edition");
        const website = "https://termove.nanmingtech.com/" + (chinese ? "zh" : "");
        expect(markup).toContain(website + "#downloads");
        expect(markup).toContain(website + "#privacy");
    });

    it("defaults to the Termove homepage", () => {
        const settings = JSON.parse(
            readFileSync(join(TestDir, "../../../../pkg/wconfig/defaultconfig/settings.json"), "utf8")
        );

        expect(settings["web:defaulturl"]).toBe("https://termove.nanmingtech.com/");
    });
});

describe("webview preview fallback", () => {
    it("shows the requested URL", () => {
        const markup = renderToStaticMarkup(<WebViewPreviewFallback url="https://github.com/NanmingTech/Termove/blob/main/apps/desktop/docs/docs/index.mdx" />);

        expect(markup).toContain("electron webview unavailable");
        expect(markup).toContain("https://github.com/NanmingTech/Termove/blob/main/apps/desktop/docs/docs/index.mdx");
    });

    it("falls back to about:blank when no URL is available", () => {
        expect(getWebPreviewDisplayUrl("")).toBe("about:blank");
        expect(getWebPreviewDisplayUrl(null)).toBe("about:blank");
    });

    it("uses the supplied env for homepage atoms and config updates", async () => {
        const blockId = "webview-env-block";
        const env = makeMockTermoveEnv({
            settings: {
                "web:defaulturl": "https://default.example",
            },
            mockTermoveObjs: {
                [`block:${blockId}`]: {
                    otype: "block",
                    oid: blockId,
                    version: 1,
                    meta: {
                        pinnedurl: "https://block.example",
                    },
                } as Block,
            },
        });
        const model = new WebViewModel({
            blockId,
            nodeModel: {
                isFocused: atom(true),
                focusNode: () => {},
            } as any,
            tabModel: {} as any,
            waveEnv: env,
        });

        expect(globalStore.get(model.homepageUrl)).toBe("https://block.example");

        await model.setHomepageUrl("https://global.example", "global");

        expect(globalStore.get(model.homepageUrl)).toBe("https://global.example");
        expect(globalStore.get(env.getSettingsKeyAtom("web:defaulturl"))).toBe("https://global.example");
        expect(globalStore.get(env.wos.getTermoveObjectAtom<Block>(`block:${blockId}`))?.meta?.pinnedurl).toBeUndefined();
    });
});
