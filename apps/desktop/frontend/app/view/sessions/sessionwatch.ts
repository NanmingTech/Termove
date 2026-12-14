// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

export function taskStatus(task: SessionInfo, zh = false): string {
    if (task.running) return zh ? "运行中" : "Running";
    if (task.exitcode == null) return zh ? "已结束 · 退出状态不可用" : "Ended · exit status unavailable";
    return task.exitcode === 0
        ? zh
            ? "已完成"
            : "Completed"
        : zh
          ? "失败 · 退出码 " + task.exitcode
          : "Failed · exit " + task.exitcode;
}

export function taskUpdates(previous: SessionInfo | undefined, current: SessionInfo, zh = false): string[] {
    if (!previous) return [];
    const messages: string[] = [];
    if (!current.running && (previous.running || current.exitcode !== previous.exitcode))
        messages.push(taskStatus(current, zh));
    if (
        current.pendingapprovals &&
        current.approvalat &&
        (current.approvalat !== previous.approvalat || current.pendingapprovals > (previous.pendingapprovals || 0))
    )
        messages.push(
            zh ? "有新的团队访问申请正在等待您的审批。" : "Team access request waiting for your approval."
        );
    return messages;
}

export function connectionHint(error: string, jump: boolean, zh = false): string {
    const message = error.toLowerCase();
    if (/no route for ["']?conn:|streamlocal.*(?:denied|prohibited)/.test(message))
        return zh
            ? "Termove 无法连接该主机上的远程增强服务。请检查主机连接，并确认远端已安装 wsh 且允许 SSH 套接字转发。"
            : "Termove could not reach its helper on this host. Check the host connection, then verify that wsh is installed and SSH socket forwarding is permitted.";
    if (/host key verification failed|host key.*changed|fingerprint mismatch/.test(message))
        return zh
            ? "主机指纹校验失败，请与主机管理员核对密钥指纹，或先在终端中连接一次确认信任。"
            : "Verify the host fingerprint with its owner.";
    if (/permission denied|authentication failed|unable to authenticate|no supported methods/.test(message))
        return zh
            ? "SSH 认证失败，请检查登录用户名、当前设备的私钥或密码凭据。"
            : "SSH authentication failed. Check the account and this device’s key.";
    if (/proxyjump|jump host|proxy command|stdio forwarding failed/.test(message))
        return zh
            ? "SSH 跳板机或端口转发失败，请检查跳板机连通性及其对目标主机的访问权限。"
            : "The SSH jump or forwarding step failed. Check the jump host and its access to the destination.";
    if (/no such host|could not resolve|name or service not known/.test(message))
        return zh
            ? "DNS 无法解析该主机地址，请检查域名拼写、DNS 或 VPN 状态。"
            : "DNS could not resolve a host in the connection.";
    if (/timed out|timeout|unreachable|no route to host|connection refused|network is down/.test(message))
        return zh
            ? "目标主机无法访问，请检查主机电源或休眠状态、SSH 服务及网络连接" + (jump ? "（含跳板机）。" : "。")
            : "The host is unreachable. Check its power or sleep state, SSH service and network" +
                  (jump ? ", including the jump host." : ".");
    return "";
}
