// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { Publisher } from "@/app/publisher";
import Logo from "@/app/asset/logo.svg";
import { OnboardingGradientBg } from "@/app/onboarding/onboarding-common";
import { atoms, getApi } from "@/app/store/global";
import { useUiText } from "@/app/store/ui-language";
import { modalsModel } from "@/app/store/modalmodel";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { isDev } from "@/util/isdev";
import { fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import { useEffect } from "react";
import { Modal } from "./modal";

interface AboutModalVProps {
    versionString: string;
    updaterChannel: string;
    onClose: () => void;
}

const AboutModalV = ({ versionString, updaterChannel, onClose }: AboutModalVProps) => {
    const t = useUiText();
    return (
        <Modal className="pt-[34px] pb-[34px] overflow-hidden w-[450px]" onClose={onClose}>
            <OnboardingGradientBg />
            <div className="flex flex-col gap-[26px] w-full relative z-10">
                <div className="flex flex-col items-center justify-center gap-4 self-stretch w-full text-center">
                    <Logo />
                    <div className="text-[25px]">Termove</div>
                    <div className="leading-5">
                        {t("Open-source terminal with personal AI", "集成个人 AI 的开源终端")}
                    </div>
                </div>
                <div className="items-center gap-4 self-stretch w-full text-center">
                    {t("Client version", "客户端版本")} {versionString}
                    <br />
                    {t("Update channel", "更新渠道")} · {updaterChannel}
                    {updaterChannel === "Microsoft Store" && (
                        <p className="mt-2 text-sm">
                            {t(
                                "Your Store workspaces and settings are in %USERPROFILE%\\.termove-store. Open the website edition for your original workspaces, or reconnect to a running session in Cross-device sessions.",
                                "商店版的工作区和设置保存在 %USERPROFILE%\\.termove-store。原工作区请用官网版打开。仍在运行的持久会话可从「跨设备会话」接续。"
                            )}
                        </p>
                    )}
                </div>
                <div className="grid grid-cols-2 gap-[10px] self-stretch w-full">
                    <a
                        href="https://github.com/NanmingTech/Termove?ref=about"
                        target="_blank"
                        rel="noopener"
                        className="inline-flex items-center justify-center px-4 py-2 rounded border border-border hover:bg-hoverbg transition-colors duration-200"
                    >
                        <i className="fa-brands fa-github mr-2"></i>GitHub
                    </a>
                    <a
                        href="https://termove.nanmingtech.com/?ref=about"
                        target="_blank"
                        rel="noopener"
                        className="inline-flex items-center justify-center px-4 py-2 rounded border border-border hover:bg-hoverbg transition-colors duration-200"
                    >
                        <i className="fa-sharp fa-light fa-globe mr-2"></i>{t("Website", "官网")}
                    </a>
                    <a
                        href="https://github.com/NanmingTech/Termove/blob/main/apps/desktop/ACKNOWLEDGEMENTS.md"
                        target="_blank"
                        rel="noopener"
                        className="inline-flex items-center justify-center px-4 py-2 rounded border border-border hover:bg-hoverbg transition-colors duration-200"
                    >
                        <i className="fa-sharp fa-light fa-book mr-2"></i>{t("Open Source", "开源致谢")}
                    </a>
                    <a
                        href="https://github.com/NanmingTech/Termove/issues"
                        target="_blank"
                        rel="noopener"
                        className="inline-flex items-center justify-center px-4 py-2 rounded border border-border hover:bg-hoverbg transition-colors duration-200"
                    >
                        <i className="fa-sharp fa-light fa-comment mr-2"></i>{t("Feedback", "反馈")}
                    </a>
                </div>
                <div className="items-center gap-4 self-stretch w-full text-center">
                    <a className="text-accent" href={t("https://termove.nanmingtech.com/#privacy", "https://termove.nanmingtech.com/zh#privacy")} target="_blank" rel="noopener">{t("Privacy Policy", "隐私政策")}</a>
                    <br />
                    {t(`Published by ${Publisher}.`, `发布者为 ${Publisher}。`)}<br />
                    {t("Built on Wave Terminal, © Command Line Inc.", "基于 Wave Terminal，© Command Line Inc.")}
                </div>
            </div>
        </Modal>
    );
};

AboutModalV.displayName = "AboutModalV";

const AboutModal = () => {
    const fullConfig = useAtomValue(atoms.fullConfigAtom);
    const versionString = `${fullConfig?.version ?? ""} (${isDev() ? "dev-" : ""}${fullConfig?.buildtime ?? ""})`;
    const updaterChannel = getApi().getUpdaterChannel() === "Microsoft Store"
        ? "Microsoft Store"
        : fullConfig?.settings?.["autoupdate:channel"] ?? "latest";

    useEffect(() => {
        fireAndForget(async () => {
            RpcApi.RecordTEventCommand(
                TabRpcClient,
                { event: "action:other", props: { "action:type": "about" } },
                { noresponse: true }
            );
        });
    }, []);

    return (
        <AboutModalV
            versionString={versionString}
            updaterChannel={updaterChannel}
            onClose={() => modalsModel.popModal()}
        />
    );
};

AboutModal.displayName = "AboutModal";

export { AboutModal, AboutModalV };
