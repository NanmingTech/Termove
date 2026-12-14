// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { uiText, useUiText } from "@/app/store/ui-language";
import { useId, useState } from "react";

export const RemoteInputClass =
    "w-full min-w-0 rounded-lg border border-white/15 bg-zinc-800/75 px-2.5 py-1.5 text-xs text-primary placeholder:text-muted/60 focus:border-accent/60 focus:outline-none transition-colors disabled:opacity-50";

export const RemoteSelectClass =
    "w-full min-w-0 rounded-lg border border-white/15 bg-zinc-800/90 px-2.5 py-1.5 text-xs text-primary focus:border-accent/60 focus:outline-none transition-colors cursor-pointer disabled:opacity-50";

export const RemotePrimaryBtnClass =
    "inline-flex items-center justify-center gap-1.5 rounded-lg bg-accent/80 px-3 py-1.5 text-xs font-semibold text-black hover:bg-accent transition-colors cursor-pointer disabled:opacity-40";

export const RemoteSecondaryBtnClass =
    "inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs text-secondary hover:bg-white/[0.1] hover:text-primary transition-colors cursor-pointer disabled:opacity-40";

export const RemoteDangerBtnClass =
    "inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-500/35 bg-red-500/15 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/25 transition-colors cursor-pointer disabled:opacity-40";

export function port(input: string) {
    const value = Number(input);
    if (!Number.isInteger(value) || value < 1 || value > 65535)
        throw new Error(uiText("Enter a port between 1 and 65535.", "请输入 1 到 65535 之间的端口号。"));
    return value;
}

export function useRemoteAction() {
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");
    async function action(fn: () => Promise<void>) {
        setBusy(true);
        setMessage("");
        try {
            await fn();
        } catch (e) {
            setMessage(e instanceof Error ? e.message : String(e));
        } finally {
            setBusy(false);
        }
    }
    return { busy, message, setMessage, action };
}

const InitialKnownHostLimit = 8;

export type HostChoice = {
    value: string;
    label: string;
};

export function HostField({
    host,
    hosts,
    hostChoices,
    change,
    placeholder,
}: {
    host: string;
    hosts: string[];
    hostChoices?: HostChoice[];
    change: (host: string) => void;
    placeholder?: string;
}) {
    const ui = useUiText();
    const id = useId();
    const [showAll, setShowAll] = useState(false);
    const cleanHosts = hosts.filter((h) => h && !h.includes("://") && h !== "*");
    const choices: HostChoice[] =
        hostChoices && hostChoices.length > 0
            ? hostChoices.filter((item) => item.value && !item.value.includes("://") && item.value !== "*")
            : cleanHosts.map((h) => ({ value: h, label: h }));
    const initialChoices = choices.slice(0, InitialKnownHostLimit);
    const selectedExtra =
        !showAll && choices.length > InitialKnownHostLimit
            ? choices.slice(InitialKnownHostLimit).find((item) => item.value === host)
            : null;
    const visibleChoices = showAll
        ? choices
        : selectedExtra != null
          ? [...initialChoices, selectedExtra]
          : initialChoices;
    const hiddenCount = choices.length - visibleChoices.length;
    return (
        <div className="flex flex-col gap-1.5 min-w-0">
            <label htmlFor={id + "-input"} className="text-xs font-medium text-secondary">
                {ui("SSH host or alias", "SSH 主机或别名")}
            </label>
            <input
                id={id + "-input"}
                value={host}
                list={id}
                onChange={(e) => change(e.target.value)}
                placeholder={placeholder || "user@host.example.com"}
                className={RemoteInputClass}
            />
            <datalist id={id}>
                {choices.map((item) => (
                    <option
                        key={item.value}
                        value={item.value}
                        label={item.label !== item.value ? item.label : undefined}
                    />
                ))}
            </datalist>
            {choices.length > 0 && (
                <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[11px] text-muted mr-0.5">{ui("Known:", "已有主机：")}</span>
                    {visibleChoices.map((item) => (
                        <button
                            key={item.value}
                            type="button"
                            onClick={() => change(item.value)}
                            className={`rounded-md border px-2 py-0.5 text-[11px] transition-colors cursor-pointer ${
                                host === item.value
                                    ? "border-accent/45 bg-accent/15 text-accent"
                                    : "border-white/10 bg-white/[0.04] text-secondary hover:bg-white/[0.1] hover:text-primary"
                            }`}
                        >
                            {item.label}
                        </button>
                    ))}
                    {(hiddenCount > 0 || (showAll && choices.length > InitialKnownHostLimit)) && (
                        <button
                            type="button"
                            aria-expanded={showAll}
                            onClick={() => setShowAll((prev) => !prev)}
                            className="rounded-md border border-dashed border-white/15 bg-white/[0.02] px-2 py-0.5 text-[11px] text-muted hover:bg-white/[0.08] hover:text-primary transition-colors cursor-pointer"
                        >
                            {showAll
                                ? ui("Show less", "收起")
                                : ui(`+${hiddenCount} more`, `展开其余 ${hiddenCount} 个`)}
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}
