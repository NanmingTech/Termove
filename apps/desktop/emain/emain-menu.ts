// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { waveEventSubscribeSingle } from "@/app/store/wps";
import { RpcApi } from "@/app/store/wshclientapi";
import * as electron from "electron";
import { fireAndForget } from "../frontend/util/util";
import { focusedBuilderWindow, getBuilderWindowById } from "./emain-builder";
import { formatEmainWorkspaceName, isEmainChinese, setEmainAppLanguageFromConfig } from "./emain-i18n";
import { openBuilderWindow } from "./emain-ipc";
import { isDev, unamePlatform } from "./emain-platform";
import { clearTabCache } from "./emain-tabview";
import { decreaseZoomLevel, increaseZoomLevel, resetZoomLevel } from "./emain-util";
import {
    createNewTermoveWindow,
    createWorkspace,
    focusedTermoveWindow,
    getAllTermoveWindows,
    getTermoveWindowByWorkspaceId,
    relaunchBrowserWindows,
    TermoveBrowserWindow,
} from "./emain-window";
import { ElectronWshClient } from "./emain-wsh";
import { updater } from "./updater";

type AppMenuCallbacks = {
    createNewTermoveWindow: () => Promise<void>;
    relaunchBrowserWindows: () => Promise<void>;
};

function getWindowWebContents(window: electron.BaseWindow): electron.WebContents {
    if (window == null) {
        return null;
    }
    if (window instanceof electron.BrowserWindow) {
        return window.webContents;
    }
    if (window instanceof TermoveBrowserWindow) {
        if (window.activeTabView) {
            return window.activeTabView.webContents;
        }
        return null;
    }
    return null;
}

async function getWorkspaceMenu(
    chinese: boolean,
    ww?: TermoveBrowserWindow
): Promise<Electron.MenuItemConstructorOptions[]> {
    const workspaceList = await RpcApi.WorkspaceListCommand(ElectronWshClient);
    const workspaceMenu: Electron.MenuItemConstructorOptions[] = [
        {
            label: chinese ? "新建工作区" : "Create Workspace",
            click: (_, window) => fireAndForget(() => createWorkspace((window as TermoveBrowserWindow) ?? ww)),
        },
    ];
    function getWorkspaceSwitchAccelerator(i: number): string {
        if (i < 9) {
            return unamePlatform == "darwin" ? `Command+Control+${i + 1}` : `Alt+Control+${i + 1}`;
        }
    }
    if (workspaceList?.length) {
        workspaceMenu.push(
            { type: "separator" },
            ...workspaceList.map<Electron.MenuItemConstructorOptions>((workspace, i) => {
                return {
                    label: formatEmainWorkspaceName(workspace.workspacedata.name, chinese),
                    click: (_, window) => {
                        ((window as TermoveBrowserWindow) ?? ww)?.switchWorkspace(workspace.workspacedata.oid);
                    },
                    accelerator: getWorkspaceSwitchAccelerator(i),
                };
            })
        );
    }
    return workspaceMenu;
}

function makeEditMenu(chinese: boolean, fullConfig?: FullConfigType): Electron.MenuItemConstructorOptions[] {
    let pasteAccelerator: string;
    if (unamePlatform === "darwin") {
        pasteAccelerator = "Command+V";
    } else {
        const ctrlVPaste = fullConfig?.settings?.["app:ctrlvpaste"];
        if (ctrlVPaste == null) {
            pasteAccelerator = unamePlatform === "win32" ? "Control+V" : "";
        } else if (ctrlVPaste) {
            pasteAccelerator = "Control+V";
        } else {
            pasteAccelerator = "";
        }
    }
    return [
        {
            role: "undo",
            label: chinese ? "撤销" : "Undo",
            accelerator: unamePlatform === "darwin" ? "Command+Z" : "",
        },
        {
            role: "redo",
            label: chinese ? "重做" : "Redo",
            accelerator: unamePlatform === "darwin" ? "Command+Shift+Z" : "",
        },
        { type: "separator" },
        {
            role: "cut",
            label: chinese ? "剪切" : "Cut",
            accelerator: unamePlatform === "darwin" ? "Command+X" : "",
        },
        {
            role: "copy",
            label: chinese ? "复制" : "Copy",
            accelerator: unamePlatform === "darwin" ? "Command+C" : "",
        },
        {
            role: "paste",
            label: chinese ? "粘贴" : "Paste",
            accelerator: pasteAccelerator,
        },
        {
            role: "pasteAndMatchStyle",
            label: chinese ? "粘贴并匹配样式" : "Paste and Match Style",
            accelerator: unamePlatform === "darwin" ? "Command+Shift+V" : "",
        },
        {
            role: "delete",
            label: chinese ? "删除" : "Delete",
        },
        {
            role: "selectAll",
            label: chinese ? "全选" : "Select All",
            accelerator: unamePlatform === "darwin" ? "Command+A" : "",
        },
    ];
}

function makeFileMenu(
    numTermoveWindows: number,
    callbacks: AppMenuCallbacks,
    fullConfig: FullConfigType,
    chinese: boolean
): Electron.MenuItemConstructorOptions[] {
    const fileMenu: Electron.MenuItemConstructorOptions[] = [
        {
            label: chinese ? "新建窗口" : "New Window",
            accelerator: "CommandOrControl+Shift+N",
            click: () => fireAndForget(callbacks.createNewTermoveWindow),
        },
        {
            role: "close",
            label: chinese ? "关闭窗口" : "Close Window",
            accelerator: "",
            click: () => {
                focusedTermoveWindow?.close();
            },
        },
    ];
    const featureTermoveAppBuilder = fullConfig?.settings?.["feature:waveappbuilder"];
    if (isDev || featureTermoveAppBuilder) {
        fileMenu.splice(1, 0, {
            label: chinese ? "新建应用构建器窗口" : "New TermoveApp Builder Window",
            accelerator: unamePlatform === "darwin" ? "Command+Shift+B" : "Alt+Shift+B",
            click: () => openBuilderWindow(""),
        });
    }
    if (numTermoveWindows == 0) {
        fileMenu.push({
            label: "New Window (hidden-1)",
            accelerator: unamePlatform === "darwin" ? "Command+N" : "Alt+N",
            acceleratorWorksWhenHidden: true,
            visible: false,
            click: () => fireAndForget(callbacks.createNewTermoveWindow),
        });
        fileMenu.push({
            label: "New Window (hidden-2)",
            accelerator: unamePlatform === "darwin" ? "Command+T" : "Alt+T",
            acceleratorWorksWhenHidden: true,
            visible: false,
            click: () => fireAndForget(callbacks.createNewTermoveWindow),
        });
    }
    return fileMenu;
}

function makeAppMenuItems(webContents: electron.WebContents, chinese: boolean): Electron.MenuItemConstructorOptions[] {
    const appMenuItems: Electron.MenuItemConstructorOptions[] = [
        {
            label: chinese ? "关于 Termove" : "About Termove",
            click: (_, window) => {
                (getWindowWebContents(window) ?? webContents)?.send("menu-item-about");
            },
        },
        {
            label: chinese ? "检查更新" : "Check for Updates",
            visible: !process.windowsStore,
            click: () => {
                fireAndForget(() => updater?.checkForUpdates(true));
            },
        },
        { type: "separator" },
    ];
    if (unamePlatform === "darwin") {
        appMenuItems.push(
            { role: "services", label: chinese ? "服务" : "Services" },
            { type: "separator" },
            { role: "hide", label: chinese ? "隐藏 Termove" : "Hide Termove" },
            { role: "hideOthers", label: chinese ? "隐藏其他" : "Hide Others" },
            { type: "separator" }
        );
    }
    appMenuItems.push({ role: "quit", label: chinese ? "退出 Termove" : "Quit Termove" });
    return appMenuItems;
}

function makeViewMenu(
    webContents: electron.WebContents,
    callbacks: AppMenuCallbacks,
    isBuilderWindowFocused: boolean,
    fullscreenOnLaunch: boolean,
    chinese: boolean
): Electron.MenuItemConstructorOptions[] {
    const devToolsAccel = unamePlatform === "darwin" ? "Option+Command+I" : "Alt+Shift+I";
    return [
        {
            label: isBuilderWindowFocused
                ? chinese
                    ? "重新加载窗口"
                    : "Reload Window"
                : chinese
                  ? "重新加载标签页"
                  : "Reload Tab",
            accelerator: "Shift+CommandOrControl+R",
            click: (_, window) => {
                (getWindowWebContents(window) ?? webContents)?.reloadIgnoringCache();
            },
        },
        {
            label: chinese ? "重启所有窗口" : "Relaunch All Windows",
            click: () => callbacks.relaunchBrowserWindows(),
        },
        {
            label: chinese ? "清除标签页缓存" : "Clear Tab Cache",
            click: () => clearTabCache(),
        },
        {
            label: chinese ? "开发者工具" : "Toggle DevTools",
            accelerator: devToolsAccel,
            click: (_, window) => {
                const wc = getWindowWebContents(window) ?? webContents;
                wc?.toggleDevTools();
            },
        },
        { type: "separator" },
        {
            label: chinese ? "实际大小" : "Reset Zoom",
            accelerator: "CommandOrControl+0",
            click: (_, window) => {
                const wc = getWindowWebContents(window) ?? webContents;
                if (wc) {
                    resetZoomLevel(wc);
                }
            },
        },
        {
            label: chinese ? "放大" : "Zoom In",
            accelerator: "CommandOrControl+=",
            click: (_, window) => {
                const wc = getWindowWebContents(window) ?? webContents;
                if (wc) {
                    increaseZoomLevel(wc);
                }
            },
        },
        {
            label: "Zoom In (hidden)",
            accelerator: "CommandOrControl+Shift+=",
            click: (_, window) => {
                const wc = getWindowWebContents(window) ?? webContents;
                if (wc) {
                    increaseZoomLevel(wc);
                }
            },
            visible: false,
            acceleratorWorksWhenHidden: true,
        },
        {
            label: chinese ? "缩小" : "Zoom Out",
            accelerator: "CommandOrControl+-",
            click: (_, window) => {
                const wc = getWindowWebContents(window) ?? webContents;
                if (wc) {
                    decreaseZoomLevel(wc);
                }
            },
        },
        {
            label: "Zoom Out (hidden)",
            accelerator: "CommandOrControl+Shift+-",
            click: (_, window) => {
                const wc = getWindowWebContents(window) ?? webContents;
                if (wc) {
                    decreaseZoomLevel(wc);
                }
            },
            visible: false,
            acceleratorWorksWhenHidden: true,
        },
        {
            label: chinese ? "启动时全屏" : "Launch On Full Screen",
            submenu: [
                {
                    label: chinese ? "开启" : "On",
                    type: "radio",
                    checked: fullscreenOnLaunch,
                    click: () => {
                        RpcApi.SetConfigCommand(ElectronWshClient, { "window:fullscreenonlaunch": true });
                    },
                },
                {
                    label: chinese ? "关闭" : "Off",
                    type: "radio",
                    checked: !fullscreenOnLaunch,
                    click: () => {
                        RpcApi.SetConfigCommand(ElectronWshClient, { "window:fullscreenonlaunch": false });
                    },
                },
            ],
        },
        { type: "separator" },
        {
            role: "togglefullscreen",
            label: chinese ? "切换全屏" : "Toggle Full Screen",
        },
        { type: "separator" },
        {
            label: chinese ? "切换侧边工具栏" : "Toggle Widgets Bar",
            click: () => {
                fireAndForget(async () => {
                    const workspaceId = focusedTermoveWindow?.workspaceId;
                    if (!workspaceId) return;
                    const oref = `workspace:${workspaceId}`;
                    const meta = await RpcApi.GetMetaCommand(ElectronWshClient, { oref });
                    const current = meta?.["layout:widgetsvisible"] ?? true;
                    await RpcApi.SetMetaCommand(ElectronWshClient, { oref, meta: { "layout:widgetsvisible": !current } });
                });
            },
        },
    ];
}

function updateDockMenu(chinese: boolean) {
    if (unamePlatform === "darwin" && electron.app?.dock) {
        const menu = electron.Menu.buildFromTemplate([
            {
                label: chinese ? "新建窗口" : "New Window",
                click() {
                    fireAndForget(createNewTermoveWindow);
                },
            },
        ]);
        electron.app.dock.setMenu(menu);
    }
}

async function makeFullAppMenu(callbacks: AppMenuCallbacks, workspaceOrBuilderId?: string): Promise<Electron.Menu> {
    const numTermoveWindows = getAllTermoveWindows().length;
    const webContents = workspaceOrBuilderId && getWebContentsByWorkspaceOrBuilderId(workspaceOrBuilderId);

    const isBuilderWindowFocused = focusedBuilderWindow != null;
    let fullscreenOnLaunch = false;
    let fullConfig: FullConfigType = null;
    try {
        fullConfig = await RpcApi.GetFullConfigCommand(ElectronWshClient);
        setEmainAppLanguageFromConfig(fullConfig);
        fullscreenOnLaunch = fullConfig?.settings["window:fullscreenonlaunch"];
    } catch (e) {
        console.error("Error fetching config:", e);
    }
    const chinese = isEmainChinese(fullConfig);
    updateDockMenu(chinese);
    const appMenuItems = makeAppMenuItems(webContents, chinese);
    const editMenu = makeEditMenu(chinese, fullConfig);
    const fileMenu = makeFileMenu(numTermoveWindows, callbacks, fullConfig, chinese);
    const viewMenu = makeViewMenu(webContents, callbacks, isBuilderWindowFocused, fullscreenOnLaunch, chinese);
    let workspaceMenu: Electron.MenuItemConstructorOptions[] = null;
    try {
        workspaceMenu = await getWorkspaceMenu(chinese);
    } catch (e) {
        console.error("getWorkspaceMenu error:", e);
    }
    const windowMenu: Electron.MenuItemConstructorOptions[] = [
        { role: "minimize", label: chinese ? "最小化" : "Minimize", accelerator: "" },
        { role: "zoom", label: chinese ? "缩放" : "Zoom" },
    ];
    if (unamePlatform === "darwin") {
        windowMenu.push({ type: "separator" }, { role: "front", label: chinese ? "前置全部窗口" : "Bring All to Front" });
    }
    const menuTemplate: Electron.MenuItemConstructorOptions[] = [
        { role: "appMenu", label: "Termove", submenu: appMenuItems },
        { role: "fileMenu", label: chinese ? "文件" : "File", submenu: fileMenu },
        { role: "editMenu", label: chinese ? "编辑" : "Edit", submenu: editMenu },
        { role: "viewMenu", label: chinese ? "视图" : "View", submenu: viewMenu },
    ];
    if (workspaceMenu != null && !isBuilderWindowFocused) {
        menuTemplate.push({
            label: chinese ? "工作区" : "Workspace",
            id: "workspace-menu",
            submenu: workspaceMenu,
        });
    }
    menuTemplate.push({
        role: "windowMenu",
        label: chinese ? "窗口" : "Window",
        submenu: windowMenu,
    });
    return electron.Menu.buildFromTemplate(menuTemplate);
}

export function instantiateAppMenu(workspaceOrBuilderId?: string): Promise<electron.Menu> {
    return makeFullAppMenu(
        {
            createNewTermoveWindow,
            relaunchBrowserWindows,
        },
        workspaceOrBuilderId
    );
}

async function syncEmainLanguageFromBackend() {
    try {
        const fullConfig = await RpcApi.GetFullConfigCommand(ElectronWshClient);
        setEmainAppLanguageFromConfig(fullConfig);
        updateDockMenu(isEmainChinese(fullConfig));
    } catch (e) {
        console.error("Error syncing emain language:", e);
    }
}

// does not set an application menu bar on windows
export function makeAndSetAppMenu() {
    if (unamePlatform === "win32") {
        fireAndForget(syncEmainLanguageFromBackend);
        return;
    }
    fireAndForget(async () => {
        const menu = await instantiateAppMenu();
        electron.Menu.setApplicationMenu(menu);
    });
}

function initMenuEventSubscriptions() {
    fireAndForget(syncEmainLanguageFromBackend);
    waveEventSubscribeSingle({
        eventType: "config",
        handler: (event: any) => {
            if (event?.data?.fullconfig) {
                setEmainAppLanguageFromConfig(event.data.fullconfig);
            }
            makeAndSetAppMenu();
        },
    });
    waveEventSubscribeSingle({
        eventType: "workspace:update",
        handler: makeAndSetAppMenu,
    });
}

function getWebContentsByWorkspaceOrBuilderId(workspaceOrBuilderId: string): electron.WebContents {
    const ww = getTermoveWindowByWorkspaceId(workspaceOrBuilderId);
    if (ww) {
        return ww.activeTabView?.webContents;
    }

    const bw = getBuilderWindowById(workspaceOrBuilderId);
    if (bw) {
        return bw.webContents;
    }

    return null;
}

function convertMenuDefArrToMenu(
    webContents: electron.WebContents,
    menuDefArr: ElectronContextMenuItem[],
    menuState: { hasClick: boolean }
): electron.Menu {
    const menuItems: electron.MenuItem[] = [];
    for (const menuDef of menuDefArr) {
        const menuItemTemplate: electron.MenuItemConstructorOptions = {
            role: menuDef.role as any,
            label: menuDef.label,
            type: menuDef.type,
            click: () => {
                menuState.hasClick = true;
                webContents.send("contextmenu-click", menuDef.id);
            },
            checked: menuDef.checked,
            enabled: menuDef.enabled,
        };
        if (menuDef.submenu != null) {
            menuItemTemplate.submenu = convertMenuDefArrToMenu(webContents, menuDef.submenu, menuState);
        }
        const menuItem = new electron.MenuItem(menuItemTemplate);
        menuItems.push(menuItem);
    }
    return electron.Menu.buildFromTemplate(menuItems);
}

electron.ipcMain.on(
    "contextmenu-show",
    (event, workspaceOrBuilderId: string, menuDefArr: ElectronContextMenuItem[]) => {
        const webContents = getWebContentsByWorkspaceOrBuilderId(workspaceOrBuilderId);
        if (!webContents) {
            console.error("invalid window for context menu:", workspaceOrBuilderId);
            event.returnValue = true;
            return;
        }
        if (menuDefArr.length === 0) {
            webContents.send("contextmenu-click", null);
            event.returnValue = true;
            return;
        }
        fireAndForget(async () => {
            const menuState = { hasClick: false };
            const menu = convertMenuDefArrToMenu(webContents, menuDefArr, menuState);
            menu.popup({
                callback: () => {
                    if (!menuState.hasClick) {
                        webContents.send("contextmenu-click", null);
                    }
                },
            });
        });
        event.returnValue = true;
    }
);

electron.ipcMain.on("workspace-appmenu-show", (event, workspaceId: string) => {
    fireAndForget(async () => {
        const webContents = getWebContentsByWorkspaceOrBuilderId(workspaceId);
        if (!webContents) {
            console.error("invalid window for workspace app menu:", workspaceId);
            return;
        }
        const menu = await instantiateAppMenu(workspaceId);
        menu.popup();
    });
    event.returnValue = true;
});

electron.ipcMain.on("builder-appmenu-show", (event, builderId: string) => {
    fireAndForget(async () => {
        const webContents = getWebContentsByWorkspaceOrBuilderId(builderId);
        if (!webContents) {
            console.error("invalid window for builder app menu:", builderId);
            return;
        }
        const menu = await instantiateAppMenu(builderId);
        menu.popup();
    });
    event.returnValue = true;
});

function makeDockTaskbar() {
    updateDockMenu(isEmainChinese());
}

export { initMenuEventSubscriptions, makeDockTaskbar };
