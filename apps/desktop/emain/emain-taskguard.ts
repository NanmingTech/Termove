// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { emainText } from "./emain-i18n";

export type TaskCloseScope = "tab" | "block" | "window" | "quit";

export interface TaskClosePrompt {
    title: string;
    message: string;
    confirmButtonLabel: string;
    cancelButtonLabel: string;
    type: "warning" | "question";
    defaultId: number;
    cancelId: number;
}

export interface TaskCloseGuardInput {
    scope: TaskCloseScope;
    protectRunningTasks: boolean;
    alwaysConfirm?: boolean;
    dirty?: boolean;
    hasTransfer?: boolean;
    tasks?: RunningTaskItem[];
    statusUnknown?: boolean;
    fullConfig?: FullConfigType;
}

export interface TaskCloseGuardDecision {
    shouldPrompt: boolean;
    prompt: TaskClosePrompt | null;
}

function formatTaskLine(task: RunningTaskItem, fullConfig?: FullConfigType): string {
    const host =
        task.connection && task.connection !== "local"
            ? task.connection
            : emainText("Local", "本机", fullConfig);
    if (!task.willterminate) {
        const label =
            task.sessionname ||
            (task.sessionid ? `#${task.sessionid.slice(0, 8)}` : task.title) ||
            emainText("Persistent session", "持久会话", fullConfig);
        return emainText(
            `• [${host}] ${label} — detaches only, keeps running on host`,
            `• [${host}] ${label} — 仅断开连接，主机上的任务会继续运行`,
            fullConfig
        );
    }
    const program = (task.command ?? "").trim();
    if (program) {
        return emainText(
            `• [${host}] running: ${program}`,
            `• [${host}] 正在运行：${program}`,
            fullConfig
        );
    }
    const fallbackTitle = (task.title ?? "").trim();
    if (fallbackTitle) {
        return emainText(
            `• [${host}] active terminal (${fallbackTitle})`,
            `• [${host}] 活动终端任务（${fallbackTitle}）`,
            fullConfig
        );
    }
    return emainText(
        `• [${host}] active terminal command`,
        `• [${host}] 正在运行终端命令`,
        fullConfig
    );
}

export function buildTaskClosePrompt(
    scope: TaskCloseScope,
    tasks: RunningTaskItem[],
    opts: {
        dirty?: boolean;
        hasTransfer?: boolean;
        statusUnknown?: boolean;
        fullConfig?: FullConfigType;
    } = {}
): TaskClosePrompt {
    const { dirty = false, hasTransfer = false, statusUnknown = false, fullConfig } = opts;
    const terminating = (tasks ?? []).filter((item) => item.willterminate);
    const detaching = (tasks ?? []).filter((item) => !item.willterminate);
    const lines: string[] = [];

    if (hasTransfer) {
        lines.push(
            scope === "quit"
                ? emainText(
                      "File transfers are still in progress and will be canceled.",
                      "当前仍有正在进行的文件传输，继续操作将中止传输并清理临时文件。",
                      fullConfig
                  )
                : emainText(
                      "Active file transfers in this scope will be canceled.",
                      "当前正在进行的文件传输将会被中止。",
                      fullConfig
                  )
        );
    }
    if (dirty) {
        lines.push(
            emainText(
                "Unsaved editor changes will be discarded.",
                "包含未保存的编辑内容，关闭后将丢失。",
                fullConfig
            )
        );
    }
    if (statusUnknown) {
        lines.push(
            scope === "quit"
                ? emainText(
                      "Unable to verify whether terminal tasks are still running (the check timed out or failed). Quitting now may terminate active commands.",
                      "无法确认是否仍有终端任务在运行（状态检查超时或失败）。继续退出可能会终止正在执行的命令。",
                      fullConfig
                  )
                : emainText(
                      "Unable to verify whether terminal tasks are still running (the check timed out or failed). Closing now may terminate active commands.",
                      "无法确认是否仍有终端任务在运行（状态检查超时或失败）。继续关闭可能会终止正在执行的命令。",
                      fullConfig
                  )
        );
    }
    if (terminating.length > 0) {
        lines.push(
            scope === "quit"
                ? emainText(
                      "Ordinary terminal tasks that WILL BE TERMINATED on quit:",
                      "以下普通终端任务将会随退出而被终止：",
                      fullConfig
                  )
                : emainText(
                      "Running tasks that WILL BE TERMINATED:",
                      "关闭后以下运行中的任务将会被终止：",
                      fullConfig
                  )
        );
        for (const item of terminating.slice(0, 6)) {
            lines.push(formatTaskLine(item, fullConfig));
        }
        if (terminating.length > 6) {
            lines.push(
                emainText(
                    `• …and ${terminating.length - 6} more running task(s)`,
                    `• ……以及另外 ${terminating.length - 6} 个运行中的任务`,
                    fullConfig
                )
            );
        }
    }
    if (detaching.length > 0) {
        lines.push(
            emainText(
                "Persistent sessions (detach only — processes stay running on host):",
                "以下持久会话仅会断开本地画面（进程继续在主机运行，可在其他设备接续）：",
                fullConfig
            )
        );
        for (const item of detaching.slice(0, 4)) {
            lines.push(formatTaskLine(item, fullConfig));
        }
        if (detaching.length > 4) {
            lines.push(
                emainText(
                    `• …and ${detaching.length - 4} more persistent session(s)`,
                    `• ……以及另外 ${detaching.length - 4} 个持久会话`,
                    fullConfig
                )
            );
        }
    }
    if ((scope === "quit" || scope === "window") && terminating.length > 0) {
        lines.push(
            emainText(
                "Tip: To keep long tasks running after quitting or continue on your phone, start them in a Persistent Session.",
                "提示：如需在退出后保持运行并在手机继续，请使用「新建持久会话」。",
                fullConfig
            )
        );
    }
    if (lines.length === 0) {
        if (scope === "quit") {
            lines.push(emainText("Are you sure you want to quit Termove?", "确定要退出 Termove 吗？", fullConfig));
        } else if (scope === "block") {
            lines.push(emainText("Close this terminal panel?", "确定关闭此终端面板吗？", fullConfig));
        } else if (scope === "window") {
            lines.push(emainText("Are you sure you want to close this window?", "确定要关闭此窗口吗？", fullConfig));
        } else {
            lines.push(emainText("Are you sure you want to close this tab?", "确定要关闭此标签页吗？", fullConfig));
        }
    }

    const destructive = terminating.length > 0 || statusUnknown || dirty || hasTransfer;
    const title =
        scope === "quit"
            ? terminating.length > 0 || statusUnknown
                ? emainText("Running Tasks Will Be Terminated", "退出可能终止正在运行的任务", fullConfig)
                : emainText("Confirm Quit", "确认退出", fullConfig)
            : scope === "block"
              ? statusUnknown
                  ? emainText("Unable to Verify Running Task", "无法确认任务状态", fullConfig)
                  : emainText("Protect Running Task", "保护运行中的任务", fullConfig)
              : scope === "window"
                ? destructive
                    ? emainText("Protect Running Window", "保护窗口中运行中的任务", fullConfig)
                    : emainText("Confirm Close Window", "确认关闭窗口", fullConfig)
                : destructive
                  ? emainText("Protect Running Tab", "保护运行中的标签页", fullConfig)
                  : emainText("Confirm Close Tab", "确认关闭标签页", fullConfig);

    const confirmButtonLabel =
        scope === "quit"
            ? statusUnknown
                ? emainText("Quit Anyway", "仍要退出", fullConfig)
                : terminating.length > 0
                  ? emainText("Terminate Tasks and Quit", "终止任务并退出", fullConfig)
                  : emainText("Quit", "退出", fullConfig)
            : scope === "block"
              ? statusUnknown
                  ? emainText("Close Anyway", "仍要关闭", fullConfig)
                  : terminating.length > 0
                    ? emainText("Terminate Task and Close", "终止任务并关闭", fullConfig)
                    : emainText("Disconnect and Close", "断开并关闭", fullConfig)
              : scope === "window"
                ? statusUnknown
                    ? emainText("Close Window Anyway", "仍要关闭窗口", fullConfig)
                    : terminating.length > 0
                      ? emainText("Terminate Tasks and Close Window", "终止任务并关闭窗口", fullConfig)
                      : emainText("Close Window", "关闭窗口", fullConfig)
                : statusUnknown
                  ? emainText("Close Tab Anyway", "仍要关闭标签", fullConfig)
                  : terminating.length > 0
                    ? emainText("Terminate Tasks and Close Tab", "终止任务并关闭标签", fullConfig)
                    : detaching.length > 0 && !dirty && !hasTransfer
                      ? emainText("Disconnect and Close Tab", "断开并关闭标签", fullConfig)
                      : emainText("Close Tab", "关闭标签页", fullConfig);

    return {
        title,
        message: lines.join("\n"),
        confirmButtonLabel,
        cancelButtonLabel: emainText("Cancel", "取消", fullConfig),
        type: destructive ? "warning" : "question",
        defaultId: 0,
        cancelId: 0,
    };
}

export function evaluateTaskCloseGuard(input: TaskCloseGuardInput): TaskCloseGuardDecision {
    const tasks = input.tasks ?? [];
    const statusUnknown = Boolean(input.statusUnknown);
    const shouldPromptForTasks = input.protectRunningTasks && (tasks.length > 0 || statusUnknown);
    const shouldPrompt = Boolean(input.alwaysConfirm || input.dirty || input.hasTransfer || shouldPromptForTasks);
    if (!shouldPrompt) {
        return { shouldPrompt: false, prompt: null };
    }
    return {
        shouldPrompt: true,
        prompt: buildTaskClosePrompt(input.scope, tasks, {
            dirty: input.dirty,
            hasTransfer: input.hasTransfer,
            statusUnknown,
            fullConfig: input.fullConfig,
        }),
    };
}
