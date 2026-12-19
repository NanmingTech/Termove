// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { Publisher, StorePublisher } from "@/app/publisher";
import { useUiText } from "@/app/store/ui-language";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { CurrentOnboardingVersion } from "./onboarding-common";
import { makeORef } from "@/app/store/wos";
import Logo from "@/app/asset/logo.svg";
import { Button } from "@/app/element/button";
import { FlexiModal } from "@/app/modals/modal";
import { OnboardingGradientBg } from "@/app/onboarding/onboarding-common";
import { ClientModel } from "@/app/store/client-model";
import { useSettingsKeyAtom } from "@/app/store/global";
import { disableGlobalKeybindings, enableGlobalKeybindings, globalRefocus } from "@/app/store/keymodel";
import { modalsModel } from "@/app/store/modalmodel";
import * as services from "@/store/services";
import { fireAndForget } from "@/util/util";
import { atom, PrimitiveAtom, useAtom, useAtomValue, useSetAtom } from "jotai";
import { OverlayScrollbarsComponent } from "overlayscrollbars-react";
import { useEffect, useRef, useState } from "react";
import { debounce } from "throttle-debounce";

type PageName = "init" | "features";

const pageNameAtom: PrimitiveAtom<PageName> = atom<PageName>("init");

const InitPage = ({
    isCompact,
    telemetryUpdateFn,
}: {
    isCompact: boolean;
    telemetryUpdateFn: (value: boolean) => Promise<void>;
}) => {
    const t = useUiText();
    const telemetrySetting = useSettingsKeyAtom("telemetry:enabled");
    const clientData = useAtomValue(ClientModel.getInstance().clientAtom);
    const [telemetryEnabled, setTelemetryEnabled] = useState<boolean>(!!telemetrySetting);
    const [savingPreference, setSavingPreference] = useState(false);
    const setPageName = useSetAtom(pageNameAtom);

    const close = useSetAtom(modalsModel.newInstallOnboardingOpen);
    const [simple, setSimple] = useState(false);
    const [error, setError] = useState("");
    async function acceptTos(tour: boolean) {
        setSavingPreference(true);
        try {

            await RpcApi.SetMetaCommand(TabRpcClient, { oref: makeORef("client", clientData.oid), meta: { "onboarding:lastversion": CurrentOnboardingVersion, "onboarding:simplestarter": simple } });
            if (!clientData?.tosagreed) await services.ClientService.AgreeTos();
            if (tour) setPageName("features");
            else { close(false); globalRefocus(); }
        } catch (e) { setError(String(e)); }
        finally { setSavingPreference(false); }
    }

    const setTelemetry = (value: boolean) => {
        setSavingPreference(true);
        fireAndForget(() =>
            telemetryUpdateFn(value).then(() => {
                setTelemetryEnabled(value);
            }).catch((e) => setError(String(e))).finally(() => setSavingPreference(false))
        );
    };

    const label = telemetryEnabled ? t("Enabled", "已开启") : t("Disabled", "已关闭");

    return (
        <div className="flex flex-col h-full">
            <header
                className={`flex flex-col gap-2 border-b-0 p-0 ${isCompact ? "mt-1 mb-4" : "mb-9"} w-full unselectable flex-shrink-0`}
            >
                <div className={`${isCompact ? "" : "mb-2.5"} flex justify-center`}>
                    <Logo />
                </div>
                <div className="text-center text-[25px] font-normal text-foreground">{t("Welcome to Termove", "欢迎使用 Termove")} </div>
                {StorePublisher && (
                    <p className="text-center text-sm text-secondary">
                        {t(`Microsoft Store edition published by ${StorePublisher}`, `Microsoft Store 版由 ${StorePublisher} 发布`)}
                    </p>
                )}
            </header>
            <OverlayScrollbarsComponent
                className="flex-1 overflow-y-auto min-h-0"
                options={{ scrollbars: { autoHide: "never" } }}
            >
                <div className="flex flex-col items-start gap-8 w-full mb-5 unselectable">
                    <p>{t("Open a local terminal immediately, or take a short tour of files, personal AI and persistent sessions.", "可以直接打开本机终端，也可以先了解文件、个人 AI 和持久会话。")} </p>
                    <label><input type="checkbox" checked={simple} onChange={e => setSimple(e.target.checked)} /> {t("Start with just Files and Terminal", "仅使用文件和终端作为起始布局")} </label>
                    <p>{t("Termove is distributed under the", "Termove 使用下列")}  <a className="text-accent underline" target="_blank" rel="noopener" href="https://github.com/NanmingTech/Termove/blob/main/LICENSE">{t("software license", "软件许可证")} </a>.</p>
                    <div className="flex w-full items-center gap-[18px]">
                        <div>
                            <i className="text-[32px] text-white/50 fa-solid fa-chart-line"></i>
                        </div>
                        <div className="flex flex-col items-start gap-1 flex-1">
                            <div className="text-secondary leading-5">
                                {t(`Share a first-open count, usage time and feature counts with ${Publisher}. Usage totals include a random installation ID.`,
                                    `向 ${Publisher} 分享首次打开次数、使用时长和功能计数。使用汇总包含随机安装标识。`)}
                                <br />
                                <a
                                    className="text-secondary! hover:underline!"
                                    target="_blank"
                                    href={t("https://termove.nanmingtech.com/#privacy", "https://termove.nanmingtech.com/zh#privacy")}
                                    rel="noopener"
                                >
                                    {t("Termove privacy policy", "Termove 隐私政策")}
                                </a>
                            </div>
                            <label className="flex items-center gap-2 cursor-pointer text-secondary">
                                <input
                                    aria-label={t("Share optional usage statistics", "分享可选使用统计")}
                                    type="checkbox"
                                    checked={telemetryEnabled}
                                    disabled={savingPreference}
                                    onChange={(e) => setTelemetry(e.target.checked)}
                                    className="cursor-pointer accent-gray-500"
                                />
                                <span>{label}</span>
                            </label>
                        </div>
                    </div>
                </div>
            </OverlayScrollbarsComponent>
            <footer className={`unselectable flex-shrink-0 ${isCompact ? "mt-2" : "mt-5"}`}>
                <div className="flex flex-row items-center justify-center [&>button]:!px-5 [&>button]:!py-2 [&>button]:text-sm [&>button:not(:first-child)]:ml-2.5">
                    <Button className="outlined" disabled={savingPreference} onClick={() => void acceptTos(true)}>{t("Quick tour", "快速导览")} </Button>
                    <Button className="font-[600]" disabled={savingPreference} onClick={() => void acceptTos(false)}>{t("Open terminal", "打开终端")} </Button>
                    {error && <span role="alert">{error}</span>}
                </div>
            </footer>
        </div>
    );
};

const FeaturesPage = () => {
    const t = useUiText();
    const [newInstallOnboardingOpen, setNewInstallOnboardingOpen] = useAtom(modalsModel.newInstallOnboardingOpen);

    const handleComplete = () => {
        setNewInstallOnboardingOpen(false);
        setTimeout(() => {
            globalRefocus();
        }, 10);
    };

    return (
        <section className="flex flex-col gap-4">
            <h2 className="text-xl">{t("Getting started", "入门")}</h2>
            <p>
                <strong>{t("Files", "文件")}</strong>
                {t(
                    " is on the left. Choose a folder or connect to a saved host.",
                    " 在左侧，可选择目录或连接已保存的主机。"
                )}
            </p>
            <p>
                {t("Open ", "打开")}
                <strong>Termove AI</strong>
                {t(
                    " on the right to sign in to your own Codex, add a personal API key or choose a local model.",
                    " 在右侧，可登录个人 Codex、添加个人 API Key 或选择本地模型。"
                )}
            </p>
            <p>
                {t("Open ", "打开")}
                <strong>{t("Sessions", "会话")}</strong>
                {t(
                    " to preview a persistent session and pair a phone. Taking control requires confirmation.",
                    " 可预览持久会话并配对手机，接管前会询问。"
                )}
            </p>
            <Button onClick={handleComplete}>{t("Open terminal", "打开终端")}</Button>
        </section>
    );
};

const NewInstallOnboardingModal = () => {
    const modalRef = useRef<HTMLDivElement | null>(null);
    const [pageName, setPageName] = useAtom(pageNameAtom);
    const clientData = useAtomValue(ClientModel.getInstance().clientAtom);
    const [isCompact, setIsCompact] = useState<boolean>(window.innerHeight < 800);

    const updateModalHeight = () => {
        const windowHeight = window.innerHeight;
        setIsCompact(windowHeight < 800);
        if (modalRef.current) {
            const modalHeight = modalRef.current.offsetHeight;
            const maxHeight = windowHeight * 0.9;
            if (maxHeight < modalHeight) {
                modalRef.current.style.height = `${maxHeight}px`;
            } else {
                modalRef.current.style.height = "auto";
            }
        }
    };

    useEffect(() => {
        if (clientData.tosagreed) {
            setPageName("features");
        }
        return () => {
            setPageName("init");
        };
    }, []);

    useEffect(() => {
        updateModalHeight();
        const debouncedUpdateModalHeight = debounce(150, updateModalHeight);
        window.addEventListener("resize", debouncedUpdateModalHeight);
        return () => {
            window.removeEventListener("resize", debouncedUpdateModalHeight);
        };
    }, []);

    useEffect(() => {
        disableGlobalKeybindings();
        return () => {
            enableGlobalKeybindings();
        };
    }, []);

    let pageComp: React.JSX.Element = null;
    switch (pageName) {
        case "init":
            pageComp = <InitPage isCompact={isCompact} telemetryUpdateFn={(value) => services.ClientService.TelemetryUpdate(value)} />;
            break;
        case "features":
            pageComp = <FeaturesPage />;
            break;
    }
    if (pageComp == null) {
        return null;
    }

    const paddingClass = isCompact ? "!py-3 !px-[30px]" : "!p-[30px]";
    const widthClass = pageName === "features" ? "w-[800px]" : "w-[560px]";

    return (
        <FlexiModal className={`${widthClass} rounded-[10px] ${paddingClass} relative overflow-hidden`} ref={modalRef}>
            <OnboardingGradientBg />
            <div className="flex flex-col w-full h-full relative z-10">{pageComp}</div>
        </FlexiModal>
    );
};

NewInstallOnboardingModal.displayName = "NewInstallOnboardingModal";

export { InitPage, NewInstallOnboardingModal };
