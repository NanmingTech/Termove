// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { Modal } from "@/app/modals/modal";
import { useUiText } from "@/app/store/ui-language";
import { ClientModel } from "@/app/store/client-model";
import { globalStore } from "@/app/store/global";
import { modalsModel } from "@/app/store/modalmodel";
import { makeORef } from "@/app/store/wos";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { CurrentOnboardingVersion } from "./onboarding-common";

export function UpgradeOnboardingModal() {
    const t = useUiText();
    async function close() {
        await RpcApi.SetMetaCommand(TabRpcClient, {
            oref: makeORef("client", ClientModel.getInstance().clientId),
            meta: { "onboarding:lastversion": CurrentOnboardingVersion },
        });
        globalStore.set(modalsModel.upgradeOnboardingOpen, false);
    }
    return <Modal onOk={close} okLabel={t("Continue", "继续")} onClose={close}>
        <h2>Termove {CurrentOnboardingVersion}</h2>
        <a target="_blank" rel="noopener" href="https://github.com/NanmingTech/Termove-Releases/releases">{t("Read Termove release notes", "阅读 Termove 发布说明")}</a>
    </Modal>;
}
UpgradeOnboardingModal.displayName = "UpgradeOnboardingModal";
