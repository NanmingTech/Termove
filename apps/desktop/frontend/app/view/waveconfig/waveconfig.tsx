// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { useIsUiChinese, useUiText } from "@/app/store/ui-language";
import { Tooltip } from "@/app/element/tooltip";
import { globalStore } from "@/app/store/jotaiStore";
import { tryReinjectKey } from "@/app/store/keymodel";
import { localizeBackendConfigError, type ConfigFile, type TermoveConfigViewModel } from "@/app/view/waveconfig/waveconfig-model";
import type { TermoveConfigEnv } from "@/app/view/waveconfig/waveconfigenv";
import { useTermoveEnv } from "@/app/waveenv/waveenv";
import { adaptFromReactOrNativeKeyEvent, checkKeyPressed, keydownWrapper } from "@/util/keyutil";
import { cn } from "@/util/util";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import type * as MonacoTypes from "monaco-editor";
import { lazy, memo, Suspense, useCallback, useEffect, useState } from "react";

const CodeEditor = lazy(() =>
    import("@/app/view/codeeditor/codeeditor").then((m) => ({ default: m.CodeEditor }))
);

interface ConfigSidebarProps {
    model: TermoveConfigViewModel;
}

function getConfigFileTitle(file: ConfigFile, t: (en: string, zh: string) => string): string {
    return t(file.name, file.nameZh || file.name);
}

function getConfigFileDescription(file: ConfigFile, t: (en: string, zh: string) => string): string | undefined {
    if (!file.description) {
        return undefined;
    }
    return t(file.description, file.descriptionZh || file.description);
}

const ConfigSidebar = memo(({ model }: ConfigSidebarProps) => {
    const t = useUiText();
    const selectedFile = useAtomValue(model.selectedFileAtom);
    const setIsMenuOpen = useSetAtom(model.isMenuOpenAtom);
    const [query, setQuery] = useState("");
    const title = (file: ConfigFile) => getConfigFileTitle(file, t);
    const normalizedQuery = query.trim().toLowerCase();
    const matchesFile = (file: ConfigFile) => {
        if (!normalizedQuery) return true;
        const haystack = [
            title(file),
            file.name,
            file.nameZh ?? "",
            file.path,
            file.description ?? "",
            file.descriptionZh ?? "",
            ...(file.keywords ?? []),
        ]
            .join(" ")
            .toLowerCase();
        return haystack.includes(normalizedQuery);
    };
    const configFiles = model.getConfigFiles().filter(matchesFile);
    const deprecatedConfigFiles = model.getDeprecatedConfigFiles().filter(matchesFile);
    const configErrorFiles = useAtomValue(model.configErrorFilesAtom);

    const handleFileSelect = (file: ConfigFile) => {
        if (selectedFile?.path === file.path) return;
        if (!model.confirmDiscardChanges()) return;
        model.loadFile(file);
        setIsMenuOpen(false);
    };

    return (
        <div className="flex flex-col w-48 border-r border-border @w600:h-full @max-w600:absolute @max-w600:left-0.5 @max-w600:top-0 @max-w600:bottom-0.5 @max-w600:z-10 @max-w600:bg-background @max-w600:shadow-xl @max-w600:rounded-bl">
            <div className="flex items-center justify-between px-4 py-2 border-b border-border @w600:hidden">
                <span className="font-semibold">{t("Config Files", "配置文件")}</span>
                <button
                    onClick={() => setIsMenuOpen(false)}
                    className="hover:bg-secondary/50 rounded p-1 cursor-pointer transition-colors"
                >
                    ✕
                </button>
            </div>
            <input
                aria-label={t("Search settings (e.g. theme, font, shortcut)", "搜索设置（如 theme、字体、快捷键）")}
                placeholder={t("Search settings…", "搜索设置（如 theme、字体）…")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full border-b border-border bg-transparent px-3 py-2 text-sm text-primary focus:outline-none focus:border-accent"
            />
            {!configFiles.length && !deprecatedConfigFiles.length && (
                <p role="status" className="p-3 text-xs text-secondary">
                    {t("No matching settings.", "未找到匹配的设置。")}
                </p>
            )}
            {configFiles.map((file) => (
                <button
                    key={file.path}
                    type="button"
                    onClick={() => handleFileSelect(file)}
                    className={`w-full text-left px-4 py-2 border-b border-border cursor-pointer transition-colors ${
                        selectedFile?.path === file.path ? "bg-accentbg text-primary" : "hover:bg-secondary/50"
                    }`}
                >
                    <div className="flex items-center gap-1">
                        <div className="whitespace-nowrap overflow-hidden text-ellipsis flex-1">{title(file)}</div>
                        {configErrorFiles.has(file.path) && (
                            <i className="fa fa-solid fa-circle-exclamation text-error text-[14px] shrink-0" />
                        )}
                    </div>
                    {file.description && (
                        <div className="text-xs text-muted mt-0.5 whitespace-nowrap overflow-hidden text-ellipsis">
                            {getConfigFileDescription(file, t)}
                        </div>
                    )}
                </button>
            ))}
            {deprecatedConfigFiles.length > 0 && (
                <details
                    className="mt-auto border-t border-border"
                    open={deprecatedConfigFiles.some((f) => f.path === selectedFile?.path) || Boolean(normalizedQuery)}
                >
                    <summary className="cursor-pointer px-4 py-2 text-xs text-muted hover:text-secondary select-none">
                        {t("Legacy / Deprecated", "旧版 / 已弃用配置")} ({deprecatedConfigFiles.length})
                    </summary>
                    {deprecatedConfigFiles.map((file) => (
                        <button
                            key={file.path}
                            type="button"
                            onClick={() => handleFileSelect(file)}
                            className={`w-full text-left px-4 py-2 border-t border-border cursor-pointer transition-colors ${
                                selectedFile?.path === file.path ? "bg-accentbg text-primary" : "hover:bg-secondary/50"
                            }`}
                        >
                            <div className="flex items-center gap-2 overflow-hidden">
                                <span className="text-secondary truncate">{title(file)}</span>
                                <span
                                    className={`text-xs px-1.5 py-0.5 rounded shrink-0 ${
                                        selectedFile?.path === file.path
                                            ? "text-primary/80 bg-secondary/50"
                                            : "text-muted-foreground/70 bg-secondary/30"
                                    }`}
                                >
                                    {t("deprecated", "已弃用")}
                                </span>
                                {configErrorFiles.has(file.path) && (
                                    <i className="fa fa-solid fa-circle-exclamation text-error text-[14px] ml-auto shrink-0" />
                                )}
                            </div>
                        </button>
                    ))}
                </details>
            )}
        </div>
    );
});

ConfigSidebar.displayName = "ConfigSidebar";

const TermoveConfigView = memo(({ blockId, model }: ViewComponentProps<TermoveConfigViewModel>) => {
    const t = useUiText();
    const isChinese = useIsUiChinese();
    const env = useTermoveEnv<TermoveConfigEnv>();
    const selectedFile = useAtomValue(model.selectedFileAtom);
    const [fileContent, setFileContent] = useAtom(model.fileContentAtom);
    const isLoading = useAtomValue(model.isLoadingAtom);
    const isSaving = useAtomValue(model.isSavingAtom);
    const errorMessage = useAtomValue(model.errorMessageAtom);
    const validationError = useAtomValue(model.validationErrorAtom);
    const [isMenuOpen, setIsMenuOpen] = useAtom(model.isMenuOpenAtom);
    const hasChanges = useAtomValue(model.hasEditedAtom);
    const [activeTab, setActiveTab] = useAtom(model.activeTabAtom);
    const fullConfig = useAtomValue(env.atoms.fullConfigAtom);
    const configErrors = fullConfig?.configerrors;

    const handleContentChange = useCallback(
        (newContent: string) => {
            setFileContent(newContent);
            model.markAsEdited();
        },
        [setFileContent, model]
    );

    const handleEditorMount = useCallback(
        (editor: MonacoTypes.editor.IStandaloneCodeEditor) => {
            model.editorRef.current = editor;

            const keyDownDisposer = editor.onKeyDown((e: MonacoTypes.IKeyboardEvent) => {
                const waveEvent = adaptFromReactOrNativeKeyEvent(e.browserEvent);
                const handled = tryReinjectKey(waveEvent);
                if (handled) {
                    e.stopPropagation();
                    e.preventDefault();
                }
            });

            const isFocused = globalStore.get(model.nodeModel.isFocused);
            if (isFocused) {
                editor.focus();
            }
            return () => {
                keyDownDisposer.dispose();
                model.editorRef.current = null;
            };
        },
        [model]
    );

    useEffect(() => {
        const handleKeyDown = keydownWrapper((e: TermoveKeyboardEvent) => {
            if (globalStore.get(model.nodeModel.isFocused) && (checkKeyPressed(e, "Cmd:s") || checkKeyPressed(e, "Ctrl:s"))) {
                if (hasChanges && !isSaving) {
                    model.saveFile();
                }
                return true;
            }
            return false;
        });

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [hasChanges, isSaving, model]);

    const saveTooltip = t(`Save (${model.saveShortcut})`, `保存（${model.saveShortcut}）`);

    return (
        <div className="@container flex flex-col w-full h-full">
            <div className="flex flex-row flex-1 min-h-0">
                {isMenuOpen && (
                    <div
                        className="absolute inset-0 bg-black/50 z-5 @w600:hidden"
                        onClick={() => setIsMenuOpen(false)}
                    />
                )}
                <div className={`h-full ${isMenuOpen ? "" : "@max-w600:hidden"}`}>
                    <ConfigSidebar model={model} />
                </div>
                <div className="flex flex-col flex-1 min-w-0">
                    {selectedFile && (
                        <>
                            <div className="flex flex-row items-center justify-between px-4 py-2 border-b border-border">
                                <div className="flex items-baseline gap-2 min-w-0">
                                    <button
                                        onClick={() => setIsMenuOpen(true)}
                                        className="@w600:hidden hover:bg-secondary/50 rounded p-1 cursor-pointer transition-colors mr-2 shrink-0"
                                    >
                                        <i className="fa fa-bars" />
                                    </button>
                                    <div className="text-lg font-semibold whitespace-nowrap shrink-0">
                                        {getConfigFileTitle(selectedFile, t)}
                                    </div>
                                    {selectedFile.docsUrl && (
                                        <Tooltip content={t("View documentation", "查看文档")}>
                                            <a
                                                href={`${selectedFile.docsUrl}?ref=waveconfig`}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="!text-muted-foreground hover:!text-primary transition-colors ml-1 shrink-0 cursor-pointer"
                                            >
                                                <i className="fa fa-book text-sm" />
                                            </a>
                                        </Tooltip>
                                    )}
                                    <div className="text-xs text-muted-foreground font-mono pb-0.5 ml-1 truncate @max-w450:hidden">
                                        {selectedFile.path}
                                    </div>
                                </div>
                                <div className="flex gap-2 items-baseline shrink-0">
                                    {selectedFile.hasJsonView && (
                                        <>
                                            {hasChanges && (
                                                <span className="text-xs text-warning pb-0.5 @max-w450:hidden">
                                                    {t("Unsaved changes", "未保存的更改")}
                                                </span>
                                            )}
                                            <Tooltip content={saveTooltip} placement="bottom" divClassName="shrink-0">
                                                <button
                                                    onClick={() => model.saveFile()}
                                                    disabled={!hasChanges || isSaving}
                                                    className={`px-3 py-1 rounded transition-colors text-sm ${
                                                        !hasChanges || isSaving
                                                            ? "border border-border text-muted-foreground opacity-50"
                                                            : "bg-accent/80 text-primary hover:bg-accent cursor-pointer"
                                                    }`}
                                                >
                                                    {isSaving ? t("Saving...", "正在保存…") : t("Save", "保存")}
                                                </button>
                                            </Tooltip>
                                        </>
                                    )}
                                </div>
                            </div>
                            {selectedFile.visualComponent && selectedFile.hasJsonView && (
                                <div className="flex gap-0 border-b border-border">
                                    <button
                                        onClick={() => {
                                            if (!model.confirmDiscardChanges()) return;
                                            model.discardChanges();
                                            setActiveTab("visual");
                                        }}
                                        className={cn(
                                            "px-4 pt-1 pb-1.5 cursor-pointer transition-colors text-secondary",
                                            activeTab === "visual"
                                                ? "bg-highlightbg text-primary"
                                                : "bg-transparent hover:bg-hover"
                                        )}
                                    >
                                        {t("Visual", "可视化")}
                                    </button>
                                    {/* No guard needed: visual tab saves changes immediately via RPC */}
                                    <button
                                        onClick={() => setActiveTab("json")}
                                        className={cn(
                                            "px-4 pt-1 pb-1.5 cursor-pointer transition-colors text-secondary",
                                            activeTab === "json"
                                                ? "bg-highlightbg text-primary"
                                                : "bg-transparent hover:bg-hover"
                                        )}
                                    >
                                        {t("Raw JSON", "原始 JSON")}
                                    </button>
                                </div>
                            )}
                            {errorMessage && (
                                <div className="bg-error text-primary px-4 py-2 border-b border-error flex items-center justify-between">
                                    <span>{errorMessage}</span>
                                    <button
                                        onClick={() => model.clearError()}
                                        className="ml-2 hover:bg-black/20 rounded p-1 cursor-pointer transition-colors"
                                    >
                                        ✕
                                    </button>
                                </div>
                            )}
                            {validationError && (
                                <div className="bg-error text-primary px-4 py-2 border-b border-error flex items-center justify-between">
                                    <span>{validationError}</span>
                                    <button
                                        onClick={() => model.clearValidationError()}
                                        className="ml-2 hover:bg-black/20 rounded p-1 cursor-pointer transition-colors"
                                    >
                                        ✕
                                    </button>
                                </div>
                            )}
                            <div className="flex-1 min-h-0">
                                {isLoading ? (
                                    <div className="flex items-center justify-center h-full text-muted-foreground">
                                        {t("Loading...", "加载中…")}
                                    </div>
                                ) : selectedFile.visualComponent &&
                                  (!selectedFile.hasJsonView || activeTab === "visual") ? (
                                    (() => {
                                        const VisualComponent = selectedFile.visualComponent;
                                        return (
                                            <Suspense fallback={null}>
                                                <VisualComponent model={model} />
                                            </Suspense>
                                        );
                                    })()
                                ) : (
                                    <div className="flex h-full flex-col">
                                        {selectedFile.exampleTemplate && (
                                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-black/15 px-4 py-2 text-xs text-secondary">
                                                <span>
                                                    {getConfigFileDescription(selectedFile, t) ||
                                                        t(
                                                            "Edit JSON directly or insert a starter example below.",
                                                            "可直接编辑 JSON，或点击右侧插入配置示例。"
                                                        )}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => handleContentChange(selectedFile.exampleTemplate)}
                                                    className="cursor-pointer rounded border border-border px-2.5 py-1 text-xs text-primary hover:bg-hover"
                                                >
                                                    {t("Insert example template", "插入配置示例")}
                                                </button>
                                            </div>
                                        )}
                                        <div className="flex-1 min-h-0">
                                            <Suspense fallback={null}>
                                                <CodeEditor
                                                    blockId={blockId}
                                                    text={fileContent}
                                                    fileName={`WAVECONFIGPATH/${selectedFile.path}`}
                                                    language={selectedFile.language}
                                                    readonly={false}
                                                    onChange={handleContentChange}
                                                    onMount={handleEditorMount}
                                                />
                                            </Suspense>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </div>
            </div>
            {configErrors?.length > 0 && (
                <div className="bg-error text-primary px-4 py-1 max-h-12 overflow-y-auto border-t border-error/50 shrink-0">
                    {configErrors.map((cerr, i) => (
                        <div key={i} className="text-sm">
                            <span className="font-semibold">{t("Config Error: ", "配置错误：")}</span>
                            {cerr.file}: {localizeBackendConfigError(cerr.err, isChinese)}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
});

TermoveConfigView.displayName = "TermoveConfigView";

export { TermoveConfigView };
