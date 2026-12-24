// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { Block } from "@/app/block/block";
import { useUiText } from "@/app/store/ui-language";
import { CenteredDiv } from "@/element/quickelems";
import {
    ContentRenderer,
    getLayoutModelForTabById,
    NodeModel,
    PreviewRenderer,
    TileLayout,
} from "@/layout/index";
import { TileLayoutContents } from "@/layout/lib/types";
import { atoms, getApi, getBlockComponentModel } from "@/store/global";
import * as services from "@/store/services";
import * as WOS from "@/store/wos";
import { atom, useAtomValue } from "jotai";
import * as React from "react";
import { useEffect, useMemo } from "react";

const tileGapSizeAtom = atom((get) => {
    const settings = get(atoms.settingsAtom);
    return settings["window:tilegapsize"];
});

const TabContent = React.memo(
    ({ tabId, isActive = true, noTopPadding }: { tabId: string; isActive?: boolean; noTopPadding?: boolean }) => {
        const t = useUiText();
        const oref = useMemo(() => WOS.makeORef("tab", tabId), [tabId]);
        const loadingAtom = useMemo(() => WOS.getTermoveObjectLoadingAtom(oref), [oref]);
        const tabLoading = useAtomValue(loadingAtom);
        const tabAtom = useMemo(() => WOS.getTermoveObjectAtom<Tab>(oref), [oref]);
        const tabData = useAtomValue(tabAtom);
        const tileGapSize = useAtomValue(tileGapSizeAtom);

        useEffect(() => {
            if (!isActive) {
                return;
            }
            getLayoutModelForTabById(tabId)?.onContainerResize();
            const rafId = requestAnimationFrame(() => {
                getLayoutModelForTabById(tabId)?.onContainerResize();
            });
            return () => cancelAnimationFrame(rafId);
        }, [isActive, tabId]);

        const tileLayoutContents = useMemo(() => {
            const renderContent: ContentRenderer = (nodeModel: NodeModel) => {
                return <Block key={nodeModel.blockId} nodeModel={nodeModel} preview={false} />;
            };

            const renderPreview: PreviewRenderer = (nodeModel: NodeModel) => {
                return <Block key={nodeModel.blockId} nodeModel={nodeModel} preview={true} />;
            };

            function onNodeDelete(data: TabLayoutData) {
                return services.ObjectService.DeleteBlock(data.blockId);
            }

            return {
                renderContent,
                renderPreview,
                tabId,
                canCloseNode: (data: TabLayoutData) =>
                    getBlockComponentModel(data.blockId)?.viewModel?.confirmDiscardChanges?.() ?? true,
                onNodeDelete,
                gapSizePx: tileGapSize,
            } as TileLayoutContents;
        }, [tabId, tileGapSize]);

        let innerContent;

        if (tabLoading) {
            innerContent = <CenteredDiv>{t("Loading tab…", "正在加载标签页…")}</CenteredDiv>;
        } else if (!tabData) {
            innerContent = <CenteredDiv>{t("Tab not found", "未找到标签页")}</CenteredDiv>;
        } else {
            innerContent = (
                <div className="relative flex min-h-0 flex-1 w-full">
                    <TileLayout
                        key={tabId}
                        contents={tileLayoutContents}
                        tabAtom={tabAtom}
                        getCursorPoint={getApi().getCursorPoint}
                    />
                </div>
            );
        }

        return (
            <div
                className={`flex flex-col flex-grow min-h-0 w-full items-center justify-center overflow-hidden relative ${noTopPadding ? "" : "pt-[3px]"} pr-[3px]`}
            >
                {innerContent}
            </div>
        );
    }
);

export { TabContent };
