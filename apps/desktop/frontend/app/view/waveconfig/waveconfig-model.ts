// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { BlockNodeModel } from "@/app/block/blocktypes";
import { bumpFilesRefreshVersion } from "@/app/store/files-refresh";
import { globalStore } from "@/app/store/jotaiStore";
import type { TabModel } from "@/app/store/tab-model";
import { uiText, uiTextForGetter } from "@/app/store/ui-language";
import { makeORef } from "@/app/store/wos";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import type { TermoveConfigEnv } from "@/app/view/waveconfig/waveconfigenv";
import { base64ToString, stringToBase64 } from "@/util/util";
import { atom, type Atom, type PrimitiveAtom, type WritableAtom } from "jotai";
import type * as MonacoTypes from "monaco-editor";
import * as React from "react";

const SecretsContent = React.lazy(() =>
    import("@/app/view/waveconfig/secretscontent").then((m) => ({ default: m.SecretsContent }))
);
const GeneralSettings = React.lazy(() =>
    import("./generalsettings").then((m) => ({ default: m.GeneralSettings }))
);
const ConnectionsVisualContent = React.lazy(() =>
    import("./connectionsvisual").then((m) => ({ default: m.ConnectionsVisualContent }))
);
const TermoveAIVisualContent = React.lazy(() =>
    import("./waveaivisual").then((m) => ({ default: m.TermoveAIVisualContent }))
);
const TermoveConfigView = React.lazy(() =>
    import("@/app/view/waveconfig/waveconfig").then((m) => ({ default: m.TermoveConfigView }))
) as unknown as ViewComponent;

export type BilingualMessage = { en: string; zh: string };
type ValidationResult = { success: true } | { error: string; bilingual?: BilingualMessage };
type ConfigValidator = (parsed: any) => ValidationResult;

function makeBilingualValidationError(en: string, zh: string): ValidationResult {
    return {
        error: uiText(en, zh),
        bilingual: { en, zh },
    };
}

function computeLineColFromPosition(rawContent: string, position: number): { line: number; column: number; pos: number } {
    const clamped = Math.max(0, Math.min(position, rawContent.length));
    let line = 1;
    let column = 1;
    for (let i = 0; i < clamped; i++) {
        const ch = rawContent[i];
        if (ch === "\n") {
            line += 1;
            column = 1;
        } else if (ch !== "\r") {
            column += 1;
        }
    }
    return { line, column, pos: clamped };
}

function computePositionFromLineCol(rawContent: string, targetLine: number, targetCol: number): number {
    let line = 1;
    let col = 1;
    for (let i = 0; i < rawContent.length; i++) {
        if (line === targetLine && col === targetCol) {
            return i;
        }
        const ch = rawContent[i];
        if (ch === "\n") {
            line += 1;
            col = 1;
        } else if (ch !== "\r") {
            col += 1;
        }
    }
    return rawContent.length;
}

function describeJsonChar(ch: string | undefined): { en: string; zh: string } {
    if (!ch) {
        return { en: "end of input", zh: "文件末尾" };
    }
    switch (ch) {
        case "}":
            return { en: 'closing brace "}"', zh: "右花括号“}”" };
        case "{":
            return { en: 'opening brace "{"', zh: "左花括号“{”" };
        case "]":
            return { en: 'closing bracket "]"', zh: "右方括号“]”" };
        case "[":
            return { en: 'opening bracket "["', zh: "左方括号“[”" };
        case ",":
            return { en: 'comma ","', zh: "逗号“,”" };
        case ":":
            return { en: 'colon ":"', zh: "冒号“:”" };
        case '"':
            return { en: 'double quote "\\""', zh: "双引号" };
        default: {
            const printable = ch.charCodeAt(0) >= 0x20 ? ch : `0x${ch.charCodeAt(0).toString(16)}`;
            return { en: `"${printable}"`, zh: `字符“${printable}”` };
        }
    }
}

export function formatJsonSyntaxError(rawContent: string, err: unknown): BilingualMessage {
    const rawMsg = err instanceof Error ? err.message : String(err ?? "");
    const posMatch = rawMsg.match(/at position (\d+)/i);
    const lineColMatch = rawMsg.match(/line (\d+)\s+column (\d+)/i);

    let pos: number | null = posMatch ? Number(posMatch[1]) : null;
    let line: number | null = lineColMatch ? Number(lineColMatch[1]) : null;
    let column: number | null = lineColMatch ? Number(lineColMatch[2]) : null;

    if (pos != null && Number.isFinite(pos)) {
        const computed = computeLineColFromPosition(rawContent, pos);
        if (line == null || !Number.isFinite(line)) {
            line = computed.line;
        }
        if (column == null || !Number.isFinite(column)) {
            column = computed.column;
        }
        pos = computed.pos;
    } else if (line != null && column != null && Number.isFinite(line) && Number.isFinite(column)) {
        pos = computePositionFromLineCol(rawContent, line, column);
    } else {
        const endLoc = computeLineColFromPosition(rawContent, rawContent.length);
        pos = endLoc.pos;
        line = endLoc.line;
        column = endLoc.column;
    }

    const chAtPos = pos >= 0 && pos < rawContent.length ? rawContent[pos] : undefined;
    const tokenMatch = rawMsg.match(/Unexpected token ['"]?(.+?)['"]?(?:,|\s+in JSON|$)/i);
    const tokenChar = chAtPos ?? (tokenMatch?.[1]?.length === 1 ? tokenMatch[1] : undefined);
    const charDesc = describeJsonChar(tokenChar);
    const locEn = `(line ${line}, column ${column}, position ${pos})`;
    const locZh = `（第 ${line} 行，第 ${column} 列，字符位置 ${pos}）`;
    const lower = rawMsg.toLowerCase();

    if (lower.includes("unexpected non-whitespace character after json")) {
        return {
            en: `Invalid JSON: unexpected trailing ${charDesc.en} after top-level value ${locEn}`,
            zh: `JSON 格式无效：顶层内容结束后存在多余的${charDesc.zh}${locZh}`,
        };
    }
    if (lower.includes("expected double-quoted property name")) {
        return {
            en: `Invalid JSON: expected double-quoted property name; check for a trailing comma or unquoted key ${locEn}`,
            zh: `JSON 格式无效：此处应为双引号包裹的属性名，请检查是否有多余逗号或未加引号的键名${locZh}`,
        };
    }
    if (lower.includes("expected ',' or '}'") || lower.includes('expected "," or "}"')) {
        return {
            en: `Invalid JSON: expected comma "," or closing brace "}" after property value ${locEn}`,
            zh: `JSON 格式无效：属性值后缺少逗号“,”或右花括号“}”${locZh}`,
        };
    }
    if (lower.includes("expected ',' or ']'") || lower.includes('expected "," or "]"')) {
        return {
            en: `Invalid JSON: expected comma "," or closing bracket "]" after array element ${locEn}`,
            zh: `JSON 格式无效：数组元素后缺少逗号“,”或右方括号“]”${locZh}`,
        };
    }
    if (lower.includes("expected ':' after property name") || lower.includes('expected ":" after property name')) {
        return {
            en: `Invalid JSON: expected colon ":" after property name ${locEn}`,
            zh: `JSON 格式无效：属性名后缺少冒号“:”${locZh}`,
        };
    }
    if (
        lower.includes("unterminated string") ||
        lower.includes("bad control character") ||
        lower.includes("bad escaped character") ||
        lower.includes("bad unicode escape")
    ) {
        return {
            en: `Invalid JSON: unterminated string or invalid escape sequence ${locEn}`,
            zh: `JSON 格式无效：字符串未闭合或包含无效转义字符${locZh}`,
        };
    }
    if (lower.includes("unexpected end of json input") || lower.includes("unexpected end of data")) {
        return {
            en: `Invalid JSON: unexpected end of JSON input; check for unclosed braces or quotes ${locEn}`,
            zh: `JSON 格式无效：内容未完整闭合，意外到达文件末尾，请检查未闭合的括号或引号${locZh}`,
        };
    }
    if (
        lower.includes("no number after minus sign") ||
        lower.includes("exponent part is missing a number") ||
        lower.includes("unexpected number")
    ) {
        return {
            en: `Invalid JSON: malformed numeric value ${locEn}`,
            zh: `JSON 格式无效：数字格式不正确${locZh}`,
        };
    }
    return {
        en: `Invalid JSON: unexpected ${charDesc.en} ${locEn}`,
        zh: `JSON 格式无效：遇到无法解析的${charDesc.zh}${locZh}`,
    };
}

export function localizeBackendConfigError(rawErr: string, isChinese: boolean): string {
    const trimmed = (rawErr ?? "").trim();
    if (!trimmed || !isChinese) {
        return trimmed;
    }
    const afterTopMatch = trimmed.match(/invalid character '(.+?)' after top-level value/i);
    if (afterTopMatch) {
        return `顶层内容结束后存在多余的${describeJsonChar(afterTopMatch[1]).zh}`;
    }
    const keyMatch = trimmed.match(/invalid character '(.+?)' looking for beginning of object key string/i);
    if (keyMatch) {
        return `对象属性名位置遇到无效的${describeJsonChar(keyMatch[1]).zh}，请检查多余逗号或引号`;
    }
    const valMatch = trimmed.match(/invalid character '(.+?)' looking for beginning of value/i);
    if (valMatch) {
        return `属性值位置遇到无效的${describeJsonChar(valMatch[1]).zh}`;
    }
    const afterPropMatch = trimmed.match(/invalid character '(.+?)' after object key:value pair/i);
    if (afterPropMatch) {
        return `对象键值对后缺少逗号或右花括号，遇到${describeJsonChar(afterPropMatch[1]).zh}`;
    }
    if (/unexpected end of json input/i.test(trimmed)) {
        return "JSON 内容未完整闭合，意外到达文件末尾";
    }
    if (/cannot unmarshal array/i.test(trimmed)) {
        return "JSON 顶层必须是对象（{ ... }），不能是数组";
    }
    if (/[\u4e00-\u9fff]/.test(trimmed) && !/[A-Za-z]{4,}/.test(trimmed)) {
        return trimmed;
    }
    return "配置文件 JSON 语法或字段类型无效，请在原始 JSON 视图中检查并保存";
}

export type ConfigFile = {
    name: string;
    nameZh?: string;
    path: string;
    language?: string;
    deprecated?: boolean;
    description?: string;
    descriptionZh?: string;
    keywords?: string[];
    exampleTemplate?: string;
    docsUrl?: string;
    validator?: ConfigValidator;
    isSecrets?: boolean;
    hasJsonView?: boolean;
    visualComponent?: React.ComponentType<{ model: TermoveConfigViewModel }>;
};

export const SecretNameRegex = /^[A-Za-z][A-Za-z0-9_]*$/;

function validateAiJson(parsed: any): ValidationResult {
    const keys = Object.keys(parsed);
    for (const key of keys) {
        if (!key.startsWith("ai@")) {
            return makeBilingualValidationError(
                `Invalid key "${key}": all top-level keys must start with "ai@"`,
                `无效键名“${key}”：顶层键名必须以“ai@”开头`
            );
        }
    }
    return { success: true };
}

function validateTermoveAiJson(parsed: any): ValidationResult {
    const keys = Object.keys(parsed);
    const keyPattern = /^[a-zA-Z0-9_@.-]+$/;
    for (const key of keys) {
        if (!keyPattern.test(key)) {
            return makeBilingualValidationError(
                `Invalid key "${key}": keys must only contain letters, numbers, underscores, @, dots, and hyphens`,
                `无效键名“${key}”：键名只能包含字母、数字、下划线、@、点号和连字符`
            );
        }
    }
    return { success: true };
}

export function validateConnectionsJson(parsed: any): ValidationResult {
    for (const [key, value] of Object.entries(parsed)) {
        if (!key.trim()) {
            return makeBilingualValidationError("Connection key cannot be empty.", "连接标识不能为空。");
        }
        if (value == null || typeof value !== "object" || Array.isArray(value)) {
            return makeBilingualValidationError(
                `Invalid configuration for "${key}": each connection entry must be a JSON object.`,
                `连接“${key}”配置无效：每个主机条目必须是 JSON 对象。`
            );
        }
        const entry = value as Record<string, unknown>;
        if (entry["ssh:port"] !== undefined && entry["ssh:port"] !== null) {
            if (typeof entry["ssh:port"] !== "string") {
                return makeBilingualValidationError(
                    `Invalid "ssh:port" in "${key}": port must be a string (for example "22").`,
                    `连接“${key}”中的 ssh:port 格式无效：端口号必须为字符串（例如 "22"）。`
                );
            }
            const trimmedPort = entry["ssh:port"].trim();
            if (trimmedPort !== "") {
                const portNum = Number(trimmedPort);
                if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
                    return makeBilingualValidationError(
                        `Invalid "ssh:port" in "${key}": port must be between 1 and 65535.`,
                        `连接“${key}”中的 ssh:port 超出范围：端口必须在 1 到 65535 之间。`
                    );
                }
            }
        }
        for (const listField of ["ssh:identityfile", "ssh:proxyjump"] as const) {
            if (entry[listField] !== undefined && entry[listField] !== null) {
                if (!Array.isArray(entry[listField]) || !(entry[listField] as unknown[]).every((v) => typeof v === "string")) {
                    return makeBilingualValidationError(
                        `Invalid "${listField}" in "${key}": expected an array of strings.`,
                        `连接“${key}”中的 ${listField} 格式无效：必须为字符串数组。`
                    );
                }
            }
        }
    }
    return { success: true };
}

function makeConfigFiles(isWindows: boolean): ConfigFile[] {
    return [
        {
            name: "General",
            nameZh: "通用设置",
            visualComponent: GeneralSettings,
            path: "settings.json",
            language: "json",
            description: "Theme, font, shortcuts, safety & privacy",
            descriptionZh: "主题、字体、快捷键、防误关与隐私",
            keywords: [
                "theme",
                "dark",
                "light",
                "system",
                "font",
                "fontsize",
                "fontfamily",
                "cursor",
                "shortcut",
                "alt",
                "ctrl",
                "keybinding",
                "language",
                "chinese",
                "english",
                "tab",
                "tabbar",
                "close",
                "protect",
                "quit",
                "clipboard",
                "osc52",
                "privacy",
                "telemetry",
                "usage statistics",
                "发送使用统计",
                "history",
                "persist",
                "output",
                "update",
                "autoupdate",
                "hidden",
                "statusbar",
                "主题",
                "深色",
                "浅色",
                "配色",
                "字体",
                "字号",
                "光标",
                "快捷键",
                "语言",
                "标签",
                "关闭",
                "防误关",
                "退出",
                "剪贴板",
                "隐私",
                "历史",
                "落盘",
                "更新",
                "隐藏文件",
                "状态栏",
            ],
            docsUrl: "https://github.com/NanmingTech/Termove/blob/main/apps/desktop/docs/docs/config.mdx",
            hasJsonView: true,
        },
        {
            name: "Connections",
            nameZh: "连接",
            path: "connections.json",
            language: "json",
            docsUrl: "https://github.com/NanmingTech/Termove/blob/main/apps/desktop/docs/docs/connections.mdx",
            description: isWindows ? "SSH hosts and WSL distros" : "SSH hosts",
            descriptionZh: isWindows ? "SSH 主机与 WSL 发行版" : "SSH 主机",
            keywords: ["ssh", "host", "wsl", "proxy", "jump", "relay", "port", "identity", "主机", "跳板", "中继", "端口"],
            validator: validateConnectionsJson,
            hasJsonView: true,
            visualComponent: ConnectionsVisualContent,
        },
        {
            name: "Sidebar Widgets",
            nameZh: "侧边栏组件",
            path: "widgets.json",
            language: "json",
            description: "Customize sidebar icons & launchers",
            descriptionZh: "自定义右侧边栏图标与快捷入口",
            keywords: ["widget", "sidebar", "launcher", "icon", "custom", "侧边栏", "图标", "组件"],
            exampleTemplate: JSON.stringify(
                {
                    "custom@docs": {
                        icon: "book",
                        label: "Docs",
                        "display:order": 10,
                        blockdef: {
                            meta: {
                                view: "help",
                            },
                        },
                    },
                },
                null,
                2
            ),
            docsUrl: "https://github.com/NanmingTech/Termove/blob/main/apps/desktop/docs/docs/customwidgets.mdx",
            hasJsonView: true,
        },
        {
            name: "Termove AI Modes",
            nameZh: "个人 AI 模型",
            path: "waveai.json",
            language: "json",
            description: "Local models and BYOK",
            descriptionZh: "本地模型与自带密钥",
            keywords: ["ai", "codex", "openai", "claude", "ollama", "model", "apikey", "byok", "模型", "密钥"],
            docsUrl: "https://github.com/NanmingTech/Termove/blob/main/apps/desktop/docs/docs/waveai-modes.mdx",
            validator: validateTermoveAiJson,
            hasJsonView: true,
            visualComponent: TermoveAIVisualContent,
        },
        {
            name: "Tab Backgrounds",
            nameZh: "标签页背景",
            path: "backgrounds.json",
            language: "json",
            description: "Custom tab colors & gradients",
            descriptionZh: "自定义标签背景色与渐变",
            keywords: ["background", "bg", "theme", "color", "gradient", "wallpaper", "背景", "颜色", "主题"],
            exampleTemplate: JSON.stringify(
                {
                    "bg@slate": {
                        "display:name": "Soft Slate",
                        "display:order": 1,
                        "bg:*": true,
                        bg: "linear-gradient(135deg, rgba(30, 41, 59, 0.7), rgba(15, 23, 42, 0.9))",
                        "bg:opacity": 0.45,
                    },
                },
                null,
                2
            ),
            docsUrl: "https://github.com/NanmingTech/Termove/blob/main/apps/desktop/docs/docs/tab-backgrounds.mdx",
            hasJsonView: true,
        },
        {
            name: "Secrets",
            nameZh: "凭据",
            path: "secrets",
            description: "Encrypted API keys & relay tokens",
            descriptionZh: "加密保存的 API Key 与中继凭据",
            keywords: ["secret", "token", "password", "key", "keyring", "credential", "凭据", "密钥", "令牌"],
            isSecrets: true,
            hasJsonView: false,
            visualComponent: SecretsContent,
        },
    ];
}

const deprecatedConfigFiles: ConfigFile[] = [
    {
        name: "Presets",
        nameZh: "预设",
        path: "presets.json",
        language: "json",
        deprecated: true,
        hasJsonView: true,
    },
    {
        name: "AI Presets",
        nameZh: "AI 预设",
        path: "presets/ai.json",
        language: "json",
        deprecated: true,
        docsUrl: "https://github.com/NanmingTech/Termove/blob/main/apps/desktop/docs/docs/ai-presets.mdx",
        validator: validateAiJson,
        hasJsonView: true,
    },
];

export class TermoveConfigViewModel implements ViewModel {
    blockId: string;
    viewType = "waveconfig";
    viewIcon = atom("gear");
    viewName = atom((get) => uiTextForGetter(get, "Settings", "设置"));
    viewComponent = TermoveConfigView;
    noPadding = atom(true);
    nodeModel: BlockNodeModel;
    tabModel: TabModel;
    env: TermoveConfigEnv;

    selectedFileAtom: PrimitiveAtom<ConfigFile>;
    fileContentAtom: PrimitiveAtom<string>;
    originalContentAtom: PrimitiveAtom<string>;
    hasEditedAtom: PrimitiveAtom<boolean>;
    isLoadingAtom: PrimitiveAtom<boolean>;
    isSavingAtom: PrimitiveAtom<boolean>;
    private errorMessageRawAtom: PrimitiveAtom<BilingualMessage | string | null>;
    private validationErrorRawAtom: PrimitiveAtom<BilingualMessage | string | null>;
    errorMessageAtom: WritableAtom<string | null, [BilingualMessage | string | null], void>;
    validationErrorAtom: WritableAtom<string | null, [BilingualMessage | string | null], void>;
    isMenuOpenAtom: PrimitiveAtom<boolean>;
    presetsJsonExistsAtom: PrimitiveAtom<boolean>;
    activeTabAtom: PrimitiveAtom<"visual" | "json">;
    configErrorFilesAtom: Atom<Set<string>>;
    configDir: string;
    saveShortcut: string;
    editorRef: React.RefObject<MonacoTypes.editor.IStandaloneCodeEditor>;

    secretNamesAtom: PrimitiveAtom<string[]>;
    selectedSecretAtom: PrimitiveAtom<string | null>;
    secretValueAtom: PrimitiveAtom<string>;
    secretShownAtom: PrimitiveAtom<boolean>;
    isAddingNewAtom: PrimitiveAtom<boolean>;
    newSecretNameAtom: PrimitiveAtom<string>;
    newSecretValueAtom: PrimitiveAtom<string>;
    storageBackendErrorAtom: PrimitiveAtom<string | null>;
    secretValueRef: HTMLTextAreaElement | null = null;

    constructor({ blockId, nodeModel, tabModel, waveEnv }: ViewModelInitType) {
        this.blockId = blockId;
        this.nodeModel = nodeModel;
        this.tabModel = tabModel;
        this.env = waveEnv as TermoveConfigEnv;
        this.configDir = this.env.electron.getConfigDir();
        const platform = this.env.electron.getPlatform();
        this.saveShortcut = platform === "darwin" ? "Cmd+S" : "Ctrl+S";

        this.selectedFileAtom = atom(null) as PrimitiveAtom<ConfigFile>;
        this.fileContentAtom = atom("");
        this.originalContentAtom = atom("");
        this.hasEditedAtom = atom(false);
        this.isLoadingAtom = atom(false);
        this.isSavingAtom = atom(false);
        this.errorMessageRawAtom = atom(null) as PrimitiveAtom<BilingualMessage | string | null>;
        this.validationErrorRawAtom = atom(null) as PrimitiveAtom<BilingualMessage | string | null>;
        this.errorMessageAtom = atom(
            (get) => {
                const raw = get(this.errorMessageRawAtom);
                if (raw == null) {
                    return null;
                }
                return typeof raw === "string" ? raw : uiTextForGetter(get, raw.en, raw.zh);
            },
            (_get, set, val: BilingualMessage | string | null) => {
                set(this.errorMessageRawAtom, val);
            }
        );
        this.validationErrorAtom = atom(
            (get) => {
                const raw = get(this.validationErrorRawAtom);
                if (raw == null) {
                    return null;
                }
                return typeof raw === "string" ? raw : uiTextForGetter(get, raw.en, raw.zh);
            },
            (_get, set, val: BilingualMessage | string | null) => {
                set(this.validationErrorRawAtom, val);
            }
        );
        this.isMenuOpenAtom = atom(false);
        this.presetsJsonExistsAtom = atom(false);
        this.activeTabAtom = atom<"visual" | "json">("visual");
        this.configErrorFilesAtom = atom((get) => {
            const fullConfig = get(this.env.atoms.fullConfigAtom);
            const errorSet = new Set<string>();
            for (const cerr of fullConfig?.configerrors ?? []) {
                errorSet.add(cerr.file);
            }
            return errorSet;
        });
        this.editorRef = React.createRef();

        this.secretNamesAtom = atom<string[]>([]);
        this.selectedSecretAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;
        this.secretValueAtom = atom<string>("");
        this.secretShownAtom = atom<boolean>(false);
        this.isAddingNewAtom = atom<boolean>(false);
        this.newSecretNameAtom = atom<string>("");
        this.newSecretValueAtom = atom<string>("");
        this.storageBackendErrorAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

        this.checkPresetsJsonExists();
        this.initialize();
    }

    async checkPresetsJsonExists() {
        try {
            const fullPath = `${this.configDir}/presets.json`;
            const fileInfo = await this.env.rpc.FileInfoCommand(TabRpcClient, {
                info: { path: fullPath },
            });
            if (!fileInfo.notfound) {
                globalStore.set(this.presetsJsonExistsAtom, true);
            }
        } catch {
            // File doesn't exist
        }
    }

    initialize() {
        const selectedFile = globalStore.get(this.selectedFileAtom);
        if (!selectedFile) {
            const metaFileAtom = this.env.getBlockMetaKeyAtom(this.blockId, "file");
            const savedFilePath = globalStore.get(metaFileAtom);
            const configFiles = this.getConfigFiles();
            const deprecatedConfigFiles = this.getDeprecatedConfigFiles();

            let fileToLoad: ConfigFile | null = null;
            if (savedFilePath) {
                fileToLoad =
                    configFiles.find((f) => f.path === savedFilePath) ||
                    deprecatedConfigFiles.find((f) => f.path === savedFilePath) ||
                    null;
            }

            if (!fileToLoad) {
                fileToLoad = configFiles[0];
            }

            if (fileToLoad) {
                this.loadFile(fileToLoad);
            }
        }
    }

    getConfigFiles(): ConfigFile[] {
        return makeConfigFiles(this.env.isWindows());
    }

    getDeprecatedConfigFiles(): ConfigFile[] {
        const presetsJsonExists = globalStore.get(this.presetsJsonExistsAtom);
        return deprecatedConfigFiles.filter((f) => {
            if (f.path === "presets.json") {
                return presetsJsonExists;
            }
            return true;
        });
    }

    hasChanges(): boolean {
        return globalStore.get(this.hasEditedAtom) || !!(globalStore.get(this.selectedSecretAtom) && globalStore.get(this.secretEdited)) || (globalStore.get(this.isAddingNewAtom) && !!(globalStore.get(this.newSecretNameAtom) || globalStore.get(this.newSecretValueAtom)));
    }

    hasUnsavedEdits() { return this.hasChanges() || globalStore.get(this.isSavingAtom); }

    confirmDiscardChanges(): boolean {
        if (globalStore.get(this.isSavingAtom)) return false;
        if (!this.hasChanges()) {
            return true;
        }
        return window.confirm(uiText("You have unsaved changes. Discard and continue?", "放弃未保存的更改并继续？"));
    }

    discardChanges() {
        const originalContent = globalStore.get(this.originalContentAtom);
        globalStore.set(this.fileContentAtom, originalContent);
        globalStore.set(this.hasEditedAtom, false);
        globalStore.set(this.validationErrorAtom, null);
        globalStore.set(this.errorMessageAtom, null);
    }

    markAsEdited() {
        globalStore.set(this.hasEditedAtom, true);
    }

    private fileRequest = 0;

    async loadFile(file: ConfigFile) {
        const request = ++this.fileRequest;
        this.closeSecretView();
        this.cancelAddingSecret();
        globalStore.set(this.isLoadingAtom, true);
        globalStore.set(this.errorMessageAtom, null);
        globalStore.set(this.hasEditedAtom, false);

        if (file.isSecrets) {
            globalStore.set(this.selectedFileAtom, file);
            this.env.rpc.SetMetaCommand(TabRpcClient, {
                oref: makeORef("block", this.blockId),
                meta: { file: file.path },
            });
            globalStore.set(this.isLoadingAtom, false);
            this.checkStorageBackend();
            this.refreshSecrets();
            return;
        }

        try {
            const fullPath = `${this.configDir}/${file.path}`;
            const fileData = await this.env.rpc.FileReadCommand(TabRpcClient, {
                info: { path: fullPath },
            });
            if (request !== this.fileRequest) return;
            const content = fileData?.data64 ? base64ToString(fileData.data64) : "";
            globalStore.set(this.originalContentAtom, content);
            if (content.trim() === "") {
                globalStore.set(this.fileContentAtom, "{\n\n}");
            } else {
                globalStore.set(this.fileContentAtom, content);
            }
            globalStore.set(this.selectedFileAtom, file);
            this.env.rpc.SetMetaCommand(TabRpcClient, {
                oref: makeORef("block", this.blockId),
                meta: { file: file.path },
            });
        } catch (err) {
            if (request !== this.fileRequest) return;
            globalStore.set(
                this.errorMessageAtom,
                uiText(
                    `Failed to load ${file.name}: ${err.message || String(err)}`,
                    `加载 ${file.nameZh ?? file.name} 失败：${err.message || String(err)}`
                )
            );
            globalStore.set(this.fileContentAtom, "");
            globalStore.set(this.originalContentAtom, "");
        } finally {
            if (request === this.fileRequest) globalStore.set(this.isLoadingAtom, false);
        }
    }

    async saveFile() {
        if (globalStore.get(this.isSavingAtom)) return;
        const selectedFile = globalStore.get(this.selectedFileAtom);
        if (!selectedFile) return;

        const fileContent = globalStore.get(this.fileContentAtom);

        if (fileContent.trim() === "") {
            globalStore.set(this.isSavingAtom, true);
            globalStore.set(this.errorMessageAtom, null);
            globalStore.set(this.validationErrorAtom, null);

            try {
                const fullPath = `${this.configDir}/${selectedFile.path}`;
                await this.env.rpc.FileWriteCommand(TabRpcClient, {
                    info: { path: fullPath },
                    data64: stringToBase64(""),
                });
                globalStore.set(this.originalContentAtom, "");
                if (globalStore.get(this.fileContentAtom) === fileContent) {
                    globalStore.set(this.fileContentAtom, "");
                    globalStore.set(this.hasEditedAtom, false);
                }
                bumpFilesRefreshVersion();
            } catch (err) {
                globalStore.set(
                    this.errorMessageAtom,
                    uiText(
                        `Failed to save ${selectedFile.name}: ${err.message || String(err)}`,
                        `保存 ${selectedFile.nameZh ?? selectedFile.name} 失败：${err.message || String(err)}`
                    )
                );
            } finally {
                globalStore.set(this.isSavingAtom, false);
            }
            return;
        }

        try {
            const parsed = JSON.parse(fileContent);

            if (typeof parsed !== "object" || parsed == null || Array.isArray(parsed)) {
                globalStore.set(this.validationErrorAtom, {
                    en: "JSON top-level value must be an object ({ ... }), not an array, primitive, or null",
                    zh: "JSON 顶层必须是对象（{ ... }），不能是数组、基本类型或空值",
                });
                return;
            }

            if (selectedFile.validator) {
                const validationResult = selectedFile.validator(parsed);
                if ("error" in validationResult) {
                    globalStore.set(
                        this.validationErrorAtom,
                        validationResult.bilingual ?? validationResult.error
                    );
                    return;
                }
            }

            const formatted = JSON.stringify(parsed, null, 2);

            globalStore.set(this.isSavingAtom, true);
            globalStore.set(this.errorMessageAtom, null);
            globalStore.set(this.validationErrorAtom, null);

            try {
                const fullPath = `${this.configDir}/${selectedFile.path}`;
                await this.env.rpc.FileWriteCommand(TabRpcClient, {
                    info: { path: fullPath },
                    data64: stringToBase64(formatted),
                });
                globalStore.set(this.originalContentAtom, formatted);
                if (globalStore.get(this.fileContentAtom) === fileContent) {
                    globalStore.set(this.fileContentAtom, formatted);
                    globalStore.set(this.hasEditedAtom, false);
                }
                bumpFilesRefreshVersion();
            } catch (err) {
                globalStore.set(
                    this.errorMessageAtom,
                    uiText(
                        `Failed to save ${selectedFile.name}: ${err.message || String(err)}`,
                        `保存 ${selectedFile.nameZh ?? selectedFile.name} 失败：${err.message || String(err)}`
                    )
                );
            } finally {
                globalStore.set(this.isSavingAtom, false);
            }
        } catch (err) {
            globalStore.set(this.validationErrorAtom, formatJsonSyntaxError(fileContent, err));
        }
    }

    clearError() {
        globalStore.set(this.errorMessageAtom, null);
    }

    clearValidationError() {
        globalStore.set(this.validationErrorAtom, null);
    }

    async checkStorageBackend() {
        try {
            const backend = await this.env.rpc.GetSecretsLinuxStorageBackendCommand(TabRpcClient);
            if (backend === "basic_text" || backend === "unknown") {
                globalStore.set(
                    this.storageBackendErrorAtom,
                    uiText(
                        "No appropriate secret manager found. Cannot manage secrets securely.",
                        "未检测到可用的系统密钥环，无法安全管理凭据。"
                    )
                );
            } else {
                globalStore.set(this.storageBackendErrorAtom, null);
            }
        } catch (error) {
            globalStore.set(
                this.storageBackendErrorAtom,
                uiText(`Error checking storage backend: ${error.message}`, `检查凭据存储服务失败：${error.message}`)
            );
        }
    }

    async refreshSecrets() {
        globalStore.set(this.isLoadingAtom, true);
        globalStore.set(this.errorMessageAtom, null);

        try {
            const names = await this.env.rpc.GetSecretsNamesCommand(TabRpcClient);
            globalStore.set(this.secretNamesAtom, names || []);
        } catch (error) {
            globalStore.set(
                this.errorMessageAtom,
                uiText(`Failed to load secrets: ${error.message}`, `加载凭据列表失败：${error.message}`)
            );
        } finally {
            globalStore.set(this.isLoadingAtom, false);
        }
    }

    secretEdited = atom(false);

    async viewSecret(name: string) {
        globalStore.set(this.secretEdited, false);
        globalStore.set(this.errorMessageAtom, null);
        globalStore.set(this.selectedSecretAtom, name);
        globalStore.set(this.secretShownAtom, false);
        globalStore.set(this.secretValueAtom, "");
    }

    closeSecretView() {
        globalStore.set(this.secretEdited, false);
        globalStore.set(this.secretShownAtom, false);
        globalStore.set(this.selectedSecretAtom, null);
        globalStore.set(this.secretValueAtom, "");
        globalStore.set(this.errorMessageAtom, null);
    }

    async showSecret() {
        const selectedSecret = globalStore.get(this.selectedSecretAtom);
        if (!selectedSecret) {
            return;
        }

        globalStore.set(this.isLoadingAtom, true);
        globalStore.set(this.errorMessageAtom, null);

        try {
            const secrets = await this.env.rpc.GetSecretsCommand(TabRpcClient, [selectedSecret]);
            const value = secrets[selectedSecret];
            if (globalStore.get(this.selectedSecretAtom) !== selectedSecret) return;
            if (value !== undefined) {
                globalStore.set(this.secretValueAtom, value);
                globalStore.set(this.secretShownAtom, true);
            } else {
                globalStore.set(
                    this.errorMessageAtom,
                    uiText(`Secret not found: ${selectedSecret}`, `未找到凭据：${selectedSecret}`)
                );
            }
        } catch (error) {
            globalStore.set(
                this.errorMessageAtom,
                uiText(`Failed to load secret: ${error.message}`, `读取凭据失败：${error.message}`)
            );
        } finally {
            globalStore.set(this.isLoadingAtom, false);
        }
    }

    async saveSecret() {
        const selectedSecret = globalStore.get(this.selectedSecretAtom);
        const secretValue = globalStore.get(this.secretValueAtom);

        if (!selectedSecret || !secretValue || !globalStore.get(this.secretEdited) || globalStore.get(this.isLoadingAtom)) {
            return;
        }

        globalStore.set(this.isLoadingAtom, true);
        globalStore.set(this.errorMessageAtom, null);

        try {
            await this.env.rpc.SetSecretsCommand(TabRpcClient, { [selectedSecret]: secretValue });
            this.env.rpc.RecordTEventCommand(
                TabRpcClient,
                {
                    event: "action:other",
                    props: {
                        "action:type": "waveconfig:savesecret",
                    },
                },
                { noresponse: true }
            );
            this.closeSecretView();
        } catch (error) {
            globalStore.set(
                this.errorMessageAtom,
                uiText(`Failed to save secret: ${error.message}`, `保存凭据失败：${error.message}`)
            );
        } finally {
            globalStore.set(this.isLoadingAtom, false);
        }
    }

    async deleteSecret() {
        const selectedSecret = globalStore.get(this.selectedSecretAtom);

        if (!selectedSecret || !window.confirm(uiText(`Permanently delete the credential ${selectedSecret} from this device?`, `从这台设备永久删除凭据 ${selectedSecret}？`))) {
            return;
        }

        globalStore.set(this.isLoadingAtom, true);
        globalStore.set(this.errorMessageAtom, null);

        try {
            await this.env.rpc.SetSecretsCommand(TabRpcClient, { [selectedSecret]: null });
            this.closeSecretView();
            await this.refreshSecrets();
        } catch (error) {
            globalStore.set(
                this.errorMessageAtom,
                uiText(`Failed to delete secret: ${error.message}`, `删除凭据失败：${error.message}`)
            );
        } finally {
            globalStore.set(this.isLoadingAtom, false);
        }
    }

    startAddingSecret() {
        globalStore.set(this.isAddingNewAtom, true);
        globalStore.set(this.newSecretNameAtom, "");
        globalStore.set(this.newSecretValueAtom, "");
        globalStore.set(this.errorMessageAtom, null);
    }

    cancelAddingSecret() {
        globalStore.set(this.isAddingNewAtom, false);
        globalStore.set(this.newSecretNameAtom, "");
        globalStore.set(this.newSecretValueAtom, "");
        globalStore.set(this.errorMessageAtom, null);
    }

    async addNewSecret() {
        const name = globalStore.get(this.newSecretNameAtom).trim();
        const value = globalStore.get(this.newSecretValueAtom);

        if (!name) {
            globalStore.set(this.errorMessageAtom, uiText("Secret name cannot be empty", "凭据名称不能为空"));
            return;
        }

        if (!value) {
            globalStore.set(
                this.errorMessageAtom,
                uiText("Enter a credential value before saving.", "请先输入凭据内容再保存。")
            );
            return;
        }

        if (!SecretNameRegex.test(name)) {
            globalStore.set(
                this.errorMessageAtom,
                uiText(
                    "Invalid secret name: must start with a letter and contain only letters, numbers, and underscores",
                    "凭据名称无效：必须以字母开头，且只能包含字母、数字和下划线"
                )
            );
            return;
        }

        const existingNames = globalStore.get(this.secretNamesAtom);
        if (existingNames.includes(name)) {
            globalStore.set(
                this.errorMessageAtom,
                uiText(`Secret "${name}" already exists`, `凭据“${name}”已存在`)
            );
            return;
        }

        globalStore.set(this.isLoadingAtom, true);
        globalStore.set(this.errorMessageAtom, null);

        try {
            await this.env.rpc.SetSecretsCommand(TabRpcClient, { [name]: value });
            this.env.rpc.RecordTEventCommand(
                TabRpcClient,
                {
                    event: "action:other",
                    props: {
                        "action:type": "waveconfig:savesecret",
                    },
                },
                { noresponse: true }
            );
            globalStore.set(this.isAddingNewAtom, false);
            globalStore.set(this.newSecretNameAtom, "");
            globalStore.set(this.newSecretValueAtom, "");
            await this.refreshSecrets();
        } catch (error) {
            globalStore.set(
                this.errorMessageAtom,
                uiText(`Failed to add secret: ${error.message}`, `添加凭据失败：${error.message}`)
            );
        } finally {
            globalStore.set(this.isLoadingAtom, false);
        }
    }

    giveFocus(): boolean {
        const selectedFile = globalStore.get(this.selectedFileAtom);
        if (selectedFile?.isSecrets && this.secretValueRef) {
            this.secretValueRef.focus();
            return true;
        }
        if (this.editorRef?.current) {
            this.editorRef.current.focus();
            return true;
        }
        return false;
    }
}
