// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

type DebugLogFn = (...args: unknown[]) => void;

const enabledPatterns: RegExp[] = [];

function escapeNamespacePattern(pattern: string): RegExp {
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
    return new RegExp(`^${escaped}$`);
}

export function enableDebugNamespaces(spec: string | null | undefined) {
    enabledPatterns.length = 0;
    if (!spec) {
        return;
    }
    for (const raw of spec.split(/[\s,]+/)) {
        const trimmed = raw.trim();
        if (trimmed && !trimmed.startsWith("-")) {
            enabledPatterns.push(escapeNamespacePattern(trimmed));
        }
    }
}

function isNamespaceEnabled(namespace: string): boolean {
    const winSpec = (globalThis as { __TERMOVE_DEBUG?: string }).__TERMOVE_DEBUG;
    if (typeof winSpec === "string" && winSpec.length > 0 && enabledPatterns.length === 0) {
        enableDebugNamespaces(winSpec);
    }
    if (enabledPatterns.length === 0) {
        return false;
    }
    return enabledPatterns.some((re) => re.test(namespace));
}

export function makeDebugLog(namespace: string): DebugLogFn {
    return (...args: unknown[]) => {
        if (!isNamespaceEnabled(namespace)) {
            return;
        }
        console.debug(`[${namespace}]`, ...args);
    };
}
