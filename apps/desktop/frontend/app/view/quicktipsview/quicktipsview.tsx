// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { BlockNodeModel } from "@/app/block/blocktypes";
import { QuickTips } from "@/app/element/quicktips";
import { globalStore } from "@/app/store/global";
import type { TabModel } from "@/app/store/tab-model";
import { uiTextForGetter, useUiText } from "@/app/store/ui-language";
import { Atom, atom, PrimitiveAtom } from "jotai";

class QuickTipsViewModel implements ViewModel {
    viewType: string;
    blockId: string;
    nodeModel: BlockNodeModel;
    tabModel: TabModel;
    viewIcon = atom("lightbulb");
    viewName = atom((get) => uiTextForGetter(get, "Tips & Shortcuts", "快捷键与操作提示"));
    showTocAtom: PrimitiveAtom<boolean>;
    endIconButtons: Atom<IconButtonDecl[]>;

    constructor({ blockId, nodeModel, tabModel }: ViewModelInitType) {
        this.blockId = blockId;
        this.nodeModel = nodeModel;
        this.tabModel = tabModel;
        this.viewType = "tips";
        this.showTocAtom = atom(false);
    }

    get viewComponent(): ViewComponent {
        return QuickTipsView;
    }

    showTocToggle() {
        globalStore.set(this.showTocAtom, !globalStore.get(this.showTocAtom));
    }
}

function QuickTipsView({ model }: { model: QuickTipsViewModel }) {
    const t = useUiText();
    return (
        <div className="px-[5px] py-[10px] overflow-auto w-full">
            <button
                className="cursor-pointer rounded border border-border px-2.5 py-1 mb-2 text-xs hover:bg-white/10"
                onClick={() => model.nodeModel.onClose()}
            >
                {t("Close tips", "关闭操作提示")}
            </button>
            <QuickTips />
        </div>
    );
}

export { QuickTipsViewModel };
