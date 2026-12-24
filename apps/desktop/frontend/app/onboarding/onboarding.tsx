// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import Logo from "@/app/asset/logo.svg";
import { Button } from "@/app/element/button";
import { FlexiModal } from "@/app/modals/modal";
import { CurrentOnboardingVersion, OnboardingGradientBg } from "@/app/onboarding/onboarding-common";
import { StorePublisher } from "@/app/publisher";
import { getPlacementForBlockDef } from "@/app/store/block-placement";
import { ClientModel } from "@/app/store/client-model";
import { createBlock } from "@/app/store/global";
import { disableGlobalKeybindings, enableGlobalKeybindings, globalRefocus } from "@/app/store/keymodel";
import { modalsModel } from "@/app/store/modalmodel";
import { useUiText } from "@/app/store/ui-language";
import { makeORef } from "@/app/store/wos";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import * as services from "@/store/services";
import { fireAndForget } from "@/util/util";
import { atom, PrimitiveAtom, useAtom, useAtomValue, useSetAtom } from "jotai";
import { OverlayScrollbarsComponent } from "overlayscrollbars-react";
import { useEffect, useRef, useState } from "react";
import { debounce } from "throttle-debounce";

type PageName = "init" | "features";

const pageNameAtom: PrimitiveAtom<PageName> = atom<PageName>("init");

const InitPage = ({ isCompact }: { isCompact: boolean }) => {
    const t = useUiText();
    const clientData = useAtomValue(ClientModel.getInstance().clientAtom);
    const [savingPreference, setSavingPreference] = useState(false);
    const setPageName = useSetAtom(pageNameAtom);

    const close = useSetAtom(modalsModel.newInstallOnboardingOpen);
    const [error, setError] = useState("");
    async function acceptTos(tour: boolean) {
        setSavingPreference(true);
        try {
            await RpcApi.SetMetaCommand(TabRpcClient, {
                oref: makeORef("client", clientData.oid),
                meta: { "onboarding:lastversion": CurrentOnboardingVersion, "onboarding:simplestarter": true },
            });
            if (!clientData?.tosagreed) await services.ClientService.AgreeTos();
            if (tour) setPageName("features");
            else {
                close(false);
                globalRefocus();
            }
        } catch (e) {
            setError(String(e));
        } finally {
            setSavingPreference(false);
        }
    }

    return (
        <div className="flex flex-col h-full">
            <header
                className={`flex flex-col gap-2 border-b-0 p-0 ${isCompact ? "mt-1 mb-4" : "mb-7"} w-full unselectable flex-shrink-0`}
            >
                <div className={`${isCompact ? "" : "mb-2"} flex justify-center`}>
                    <Logo />
                </div>
                <div className="text-center text-[25px] font-normal text-foreground">
                    {t("Welcome to Termove", "欢迎使用 Termove")}
                </div>
                {StorePublisher && (
                    <p className="text-center text-sm text-secondary">
                        {t(
                            `Microsoft Store edition published by ${StorePublisher}`,
                            `Microsoft Store 版由 ${StorePublisher} 发布`
                        )}
                    </p>
                )}
            </header>
            <OverlayScrollbarsComponent
                className="flex-1 overflow-y-auto min-h-0"
                options={{ scrollbars: { autoHide: "never" } }}
            >
                <div className="flex flex-col items-start gap-5 w-full mb-5 unselectable text-sm">
                    <p>
                        {t(
                            "Termove opens directly with Files and a local Terminal. Open Cross-device sessions, Git, Remote Operations, or Web panels on demand from the sidebar.",
                            "Termove 默认以简洁的「文件 + 终端」布局启动。需要时可从侧边栏按需打开跨设备会话、Git、远程运维或网页面板。"
                        )}
                    </p>
                    <div className="w-full rounded border border-border bg-black/15 px-3 py-2.5 text-xs text-secondary leading-5">
                        <strong className="text-primary">
                            {t("Local terminal history & privacy: ", "本地终端输出记录与隐私提示：")}
                        </strong>
                        {t(
                            "By default, terminal output is kept in a local 2 MiB history buffer on disk so tabs restore cleanly. For secrets or sensitive commands, open a No-History Terminal from the '+' menu, or disable persistence / clear saved history in Settings.",
                            "默认情况下，终端输出会以最多 2 MiB 环形缓冲保存在本机数据库以便恢复画面。处理敏感密钥时，可从「+」下拉菜单打开「无历史敏感终端」，或在设置中关闭输出落盘并随时清除历史。"
                        )}
                    </div>
                    <p className="text-secondary">
                        {t("Termove is distributed under the ", "Termove 基于以下许可发布：")}
                        <a
                            className="text-accent underline"
                            target="_blank"
                            rel="noopener"
                            href="https://github.com/NanmingTech/Termove/blob/main/LICENSE"
                        >
                            {t("software license", "软件许可证")}
                        </a>
                        {t(".", "。")}
                    </p>
                </div>
            </OverlayScrollbarsComponent>
            <footer className={`unselectable flex-shrink-0 ${isCompact ? "mt-2" : "mt-4"}`}>
                <div className="flex flex-row items-center justify-center [&>button]:!px-5 [&>button]:!py-2 [&>button]:text-sm [&>button:not(:first-child)]:ml-2.5">
                    <Button className="outlined" disabled={savingPreference} onClick={() => void acceptTos(true)}>
                        {t("Quick tour", "快速导览")}
                    </Button>
                    <Button className="font-[600]" disabled={savingPreference} onClick={() => void acceptTos(false)}>
                        {t("Open terminal", "打开终端")}
                    </Button>
                    {error && <span role="alert">{error}</span>}
                </div>
            </footer>
        </div>
    );
};

const FeaturesPage = () => {
    const t = useUiText();
    const [, setNewInstallOnboardingOpen] = useAtom(modalsModel.newInstallOnboardingOpen);

    const handleComplete = () => {
        setNewInstallOnboardingOpen(false);
        setTimeout(() => {
            globalRefocus();
        }, 10);
    };

    const openPanelAndClose = (blockDef: BlockDef) => {
        setNewInstallOnboardingOpen(false);
        fireAndForget(() => createBlock(blockDef, false, false, getPlacementForBlockDef(blockDef)));
    };

    return (
        <section className="flex flex-col gap-4">
            <div>
                <h2 className="text-xl font-semibold">{t("Quick Tour", "快速导览")}</h2>
                <p className="mt-1 text-sm text-secondary">
                    {t(
                        "Explore key workflows directly or jump straight into your terminal.",
                        "了解核心工作流，或直接点击下方入口体验对应功能。"
                    )}
                </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-black/15 p-3.5 text-sm">
                    <div>
                        <div className="font-semibold text-primary">
                            {t("1. Cross-device sessions", "1. 跨设备会话")}
                        </div>
                        <p className="mt-1.5 text-xs text-secondary leading-5">
                            {t(
                                "Start a Persistent Session from the sidebar or the '+' menu so long jobs survive disconnects and can be continued on another computer or phone.",
                                "在右侧边栏打开「跨设备会话」或点击标签栏「+」下拉菜单新建持久会话，让长任务在断开或退出后继续运行，并可在手机接续。"
                            )}
                        </p>
                    </div>
                    <Button
                        className="outlined text-xs"
                        onClick={() => openPanelAndClose({ meta: { view: "sessions" } })}
                    >
                        {t("Open Cross-device sessions", "打开跨设备会话")}
                    </Button>
                </div>

                <div className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-black/15 p-3.5 text-sm">
                    <div>
                        <div className="font-semibold text-primary">
                            {t("2. Task protection & shortcuts", "2. 任务防误关与快捷键")}
                        </div>
                        <p className="mt-1.5 text-xs text-secondary leading-5">
                            {t(
                                "Closing a tab, panel, or window warns when commands are running. On Windows/Linux, terminal-first shortcuts use Ctrl+Shift so Alt stays free for your shell.",
                                "关闭标签、面板或窗口前会检测并提醒运行中的任务；Windows/Linux 默认使用 Ctrl+Shift 快捷键方案，把 Alt 组合键留给 Shell。"
                            )}
                        </p>
                    </div>
                    <Button
                        className="outlined text-xs"
                        onClick={() => openPanelAndClose({ meta: { view: "waveconfig" } })}
                    >
                        {t("Open Settings", "打开设置")}
                    </Button>
                </div>

                <div className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-black/15 p-3.5 text-sm">
                    <div>
                        <div className="font-semibold text-primary">
                            {t("3. Files, Git & Personal AI", "3. 文件、Git 与个人 AI")}
                        </div>
                        <p className="mt-1.5 text-xs text-secondary leading-5">
                            {t(
                                "Files can optionally follow your active terminal directory. Connect remote hosts via SSH/SFTP, or open Termove AI to use your own Codex, API key, or local model.",
                                "左侧「文件」支持按需跟随终端当前目录，也可连接远程 SSH/SFTP；右侧 Termove AI 支持使用本机 Codex、个人 API Key 或本地模型。"
                            )}
                        </p>
                    </div>
                    <Button
                        className="outlined text-xs"
                        onClick={() => openPanelAndClose({ meta: { view: "help" } })}
                    >
                        {t("Open Help & Release Notes", "查看帮助与发布说明")}
                    </Button>
                </div>
            </div>

            <div className="flex justify-end pt-1">
                <Button className="font-[600]" onClick={handleComplete}>
                    {t("Start in Terminal", "进入终端")}
                </Button>
            </div>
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
            pageComp = <InitPage isCompact={isCompact} />;
            break;
        case "features":
            pageComp = <FeaturesPage />;
            break;
    }
    if (pageComp == null) {
        return null;
    }

    const paddingClass = isCompact ? "!py-3 !px-[28px]" : "!p-[28px]";
    const widthClass = pageName === "features" ? "w-[820px]" : "w-[580px]";

    return (
        <FlexiModal className={`${widthClass} rounded-[10px] ${paddingClass} relative overflow-hidden`} ref={modalRef}>
            <OnboardingGradientBg />
            <div className="flex flex-col w-full h-full relative z-10">{pageComp}</div>
        </FlexiModal>
    );
};

NewInstallOnboardingModal.displayName = "NewInstallOnboardingModal";

export { InitPage, NewInstallOnboardingModal };
