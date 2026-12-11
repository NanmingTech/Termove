// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { Button } from "@/app/element/button";
import { useUiText } from "@/app/store/ui-language";
import { Input } from "@/app/element/input";
import React, { memo, useState } from "react";

export enum EntryManagerType {
    NewFile = "New File",
    NewDirectory = "New Folder",
    EditName = "Rename",
}

export type EntryManagerOverlayProps = {
    forwardRef?: React.Ref<HTMLDivElement>;
    entryManagerType: EntryManagerType;
    targetFolder?: string;
    startingValue?: string;
    onSave: (newValue: string) => void;
    onCancel?: () => void;
    style?: React.CSSProperties;
    getReferenceProps?: () => any;
};

export const EntryManagerOverlay = memo(
    ({
        entryManagerType,
        startingValue,
        targetFolder,
        onSave,
        onCancel,
        forwardRef,
        style,
        getReferenceProps,
    }: EntryManagerOverlayProps) => {
        const t = useUiText();
        const titles = { [EntryManagerType.NewFile]: t("New File", "新建文件"), [EntryManagerType.NewDirectory]: t("New Folder", "新建文件夹"), [EntryManagerType.EditName]: t("Rename", "重命名") };
        const [value, setValue] = useState(startingValue || "");
        return (
            <div className="entry-manager-overlay" ref={forwardRef} style={style} {...(getReferenceProps?.() ?? {})}>
                <div className="entry-manager-type">{titles[entryManagerType]}</div>
                {targetFolder && <div className="select-text break-all">{t("Folder: ", "目录：")}{targetFolder}</div>}
                <div className="entry-manager-input">
                    <Input
                        placeholder={t("Name", "名称")}
                        value={value}
                        onChange={setValue}
                        autoFocus={true}
                        onKeyDown={(e) => {
                            if (e.key === "Escape") { e.stopPropagation(); onCancel?.(); return; }
                            if (e.key === "Enter" && value.trim()) {
                                e.preventDefault();
                                e.stopPropagation();
                                onSave(value);
                            }
                        }}
                    />
                </div>
                <div className="entry-manager-buttons">
                    <Button disabled={!value.trim()} className="py-[4px]" onClick={() => onSave(value)}>
                        {t("Save", "保存")}
                    </Button>
                    <Button className="py-[4px] red outlined" onClick={onCancel}>
                        {t("Cancel", "取消")}
                    </Button>
                </div>
            </div>
        );
    }
);

EntryManagerOverlay.displayName = "EntryManagerOverlay";
