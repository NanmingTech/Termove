// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

export function taskStatus(task: SessionInfo): string {
    if (task.running) return "Running";
    if (task.exitcode == null) return "Ended · exit status unavailable";
    return task.exitcode === 0 ? "Completed" : "Failed · exit " + task.exitcode;
}

export function taskUpdates(previous: SessionInfo | undefined, current: SessionInfo): string[] {
    if (!previous) return [];
    const messages: string[] = [];
    if (!current.running && (previous.running || current.exitcode !== previous.exitcode))
        messages.push(taskStatus(current));
    if (
        current.pendingapprovals &&
        current.approvalat &&
        (current.approvalat !== previous.approvalat || current.pendingapprovals > (previous.pendingapprovals || 0))
    )
        messages.push("Team access request waiting for your approval.");
    return messages;
}

export function connectionHint(error: string, jump: boolean): string {
    const message = error.toLowerCase();
    if (/no route for ["']?conn:|streamlocal.*(?:denied|prohibited)/.test(message))
        return "Termove could not reach its helper on this host. Check the host connection, then verify that wsh is installed and SSH socket forwarding is permitted.";
    if (/host key verification failed|host key.*changed|fingerprint mismatch/.test(message))
        return "Verify the host fingerprint with its owner.";
    if (/permission denied|authentication failed|unable to authenticate|no supported methods/.test(message))
        return "SSH authentication failed. Check the account and this device’s key.";
    if (/proxyjump|jump host|proxy command|stdio forwarding failed/.test(message))
        return "The SSH jump or forwarding step failed. Check the jump host and its access to the destination.";
    if (/no such host|could not resolve|name or service not known/.test(message))
        return "DNS could not resolve a host in the connection.";
    if (/timed out|timeout|unreachable|no route to host|connection refused|network is down/.test(message))
        return (
            "The host is unreachable. Check its power or sleep state, SSH service and network" +
            (jump ? ", including the jump host." : ".")
        );
    return "";
}
