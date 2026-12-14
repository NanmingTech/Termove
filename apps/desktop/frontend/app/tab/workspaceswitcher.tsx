// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { useIsUiChinese, useUiText } from "@/app/store/ui-language";
import { useTermoveEnv, TermoveEnv, TermoveEnvSubset } from "@/app/waveenv/waveenv";
import {
    ExpandableMenu,
    ExpandableMenuItem,
    ExpandableMenuItemGroup,
    ExpandableMenuItemGroupTitle,
    ExpandableMenuItemLeftElement,
    ExpandableMenuItemRightElement,
} from "@/element/expandablemenu";
import { Popover, PopoverButton, PopoverContent } from "@/element/popover";
import { fireAndForget, makeIconClass, useAtomValueSafe } from "@/util/util";
import clsx from "clsx";
import { atom, PrimitiveAtom, useAtom, useAtomValue, useSetAtom } from "jotai";
import { splitAtom } from "jotai/utils";
import { OverlayScrollbarsComponent } from "overlayscrollbars-react";
import { CSSProperties, forwardRef, useCallback, useEffect, useState } from "react";
import WorkspaceSVG from "../asset/workspace.svg";
import { IconButton } from "../element/iconbutton";
import { globalStore } from "@/app/store/jotaiStore";
import { makeORef } from "../store/wos";
import { waveEventSubscribeSingle } from "../store/wps";
import { WorkspaceEditor } from "./workspaceeditor";
import "./workspaceswitcher.scss";

export function formatWorkspaceDisplayName(rawName: string | undefined | null, isChinese: boolean): string {
    const trimmed = rawName?.trim() ?? "";
    if (!trimmed) {
        return isChinese ? "临时工作区" : "Unsaved workspace";
    }
    if (!isChinese) {
        return trimmed;
    }
    if (trimmed === "Starter workspace") {
        return "默认工作区";
    }
    const newWsMatch = /^New Workspace \(([0-9a-z]+)\)$/i.exec(trimmed);
    if (newWsMatch) {
        return `新建工作区 (${newWsMatch[1]})`;
    }
    return trimmed;
}

export type WorkspaceSwitcherEnv = TermoveEnvSubset<{
    electron: {
        deleteWorkspace: TermoveEnv["electron"]["deleteWorkspace"];
        createWorkspace: TermoveEnv["electron"]["createWorkspace"];
        switchWorkspace: TermoveEnv["electron"]["switchWorkspace"];
    };
    atoms: {
        workspace: TermoveEnv["atoms"]["workspace"];
    };
    services: {
        workspace: TermoveEnv["services"]["workspace"];
    };
    wos: TermoveEnv["wos"];
}>;

type WorkspaceListEntry = {
    windowId: string;
    workspace: Workspace;
};

type WorkspaceList = WorkspaceListEntry[];
const workspaceMapAtom = atom<WorkspaceList>([]);
const workspaceSplitAtom = splitAtom(workspaceMapAtom);
const editingWorkspaceAtom = atom<string>();
const WorkspaceSwitcher = forwardRef<HTMLDivElement>((_, ref) => {
    const t = useUiText();
    const isChinese = useIsUiChinese();
    const env = useTermoveEnv<WorkspaceSwitcherEnv>();
    const setWorkspaceList = useSetAtom(workspaceMapAtom);
    const activeWorkspace = useAtomValueSafe(env.atoms.workspace);
    const workspaceList = useAtomValue(workspaceSplitAtom);
    const setEditingWorkspace = useSetAtom(editingWorkspaceAtom);

    const updateWorkspaceList = useCallback(async () => {
        const workspaceList = await env.services.workspace.ListWorkspaces();
        if (!workspaceList) {
            return;
        }
        const newList: WorkspaceList = [];
        for (const entry of workspaceList) {
            globalStore.get(env.wos.getTermoveObjectAtom(makeORef("workspace", entry.workspaceid)));
            newList.push({
                windowId: entry.windowid,
                workspace: await env.services.workspace.GetWorkspace(entry.workspaceid),
            });
        }
        setWorkspaceList(newList);
    }, []);

    useEffect(
        () =>
            waveEventSubscribeSingle({
                eventType: "workspace:update",
                handler: () => fireAndForget(updateWorkspaceList),
            }),
        []
    );

    useEffect(() => {
        fireAndForget(updateWorkspaceList);
    }, []);

    const onDeleteWorkspace = useCallback((workspaceId: string) => {
        env.electron.deleteWorkspace(workspaceId);
    }, []);

    const isActiveWorkspaceSaved = !!(activeWorkspace?.name && activeWorkspace?.icon);
    const activeDisplayName = formatWorkspaceDisplayName(activeWorkspace?.name, isChinese);

    const workspaceIcon = isActiveWorkspaceSaved ? (
        <i className={makeIconClass(activeWorkspace.icon, false)} style={{ color: activeWorkspace.color }}></i>
    ) : (
        <WorkspaceSVG />
    );

    const saveWorkspace = () => {
        if (!activeWorkspace?.oid) {
            return;
        }
        fireAndForget(async () => {
            await env.services.workspace.UpdateWorkspace(activeWorkspace.oid, "", "", "", true);
            await updateWorkspaceList();
            setEditingWorkspace(activeWorkspace.oid);
        });
    };

    return (
        <Popover
            className="workspace-switcher-popover"
            placement="bottom-start"
            onDismiss={() => setEditingWorkspace(null)}
            ref={ref}
        >
            <PopoverButton
                className="workspace-switcher-button grey cursor-pointer"
                as="div"
                role="button"
                aria-label={t(`Current workspace: ${activeDisplayName}`, `当前工作区：${activeDisplayName}`)}
                onClick={() => {
                    fireAndForget(updateWorkspaceList);
                }}
            >
                <span className="workspace-icon">{workspaceIcon}</span>
                <span className="workspace-name">{activeDisplayName}</span>
                <i className="fa-solid fa-angle-down workspace-chevron" aria-hidden="true" />
            </PopoverButton>
            <PopoverContent className="workspace-switcher-content">
                <div className="title">
                    {isActiveWorkspaceSaved
                        ? t("Switch workspace", "切换工作区")
                        : t("Open workspace", "打开工作区")}
                </div>
                <OverlayScrollbarsComponent className={"scrollable"} options={{ scrollbars: { autoHide: "leave" } }}>
                    <ExpandableMenu noIndent singleOpen>
                        {workspaceList.map((entry, i) => (
                            <WorkspaceSwitcherItem key={i} entryAtom={entry} onDeleteWorkspace={onDeleteWorkspace} />
                        ))}
                    </ExpandableMenu>
                </OverlayScrollbarsComponent>

                <div className="actions">
                    <ExpandableMenuItem
                        onClick={() => {
                            env.electron.createWorkspace();
                            document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
                        }}
                    >
                        <ExpandableMenuItemLeftElement>
                            <i className="fa-sharp fa-solid fa-plus"></i>
                        </ExpandableMenuItemLeftElement>
                        <div className="content">{t("Create new workspace", "新建工作区")}</div>
                    </ExpandableMenuItem>
                    {!isActiveWorkspaceSaved && (
                        <ExpandableMenuItem onClick={() => saveWorkspace()}>
                            <ExpandableMenuItemLeftElement>
                                <i className="fa-sharp fa-solid fa-floppy-disk"></i>
                            </ExpandableMenuItemLeftElement>
                            <div className="content">{t("Save workspace", "保存当前工作区")}</div>
                        </ExpandableMenuItem>
                    )}
                </div>
            </PopoverContent>
        </Popover>
    );
});

const WorkspaceSwitcherItem = ({
    entryAtom,
    onDeleteWorkspace,
}: {
    entryAtom: PrimitiveAtom<WorkspaceListEntry>;
    onDeleteWorkspace: (workspaceId: string) => void;
}) => {
    const t = useUiText();
    const isChinese = useIsUiChinese();
    const env = useTermoveEnv<WorkspaceSwitcherEnv>();
    const activeWorkspace = useAtomValueSafe(env.atoms.workspace);
    const [workspaceEntry, setWorkspaceEntry] = useAtom(entryAtom);
    const [editingWorkspace, setEditingWorkspace] = useAtom(editingWorkspaceAtom);

    const workspace = workspaceEntry.workspace;
    const [previous, setPrevious] = useState<Workspace>(null);
    const isCurrentWorkspace = activeWorkspace?.oid === workspace.oid;
    const displayName = formatWorkspaceDisplayName(workspace.name, isChinese);

    const setWorkspace = useCallback(
        (newWorkspace: Workspace) => {
            setWorkspaceEntry({ ...workspaceEntry, workspace: newWorkspace });
            if (newWorkspace.name != "") {
                fireAndForget(() =>
                    env.services.workspace.UpdateWorkspace(
                        workspace.oid,
                        newWorkspace.name,
                        newWorkspace.icon,
                        newWorkspace.color,
                        false
                    )
                );
            }
        },
        [workspaceEntry, workspace.oid, env]
    );

    const isActive = !!workspaceEntry.windowId;
    const editIconDecl: IconButtonDecl = {
        elemtype: "iconbutton",
        className: "edit",
        icon: "pencil",
        title: t("Edit workspace", "编辑工作区"),
        click: (e) => {
            e.stopPropagation();
            if (editingWorkspace === workspace.oid) {
                setEditingWorkspace(null);
            } else {
                setEditingWorkspace(workspace.oid);
            }
        },
    };
    const windowIconDecl: IconButtonDecl = {
        elemtype: "iconbutton",
        className: "window",
        noAction: true,
        icon: isCurrentWorkspace ? "check" : "window",
        title: isCurrentWorkspace
            ? t("This is your current workspace", "当前所在工作区")
            : t("This workspace is open", "此工作区已在另一窗口打开"),
    };

    const isEditing = editingWorkspace === workspace.oid;

    return (
        <ExpandableMenuItemGroup
            key={workspace.oid}
            isOpen={isEditing}
            className={clsx({ "is-current": isCurrentWorkspace })}
        >
            <ExpandableMenuItemGroupTitle
                onClick={() => {
                    env.electron.switchWorkspace(workspace.oid);
                    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
                }}
            >
                <div
                    className="menu-group-title-wrapper"
                    style={
                        {
                            "--workspace-color": workspace.color,
                        } as CSSProperties
                    }
                >
                    <ExpandableMenuItemLeftElement>
                        <i
                            className={clsx("left-icon", makeIconClass(workspace.icon, true))}
                            style={{ color: workspace.color }}
                        />
                    </ExpandableMenuItemLeftElement>
                    <div className="label">{displayName}</div>
                    <ExpandableMenuItemRightElement>
                        <div className="icons">
                            <IconButton decl={editIconDecl} />
                            {isActive && <IconButton decl={windowIconDecl} />}
                        </div>
                    </ExpandableMenuItemRightElement>
                </div>
            </ExpandableMenuItemGroupTitle>
            <ExpandableMenuItem>
                <WorkspaceEditor
                    title={displayName}
                    icon={workspace.icon}
                    color={workspace.color}
                    focusInput={isEditing}
                    onSave={(name, color, icon) => {
                        setPrevious(workspace);
                        setWorkspace({ ...workspace, name, color, icon });
                        setEditingWorkspace(null);
                    }}
                    onCancel={() => setEditingWorkspace(null)}
                    onDeleteWorkspace={() => onDeleteWorkspace(workspace.oid)}
                />
                {previous && (
                    <button
                        className="cursor-pointer text-xs text-secondary hover:text-primary mt-1"
                        onClick={() => {
                            setWorkspace(previous);
                            setPrevious(null);
                            setEditingWorkspace(null);
                        }}
                    >
                        {t("Undo last workspace edit", "撤销上次工作区修改")}
                    </button>
                )}
            </ExpandableMenuItem>
        </ExpandableMenuItemGroup>
    );
};

export { WorkspaceSwitcher };
