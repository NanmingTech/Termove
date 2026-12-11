// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { BlockNodeModel } from "@/app/block/blocktypes";
import { QuickTips } from "@/app/element/quicktips";
import { globalStore } from "@/app/store/global";
import type { TabModel } from "@/app/store/tab-model";
import { Atom, atom, PrimitiveAtom } from "jotai";

class QuickTipsViewModel implements ViewModel {
    viewType: string;
    blockId: string;
    nodeModel: BlockNodeModel;
    tabModel: TabModel;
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
    return (
        <div className="px-[5px] py-[10px] overflow-auto w-full">
            <button className="rounded border border-border px-2 py-1 mb-2" onClick={() => model.nodeModel.onClose()}>Close tips</button>
            <QuickTips />
        </div>
    );
}

export { QuickTipsViewModel };
