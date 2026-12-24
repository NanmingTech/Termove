// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import type { TermoveEnv } from "@/app/waveenv/waveenv";
import { atom } from "jotai";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/store/ui-language", () => ({
    useUiText: () => (en: string) => en,
    uiText: (en: string) => en,
}));

import { readFileSync } from "node:fs";
import path from "node:path";
import { CommandTool } from "./command-tool";
import { ConnectTool } from "./connect-tool";
import { RemoteToolsModel } from "./remotetools";
import { TunnelTool } from "./tunnel-tool";
import { savedSessionConnections } from "@/app/view/sessions/sessionconfig";

function makeMockEnv(): TermoveEnv {
    return {
        isWindows: () => false,
        atoms: {
            fullConfigAtom: atom({ connections: {} }),
        },
        rpc: {
            ConnListCommand: vi.fn(async () => ["local", "prod-1", "staging-2"]),
        },
        electron: {
            remoteTools: vi.fn(async () => ({})),
            getDataDir: () => "/tmp",
        },
        createBlock: vi.fn(async () => ""),
    } as unknown as TermoveEnv;
}

describe("Remote Operations UI", () => {
    it("opens on File Transfer by default with clear tabs, SSH config control, and Cross-device sessions shortcut", () => {
        const env = makeMockEnv();
        const model = new RemoteToolsModel({ waveEnv: env } as unknown as ViewModelInitType);
        const Comp = model.viewComponent;
        const html = renderToStaticMarkup(createElement(Comp, { model } as any));

        expect(html).toContain("Remote Operations");
        expect(html).toContain("SSH Config: Default");
        expect(html).toContain("Cross-device sessions");
        expect(html).toContain("File Transfer");
        expect(html).toContain("SSH Tunnels");
        expect(html).toContain("Batch Command");
        expect(html).toContain("Desktop &amp; Serial");
        expect(html).toMatch(/aria-pressed="true"[^>]*>[\s\S]*?File Transfer/);
    });

    it("shows known SSH hosts as quick-pick buttons in Batch Command", () => {
        const env = makeMockEnv();
        const html = renderToStaticMarkup(
            createElement(CommandTool, { env, hosts: ["prod-1", "staging-2", "*"] })
        );

        expect(html).toContain("Quick pick:");
        expect(html).toContain("prod-1");
        expect(html).toContain("staging-2");
        expect(html).not.toContain(">*<");
    });

    it("renders clear visual protocol choices in Desktop & Serial", () => {
        const env = makeMockEnv();
        const html = renderToStaticMarkup(createElement(ConnectTool, { env, hosts: ["prod-1"] }));

        expect(html).toContain('role="radiogroup"');
        expect(html).toContain("RDP");
        expect(html).toContain("VNC");
        expect(html).toContain("Web gateway");
        expect(html).toContain("X11");
        expect(html).toContain("Serial");
    });

    it("protects unsaved or currently-saving SFTP edits when closing the Remote Operations block", () => {
        const env = makeMockEnv();
        const model = new RemoteToolsModel({ waveEnv: env } as unknown as ViewModelInitType);
        const originalWindow = (globalThis as any).window;
        const confirmSpy = vi.fn(() => false);
        (globalThis as any).window = { confirm: confirmSpy };

        try {
            expect(model.hasUnsavedEdits()).toBe(false);
            expect(model.confirmDiscardChanges()).toBe(true);
            expect(confirmSpy).not.toHaveBeenCalled();

            model.setEditorState("editor-1", { dirty: true, saving: true });
            expect(model.hasUnsavedEdits()).toBe(true);
            expect(model.confirmDiscardChanges()).toBe(false);
            expect(confirmSpy).not.toHaveBeenCalled();

            model.setEditorState("editor-1", { dirty: true, saving: false });
            expect(model.hasUnsavedEdits()).toBe(true);
            expect(model.confirmDiscardChanges()).toBe(false);
            expect(confirmSpy).toHaveBeenCalledOnce();

            confirmSpy.mockReturnValueOnce(true);
            expect(model.confirmDiscardChanges()).toBe(true);

            model.setEditorState("editor-1", null);
            expect(model.hasUnsavedEdits()).toBe(false);
            expect(model.confirmDiscardChanges()).toBe(true);

            model.setTransferBusy(true);
            expect(model.hasUnsavedEdits()).toBe(true);
            expect(model.confirmDiscardChanges()).toBe(false);
            expect(confirmSpy).toHaveBeenCalledTimes(3);

            confirmSpy.mockReturnValueOnce(true);
            expect(model.confirmDiscardChanges()).toBe(true);

            model.setTransferBusy(false);
            expect(model.hasUnsavedEdits()).toBe(false);
            expect(model.confirmDiscardChanges()).toBe(true);
        } finally {
            (globalThis as any).window = originalWindow;
        }
    });

    it("renders readable display names for saved Termove hosts instead of raw internal IDs", () => {
        const env = makeMockEnv();
        const html = renderToStaticMarkup(
            createElement(CommandTool, {
                env,
                hosts: ["termove-session-12345678"],
                hostChoices: [{ value: "termove-session-12345678", label: "Lab Mac — alice@mac.example:22" }],
            })
        );
        expect(html).toContain("Lab Mac — alice@mac.example:22");
        expect(html).not.toContain(">termove-session-12345678<");
    });

    it("keeps outer Remote Operations flex container full-width inside .block-content and avoids root size-containment collapse", () => {
        const env = makeMockEnv();
        const model = new RemoteToolsModel({ waveEnv: env } as unknown as ViewModelInitType);
        const Comp = model.viewComponent;
        const html = renderToStaticMarkup(createElement(Comp, { model } as any));
        expect(html).toMatch(/class="remote-tools\s[^"]*\bw-full\b[^"]*\bflex-1\b/);
        expect(html).not.toMatch(/class="remote-tools\s[^"]*@container/);
        expect(html).toMatch(/class="remote-tools-body\s[^"]*@container/);

        const scss = readFileSync(path.join(import.meta.dirname, "remotetools.scss"), "utf8");
        expect(scss).toMatch(/\.remote-tools\s*\{[\s\S]*?flex:\s*1\s+1\s+0%/);
        expect(scss).toMatch(/\.remote-tools\s*\{[\s\S]*?width:\s*100%/);
    });

    it("surfaces app-saved hosts first in SSH Tunnels quick-pick even with more than 8 SSH config hosts, with an expand toggle", () => {
        const env = makeMockEnv();
        const sshConfigHosts = [
            "aliyun-01",
            "aws-02",
            "bastion-03",
            "build-04",
            "cache-05",
            "db-06",
            "edge-07",
            "gateway-08",
            "infra-09",
            "staging-10",
            "zhonghua@macmini",
        ];
        const hostChoices = savedSessionConnections(sshConfigHosts, {
            "zhonghua@macmini": { "conn:wshenabled": true },
        });
        expect(hostChoices[0].value).toBe("zhonghua@macmini");

        const html = renderToStaticMarkup(
            createElement(TunnelTool, {
                env,
                hosts: sshConfigHosts,
                hostChoices,
                visible: false,
            })
        );
        expect(html).toContain(">zhonghua@macmini<");
        expect(html).toContain("+3 more");
    });
});
