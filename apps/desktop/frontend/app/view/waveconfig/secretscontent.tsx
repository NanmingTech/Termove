// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { useUiText } from "@/app/store/ui-language";
import { SecretNameRegex, type TermoveConfigViewModel } from "@/app/view/waveconfig/waveconfig-model";
import { cn } from "@/util/util";
import { useAtomValue, useSetAtom } from "jotai";
import { memo, useMemo, useState } from "react";

interface ErrorDisplayProps {
    message: string;
    variant?: "error" | "warning";
}

const ErrorDisplay = memo(({ message, variant = "error" }: ErrorDisplayProps) => {
    const icon = variant === "error" ? "fa-circle-exclamation" : "fa-triangle-exclamation";
    const baseClasses = "flex items-center gap-2 p-4 border rounded-lg";
    const variantClasses =
        variant === "error"
            ? "bg-red-500/10 border-red-500/20 text-red-400"
            : "bg-yellow-500/10 border-yellow-500/20 text-yellow-400";

    return (
        <div className={`${baseClasses} ${variantClasses}`}>
            <i className={`fa-sharp fa-solid ${icon}`} />
            <span>{message}</span>
        </div>
    );
});
ErrorDisplay.displayName = "ErrorDisplay";

const LoadingSpinner = memo(({ message }: { message: string }) => {
    return (
        <div className="flex flex-col items-center justify-center gap-3 py-12">
            <i className="fa-sharp fa-solid fa-spinner fa-spin text-2xl text-zinc-400" />
            <span className="text-zinc-400">{message}</span>
        </div>
    );
});
LoadingSpinner.displayName = "LoadingSpinner";

const EmptyState = memo(({ onAddSecret }: { onAddSecret: () => void }) => {
    const t = useUiText();
    return (
        <div className="flex flex-col items-center justify-center gap-4 py-12 h-full bg-zinc-800/50 rounded-lg">
            <i className="fa-sharp fa-solid fa-key text-4xl text-zinc-600" />
            <h3 className="text-lg font-semibold text-zinc-400">{t("No Secrets", "还没有凭据")}</h3>
            <p className="text-zinc-500">{t("Add a secret to get started", "添加凭据后，可在个人模型设置中选择它。")}</p>
            <button
                className="flex items-center gap-2 px-4 py-2 bg-accent-600 hover:bg-accent-500 rounded cursor-pointer transition-colors"
                onClick={onAddSecret}
            >
                <i className="fa-sharp fa-solid fa-plus" />
                <span className="font-medium">{t("Add New Secret", "添加凭据")}</span>
            </button>
        </div>
    );
});
EmptyState.displayName = "EmptyState";

const CLIInfoBubble = memo(() => {
    const t = useUiText();
    return (
        <div className="flex flex-col gap-2 p-4 m-4 bg-zinc-800/50 rounded-lg">
            <div className="flex items-center gap-2">
                <i className="fa-sharp fa-solid fa-terminal text-zinc-400" />
                <div className="text-sm font-medium text-zinc-300">{t("CLI Access", "命令行访问")}</div>
            </div>
            <div className="select-text font-mono text-xs bg-black/20 px-3 py-2 rounded leading-relaxed text-zinc-300">
                wsh secret list
                <br />
                wsh secret get [name]
                <br />
                wsh secret set [name]=[value]
            </div>
        </div>
    );
});
CLIInfoBubble.displayName = "CLIInfoBubble";

interface SecretListViewProps {
    secretNames: string[];
    onSelectSecret: (name: string) => void;
    onAddSecret: () => void;
}

const SecretListView = memo(({ secretNames, onSelectSecret, onAddSecret }: SecretListViewProps) => {
    const t = useUiText();
    return (
        <div className="flex flex-col h-full w-full rounded-lg">
            <div className="flex flex-col divide-y divide-zinc-700">
                {secretNames.map((name) => (
                    <button
                        key={name}
                        className={cn(
                            "flex items-center gap-3 p-4 hover:bg-zinc-700/50 cursor-pointer transition-colors"
                        )}
                        onClick={() => onSelectSecret(name)}
                    >
                        <i className="fa-sharp fa-solid fa-key text-accent-500" />
                        <span className="flex-1 font-mono">{name}</span>
                        <i className="fa-sharp fa-solid fa-chevron-right text-zinc-500 text-sm" />
                    </button>
                ))}
                <button
                    className={cn(
                        "flex items-center justify-center gap-2 p-4 hover:bg-zinc-700/50 cursor-pointer transition-colors border-t-2 border-zinc-600"
                    )}
                    onClick={onAddSecret}
                >
                    <i className="fa-sharp fa-solid fa-plus text-accent-500" />
                    <span className="font-medium text-accent-500">{t("Add New Secret", "添加凭据")}</span>
                </button>
            </div>
            <CLIInfoBubble />
        </div>
    );
});
SecretListView.displayName = "SecretListView";

interface AddSecretFormProps {
    newSecretName: string;
    newSecretValue: string;
    isLoading: boolean;
    onNameChange: (name: string) => void;
    onValueChange: (value: string) => void;
    onCancel: () => void;
    onSubmit: () => void;
}

const AddSecretForm = memo(
    ({
        newSecretName,
        newSecretValue,
        isLoading,
        onNameChange,
        onValueChange,
        onCancel,
        onSubmit,
    }: AddSecretFormProps) => {
        const [visible, setVisible] = useState(false);
        const t = useUiText();
        const isNameInvalid = newSecretName !== "" && !SecretNameRegex.test(newSecretName);

        return (
            <div className="flex flex-col gap-4 min-h-full p-6 bg-zinc-800/50 rounded-lg">
                <h3 className="text-lg font-semibold">{t("Add new credential", "添加凭据")}</h3>
                <div className="flex flex-col gap-2">
                    <label className="text-sm font-medium">{t("Credential name", "凭据名称")}</label>
                    <input
                        type="text"
                        className={cn(
                            "px-3 py-2 bg-zinc-800 border rounded focus:outline-none",
                            isNameInvalid
                                ? "border-red-500 focus:border-red-500"
                                : "border-zinc-600 focus:border-accent-500"
                        )}
                        value={newSecretName}
                        onChange={(e) => onNameChange(e.target.value)}
                        aria-label={t("Credential name", "凭据名称")}
                        placeholder={t("MY_SECRET_NAME", "例如：PROD_SSH_PASSWORD")}
                        disabled={isLoading}
                    />
                    <div className="text-xs text-zinc-400">
                        {t("Must start with a letter and contain only letters, numbers, and underscores", "以字母开头，只能包含字母、数字和下划线。")}
                    </div>
                </div>
                <div className="flex flex-col gap-2">
                    <label className="text-sm font-medium">{t("Credential value", "凭据内容")}</label>
                    <textarea
                        className="px-3 py-2 bg-zinc-800 border border-zinc-600 rounded focus:outline-none focus:border-accent-500 font-mono text-sm"
                        aria-label={t("Credential value", "凭据内容")}
                        style={visible ? undefined : {WebkitTextSecurity: "disc"} as React.CSSProperties}
                        spellCheck={false} value={newSecretValue}
                        onChange={(e) => onValueChange(e.target.value)}
                        placeholder={t("Enter secret value...", "输入凭据内容…")}
                        disabled={isLoading}
                        rows={4}
                    />
                    <button type="button" onClick={() => setVisible(!visible)}>{visible ? t("Hide credential", "隐藏凭据") : t("Show credential","显示凭据")}</button>
                </div>
                <div className="flex gap-2 justify-end">
                    <button
                        className="px-4 py-2 bg-zinc-700 hover:bg-zinc-600 rounded cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        onClick={onCancel}
                        disabled={isLoading}
                    >
                        {t("Cancel", "取消")}
                    </button>
                    <button
                        className="px-4 py-2 bg-accent-600 hover:bg-accent-500 rounded cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                        onClick={onSubmit}
                        disabled={isLoading || isNameInvalid || !newSecretName.trim() || !newSecretValue}
                    >
                        {isLoading ? (
                            <>
                                <i className="fa-sharp fa-solid fa-spinner fa-spin" />
                                {t("Adding...", "正在添加…")}
                            </>
                        ) : (
                            t("Add Secret", "添加凭据")
                        )}
                    </button>
                </div>
            </div>
        );
    }
);
AddSecretForm.displayName = "AddSecretForm";

interface SecretDetailViewProps {
    model: TermoveConfigViewModel;
}

const SecretDetailView = memo(({ model }: SecretDetailViewProps) => {
    const t = useUiText();
    const secretName = useAtomValue(model.selectedSecretAtom);
    const secretValue = useAtomValue(model.secretValueAtom);
    const edited = useAtomValue(model.secretEdited);
    const setEdited = useSetAtom(model.secretEdited);
    const setShown = useSetAtom(model.secretShownAtom);
    const secretShown = useAtomValue(model.secretShownAtom);
    const isLoading = useAtomValue(model.isLoadingAtom);
    const setSecretValue = useSetAtom(model.secretValueAtom);

    if (!secretName) {
        return null;
    }

    return (
        <div className="flex flex-col gap-4 min-h-full p-6 bg-zinc-800/50 rounded-lg">
            <div className="flex items-center gap-2">
                <i className="fa-sharp fa-solid fa-key text-accent-500" />
                <h3 className="text-lg font-semibold">{secretName}</h3>
            </div>
            <div className="flex flex-col gap-2">
                <label className="text-sm font-medium">{t("Credential value", "凭据内容")}</label>
                <textarea
                    ref={(ref) => {
                        model.secretValueRef = ref;
                        if (ref) {
                            ref.focus();
                        }
                    }}
                    className="px-3 py-2 bg-zinc-800 border border-zinc-600 rounded focus:outline-none focus:border-accent-500 font-mono text-sm"
                    aria-label={t("Replacement credential value", "新的凭据内容")} value={secretValue}
                    style={secretShown ? undefined : { WebkitTextSecurity: "disc" } as React.CSSProperties}
                    spellCheck={false}
                    onChange={(e) => { setEdited(true); setSecretValue(e.target.value); }}
                    onKeyDown={(e) => {
                        if (e.key === "Escape") {
                            if (model.confirmDiscardChanges()) model.closeSecretView();
                        }
                    }}
                    disabled={isLoading}
                    rows={6}
                    placeholder={!secretShown ? t("Enter new secret value...", "输入新的凭据内容…") : ""}
                />
                {secretShown ? <button className="text-accent-500 underline cursor-pointer" onClick={() => setShown(false)}>{t("Hide credential", "隐藏凭据")}</button> : (
                    <div className="text-sm text-zinc-400">
                        {t(
                            "The current secret value is not shown by default for security purposes.",
                            "出于安全考虑，默认不显示当前已保存的凭据内容。"
                        )}{" "}
                        {isLoading ? (
                            <span className="text-zinc-500">
                                <i className="fa-sharp fa-solid fa-spinner fa-spin" /> {t("Loading...", "加载中…")}
                            </span>
                        ) : (
                            <button
                                className="text-accent-500 underline hover:text-accent-400 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                onClick={() => edited ? setShown(true) : model.showSecret()}
                                disabled={isLoading}
                            >
                                {t("Show credential", "显示凭据")}
                            </button>
                        )}
                    </div>
                )}
            </div>
            <div className="flex gap-2 justify-between">
                <button
                    className="px-4 py-2 bg-red-600 hover:bg-red-500 rounded cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                    onClick={() => model.deleteSecret()}
                    disabled={isLoading}
                    title={t("Delete this secret", "删除此凭据")}
                >
                    {isLoading ? (
                        <>
                            <i className="fa-sharp fa-solid fa-spinner fa-spin" />
                            {t("Deleting...", "正在删除…")}
                        </>
                    ) : (
                        <>
                            <i className="fa-sharp fa-solid fa-trash" />
                            {t("Delete", "删除")}
                        </>
                    )}
                </button>
                <div className="flex gap-2">
                    <button
                        className="px-4 py-2 bg-zinc-700 hover:bg-zinc-600 rounded cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        onClick={() => { if (model.confirmDiscardChanges()) model.closeSecretView(); }}
                        disabled={isLoading}
                    >
                        {t("Cancel", "取消")}
                    </button>
                    <button
                        className="px-4 py-2 bg-accent-600 hover:bg-accent-500 rounded cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                        onClick={() => model.saveSecret()}
                        disabled={isLoading || !edited || !secretValue}
                    >
                        {isLoading ? (
                            <>
                                <i className="fa-sharp fa-solid fa-spinner fa-spin" />
                                {t("Saving...", "正在保存…")}
                            </>
                        ) : (
                            t("Save", "保存")
                        )}
                    </button>
                </div>
            </div>
        </div>
    );
});
SecretDetailView.displayName = "SecretDetailView";

interface SecretsContentProps {
    model: TermoveConfigViewModel;
}

export const SecretsContent = memo(({ model }: SecretsContentProps) => {
    const t = useUiText();
    const secretNames = useAtomValue(model.secretNamesAtom);
    const selectedSecret = useAtomValue(model.selectedSecretAtom);
    const isLoading = useAtomValue(model.isLoadingAtom);
    const errorMessage = useAtomValue(model.errorMessageAtom);
    const storageBackendError = useAtomValue(model.storageBackendErrorAtom);
    const isAddingNew = useAtomValue(model.isAddingNewAtom);
    const newSecretName = useAtomValue(model.newSecretNameAtom);
    const newSecretValue = useAtomValue(model.newSecretValueAtom);

    const setNewSecretName = useSetAtom(model.newSecretNameAtom);
    const setNewSecretValue = useSetAtom(model.newSecretValueAtom);

    const sortedSecretNames = useMemo(() => {
        return [...secretNames].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
    }, [secretNames]);

    if (storageBackendError) {
        return (
            <div className="w-full h-full">
                <div className="p-4">
                    <ErrorDisplay message={storageBackendError} variant="warning" />
                </div>
            </div>
        );
    }

    if (isLoading && secretNames.length === 0 && !selectedSecret) {
        return (
            <div className="w-full h-full">
                <div>
                    <LoadingSpinner message={t("Loading secrets...", "正在读取凭据…")} />
                </div>
            </div>
        );
    }

    const renderContent = () => {
        if (isAddingNew) {
            return (
                <AddSecretForm
                    newSecretName={newSecretName}
                    newSecretValue={newSecretValue}
                    isLoading={isLoading}
                    onNameChange={setNewSecretName}
                    onValueChange={setNewSecretValue}
                    onCancel={() => model.cancelAddingSecret()}
                    onSubmit={() => model.addNewSecret()}
                />
            );
        }

        if (selectedSecret) {
            return <SecretDetailView model={model} />;
        }

        if (secretNames.length === 0) {
            return <EmptyState onAddSecret={() => model.startAddingSecret()} />;
        }

        return (
            <SecretListView
                secretNames={sortedSecretNames}
                onSelectSecret={(name) => model.viewSecret(name)}
                onAddSecret={() => model.startAddingSecret()}
            />
        );
    };

    return (
        <div className="w-full h-full">
            {errorMessage && (
                <div className="p-4">
                    <ErrorDisplay message={errorMessage} />
                </div>
            )}
            {renderContent()}
        </div>
    );
});

SecretsContent.displayName = "SecretsContent";
