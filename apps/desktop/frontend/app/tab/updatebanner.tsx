// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { useIsUiChinese, useUiText } from "@/app/store/ui-language";
import { Tooltip } from "@/element/tooltip";
import { TermoveEnv, TermoveEnvSubset, useTermoveEnv } from "@/app/waveenv/waveenv";
import { useAtomValue } from "jotai";
import { memo, useCallback } from "react";

type UpdateBannerEnv = TermoveEnvSubset<{
    electron: {
        installAppUpdate: TermoveEnv["electron"]["installAppUpdate"];
    };
    atoms: {
        updaterStatusAtom: TermoveEnv["atoms"]["updaterStatusAtom"];
    };
}>;

export function getUpdateStatusMessage(status: UpdaterStatus, isChinese = false): string {
    switch (status) {
        case "ready":
            return isChinese ? "更新" : "Update";
        case "installing":
            return isChinese ? "正在安装" : "Installing";
        default:
            return null;
    }
}

const UpdateStatusBannerComponent = () => {
    const t = useUiText();
    const isChinese = useIsUiChinese();
    const env = useTermoveEnv<UpdateBannerEnv>();
    const appUpdateStatus = useAtomValue(env.atoms.updaterStatusAtom);
    const updateStatusMessage = getUpdateStatusMessage(appUpdateStatus, isChinese);

    const onClick = useCallback(() => {
        env.electron.installAppUpdate();
    }, [env]);

    if (!updateStatusMessage) {
        return null;
    }

    const isReady = appUpdateStatus === "ready";
    const tooltipContent = isReady ? t("Click to Install Update", "点击安装更新") : updateStatusMessage;

    return (
        <Tooltip
            content={tooltipContent}
            placement="bottom"
            divOnClick={isReady ? onClick : undefined}
            divClassName={`flex items-center gap-1 px-2 mb-1 h-[22px] text-xs font-medium text-black bg-accent rounded-sm transition-all ${isReady ? "cursor-pointer hover:bg-[var(--button-green-border-color)]" : ""}`}
            divStyle={{ WebkitAppRegion: "no-drag" } as any}
        >
            <i className="fa fa-download" />
            {updateStatusMessage}
        </Tooltip>
    );
};
UpdateStatusBannerComponent.displayName = "UpdateStatusBannerComponent";

export const UpdateStatusBanner = memo(UpdateStatusBannerComponent);
