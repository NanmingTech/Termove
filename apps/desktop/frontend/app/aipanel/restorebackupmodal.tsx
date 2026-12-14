// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { Modal } from "@/app/modals/modal";
import { recordTEvent } from "@/app/store/global";
import { useUiText } from "@/app/store/ui-language";
import { useAtomValue } from "jotai";
import { memo } from "react";
import { TermoveUIMessagePart } from "./aitypes";
import { TermoveAIModel } from "./waveai-model";

interface RestoreBackupModalProps {
    part: TermoveUIMessagePart & { type: "data-tooluse" };
}

export const RestoreBackupModal = memo(({ part }: RestoreBackupModalProps) => {
    const t = useUiText();
    const model = TermoveAIModel.getInstance();
    const toolData = part.data;
    const status = useAtomValue(model.restoreBackupStatus);
    const error = useAtomValue(model.restoreBackupError);

    const formatTimestamp = (ts: number) => {
        if (!ts) return "";
        const date = new Date(ts);
        return date.toLocaleString();
    };

    const handleConfirm = () => {
        recordTEvent("waveai:revertfile", { "waveai:action": "revertfile:confirm" });
        model.restoreBackup(toolData.toolcallid, toolData.writebackupfilename, toolData.inputfilename);
    };

    const handleCancel = () => {
        recordTEvent("waveai:revertfile", { "waveai:action": "revertfile:cancel" });
        model.closeRestoreBackupModal();
    };

    const handleClose = () => {
        model.closeRestoreBackupModal();
    };

    if (status === "success") {
        return (
            <Modal
                className="restore-backup-modal pb-5 pr-5"
                onClose={handleClose}
                onOk={handleClose}
                okLabel={t("Close", "关闭")}
            >
                <div className="flex flex-col gap-4 pt-4 pb-4 max-w-xl">
                    <div className="font-semibold text-lg text-green-500">
                        {t("Backup Successfully Restored", "备份已成功恢复")}
                    </div>
                    <div className="text-sm text-gray-300 leading-relaxed">
                        {t("The file ", "文件 ")}
                        <span className="font-mono text-white break-all">{toolData.inputfilename}</span>
                        {t(" has been restored to its previous state.", " 已恢复到修改前的状态。")}
                    </div>
                </div>
            </Modal>
        );
    }

    if (status === "error") {
        return (
            <Modal
                className="restore-backup-modal pb-5 pr-5"
                onClose={handleClose}
                onOk={handleClose}
                okLabel={t("Close", "关闭")}
            >
                <div className="flex flex-col gap-4 pt-4 pb-4 max-w-xl">
                    <div className="font-semibold text-lg text-red-500">
                        {t("Failed to Restore Backup", "恢复备份失败")}
                    </div>
                    <div className="text-sm text-gray-300 leading-relaxed">
                        {t("An error occurred while restoring the backup:", "恢复备份时发生错误：")}
                    </div>
                    <div className="text-sm text-red-400 font-mono bg-zinc-800 p-3 rounded break-all">{error}</div>
                </div>
            </Modal>
        );
    }

    const isProcessing = status === "processing";

    return (
        <Modal
            className="restore-backup-modal pb-5 pr-5"
            onClose={handleCancel}
            onCancel={handleCancel}
            onOk={handleConfirm}
            okLabel={isProcessing ? t("Restoring...", "正在恢复...") : t("Confirm Restore", "确认恢复")}
            cancelLabel={t("Cancel", "取消")}
            okDisabled={isProcessing}
            cancelDisabled={isProcessing}
        >
            <div className="flex flex-col gap-4 pt-4 pb-4 max-w-xl">
                <div className="font-semibold text-lg">{t("Restore File Backup", "恢复文件备份")}</div>
                <div className="text-sm text-gray-300 leading-relaxed">
                    {t("This will restore ", "此操作会将 ")}
                    <span className="font-mono text-white break-all">{toolData.inputfilename}</span>
                    {t(" to its state before this edit was made", " 恢复到此次编辑前的状态")}
                    {toolData.runts && <span> ({formatTimestamp(toolData.runts)})</span>}
                    {t(".", "。")}
                </div>
                <div className="text-sm text-gray-300 leading-relaxed">
                    {t(
                        "Any changes made by this edit and subsequent edits will be lost.",
                        "此次及后续编辑所做的任何更改都将丢失。"
                    )}
                </div>
            </div>
        </Modal>
    );
});

RestoreBackupModal.displayName = "RestoreBackupModal";