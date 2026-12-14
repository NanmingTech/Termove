import { useUiText } from "@/app/store/ui-language";
import { fireAndForget, makeIconClass } from "@/util/util";
import clsx from "clsx";
import { memo, useEffect, useRef, useState } from "react";
import { Button } from "../element/button";
import { Input } from "../element/input";
import { WorkspaceService } from "../store/services";
import "./workspaceeditor.scss";

interface ColorSelectorProps {
    colors: string[];
    selectedColor?: string;
    onSelect: (color: string) => void;
    className?: string;
}

const ColorSelector = memo(({ colors, selectedColor, onSelect, className }: ColorSelectorProps) => {
    const handleColorClick = (color: string) => {
        onSelect(color);
    };

    return (
        <div className={clsx("color-selector", className)}>
            {colors.map((color) => (
                <div
                    key={color}
                    className={clsx("color-circle", { selected: selectedColor === color })}
                    style={{ backgroundColor: color }}
                    onClick={() => handleColorClick(color)}
                />
            ))}
        </div>
    );
});

interface IconSelectorProps {
    icons: string[];
    selectedIcon?: string;
    onSelect: (icon: string) => void;
    className?: string;
}

const IconSelector = memo(({ icons, selectedIcon, onSelect, className }: IconSelectorProps) => {
    const handleIconClick = (icon: string) => {
        onSelect(icon);
    };

    return (
        <div className={clsx("icon-selector", className)}>
            {icons.map((icon) => {
                const iconClass = makeIconClass(icon, true);
                return (
                    <i
                        key={icon}
                        className={clsx(iconClass, "icon-item", { selected: selectedIcon === icon })}
                        onClick={() => handleIconClick(icon)}
                    />
                );
            })}
        </div>
    );
});

interface WorkspaceEditorProps {
    title: string;
    icon: string;
    color: string;
    focusInput: boolean;
    onSave: (name: string, color: string, icon: string) => void;
    onCancel: () => void;
    onDeleteWorkspace: () => void;
}
const WorkspaceEditorComponent = ({
    title,
    icon,
    color,
    focusInput,
    onSave,
    onCancel,
    onDeleteWorkspace,
}: WorkspaceEditorProps) => {
    const t = useUiText();
    const inputRef = useRef<HTMLInputElement>(null);

    const [name, setName] = useState(title);
    const [chosenColor, setColor] = useState(color);
    const [chosenIcon, setIcon] = useState(icon);
    useEffect(() => { setName(title); setColor(color); setIcon(icon); }, [title, icon, color, focusInput]);
    const [colors, setColors] = useState<string[]>([]);
    const [icons, setIcons] = useState<string[]>([]);

    useEffect(() => {
        fireAndForget(async () => {
            const colors = await WorkspaceService.GetColors();
            const icons = await WorkspaceService.GetIcons();
            setColors(colors);
            setIcons(icons);
        });
    }, []);

    useEffect(() => {
        if (focusInput && inputRef.current) {
            inputRef.current.focus();
            inputRef.current.select();
        }
    }, [focusInput]);

    return (
        <div className="workspace-editor" onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); onCancel(); } }}>
            <Input
                ref={inputRef}
                className={clsx("py-[3px]", { error: !name.trim() })}
                onChange={setName}
                onKeyDown={e => { if (e.key === "Enter" && name.trim()) onSave(name.trim(), chosenColor, chosenIcon); }}
                value={name}
                autoFocus
                autoSelect
            />
            <ColorSelector selectedColor={chosenColor} colors={colors} onSelect={setColor} />
            <IconSelector selectedIcon={chosenIcon} icons={icons} onSelect={setIcon} />
            <div>
                <Button disabled={!name.trim()} onClick={() => onSave(name.trim(), chosenColor, chosenIcon)}>
                    {t("Save", "保存")}
                </Button>{" "}
                <Button onClick={onCancel}>{t("Cancel", "取消")}</Button>
            </div>
            <div className="delete-ws-btn-wrapper">
                <Button className="ghost red text-[12px] bold" onClick={onDeleteWorkspace}>
                    {t("Delete workspace", "删除工作区")}
                </Button>
            </div>
        </div>
    );
};

export const WorkspaceEditor = memo(WorkspaceEditorComponent) as typeof WorkspaceEditorComponent;
