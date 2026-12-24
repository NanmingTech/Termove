// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { atom, Provider } from "jotai";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { GeneralSettings } from "./generalsettings";
import type { TermoveConfigViewModel } from "./waveconfig-model";

vi.mock("@/app/store/ui-language", () => ({
    useUiText: () => (en: string) => en,
    useIsUiChinese: () => false,
}));
vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: {} }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));

it.each([true, false])("edits the saved statistics choice (%s) without replacing other preferences", (enabled) => {
    const saved = { "telemetry:enabled": enabled, "app:language": "en" };
    const model = {
        fileContentAtom: atom(JSON.stringify(saved)),
        hasEditedAtom: atom(false),
        env: { atoms: { fullConfigAtom: atom({ settings: {} }) } },
        markAsEdited: vi.fn(),
    };
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
        flushSync(() => root.render(
            <Provider store={globalStore}>
                <GeneralSettings model={model as unknown as TermoveConfigViewModel} />
            </Provider>
        ));
        const label = Array.from(container.querySelectorAll("label")).find((el) =>
            el.textContent.includes("Share usage statistics")
        );
        const checkbox = label.querySelector("input");
        expect(checkbox.checked).toBe(enabled);
        checkbox.click();
        expect(model.markAsEdited).toHaveBeenCalledOnce();
        expect(JSON.parse(globalStore.get(model.fileContentAtom))).toEqual({ ...saved, "telemetry:enabled": !enabled });
    } finally {
        root.unmount();
    }
});
