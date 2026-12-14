// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { uiText, uiTextForGetter } from "@/app/store/ui-language";
import type { TermoveEnv } from "@/app/waveenv/waveenv";
import { atom } from "jotai";
import * as React from "react";

export type SftpEditorDirtyState = { dirty: boolean; saving: boolean };

const LazyRemoteToolsView = React.lazy(() => import("./remotetools").then((m) => ({ default: m.RemoteTools })));

export class RemoteToolsModelBase implements ViewModel {
    viewType = "remotetools";
    viewName = atom((get) => uiTextForGetter(get, "Remote Ops", "远程运维"));
    viewIcon = atom("network-wired");
    env: TermoveEnv;
    editorStates = new Map<string, SftpEditorDirtyState>();
    transferBusy = false;

    constructor({ waveEnv }: ViewModelInitType) {
        this.env = waveEnv;
    }

    get viewComponent(): ViewComponent {
        return LazyRemoteToolsView as unknown as ViewComponent;
    }

    setEditorState = (id: string, state: SftpEditorDirtyState | null) => {
        if (state == null || (!state.dirty && !state.saving)) {
            this.editorStates.delete(id);
        } else {
            this.editorStates.set(id, state);
        }
    };

    setTransferBusy = (busy: boolean) => {
        this.transferBusy = busy;
    };

    hasSavingEditors(): boolean {
        for (const state of this.editorStates.values()) {
            if (state.saving) return true;
        }
        return false;
    }

    hasDirtyEditors(): boolean {
        for (const state of this.editorStates.values()) {
            if (state.dirty) return true;
        }
        return false;
    }

    hasUnsavedEdits(): boolean {
        return this.hasDirtyEditors() || this.hasSavingEditors() || this.transferBusy;
    }

    confirmDiscardChanges(): boolean {
        if (this.hasSavingEditors()) {
            return false;
        }
        if (this.transferBusy && this.hasDirtyEditors()) {
            return window.confirm(
                uiText(
                    "A file transfer is running and you have unsaved SFTP edits. Cancel the transfer, discard changes, and close Remote Operations?",
                    "当前正在执行文件传输且有未保存的 SFTP 修改，确定取消传输、放弃修改并关闭远程运维面板吗？"
                )
            );
        }
        if (this.transferBusy) {
            return window.confirm(
                uiText(
                    "A file transfer is currently running. Cancel the transfer and close Remote Operations?",
                    "当前正在执行文件传输，确定取消传输并关闭远程运维面板吗？"
                )
            );
        }
        if (!this.hasDirtyEditors()) {
            return true;
        }
        return window.confirm(
            uiText(
                "You have unsaved SFTP edits. Discard changes and close Remote Operations?",
                "有尚未保存的 SFTP 修改，确定放弃修改并关闭远程运维面板吗？"
            )
        );
    }
}
