// Copyright 2026, Nanming Tech. SPDX-License-Identifier: Apache-2.0
"use strict";
const el = (id) => document.getElementById(id);
const language = el("language");
const messages = {
    "Shared session":"共享会话","Checking your invitation…":"正在检查邀请…","Your name or device":"姓名或设备名称","Ask to view":"申请查看","Request control":"申请控制","Return control":"归还控制权","Command to run in this terminal":"要在此终端中运行的单行命令","Send command":"发送命令","Shared hosts and commands":"共享主机与命令","Terminal screen":"终端画面",
    "Request access to this session.":"请申请此会话的只读访问权限。","Your access was revoked. An open invitation requires a new approval.":"你的访问权限已撤销。仍开放的邀请需要重新申请和批准。","Your access was revoked. This invitation is closed to new applications.":"你的访问权限已撤销，此邀请已停止接受新申请。","Invitation expired or revoked.":"邀请已过期或已被撤销。","This invitation is closed to new applications.":"此邀请已停止接受新申请。","The host declined this control request. You still have read-only access.":"主持人已拒绝此次控制请求。你仍可只读查看。","Control is required.":"需要先取得控制权。","Ask the host for read-only access.":"请向主持人申请只读访问。","Copy":"复制","Use command":"填入命令","Copied.":"已复制。","Command delivered to the terminal.":"命令已送达终端。","You have control · single-line commands.":"已获控制权，可发送单行命令。","Read-only access.":"只读访问。"," Control requested.":" 已申请控制。"," Access expires ":" 访问到期时间："," · Running":" · 运行中"," · Ended":" · 已结束","Waiting for the host. Send them your verification code: ":"等待主持人批准。请将核对码交给主持人：","Delivery unconfirmed. Retry the same command for its receipt. ":"未确认送达。重试同一命令可查询回执。","Could not reach the session: ":"无法连接会话：","Select the text and copy it manually.":"请选中文字后手动复制。"
};
try { language.value = localStorage.getItem("termove:language") || "system"; } catch {}
function translate(text) {
    const chinese = language.value === "zh" || (language.value === "system" && navigator.language.startsWith("zh"));
    return chinese ? messages[text] || text : text;
}
function translatePage() {
    document.documentElement.lang = language.value === "system" ? navigator.language : language.value;
    for (const node of document.querySelectorAll("h1,h2,label,button,#status")) {
        if (!node.dataset.source && Object.hasOwn(messages,node.textContent)) node.dataset.source = node.textContent;
        if (node.dataset.source) node.textContent = translate(node.dataset.source);
    }
    el("screen").setAttribute("aria-label",translate("Terminal screen"));
}
translatePage();
language.onchange = () => {
    try { localStorage.setItem("termove:language",language.value); } catch {}
    translatePage(); resourcesKey = ""; update("state");
};
let stopped = false;
let sequence = 0;
let changing = false;
let pendingInput;
let resourcesKey;
function clearSession() {
    el("view").hidden = true;
    el("screen").textContent = "";
    el("title").textContent = "";
    el("items").replaceChildren();
    resourcesKey = undefined;
    pendingInput = undefined;
    el("receipt").textContent = "";
    el("command").value = "";
}
function render(data) {
    const {member, session, resources} = data;
    delete el("status").dataset.source;
    el("join").hidden = true;
    if (!session) {
        clearSession();
        el("status").textContent = translate("Waiting for the host. Send them your verification code: ") + member.id;
        return;
    }
    el("view").hidden = false;
    el("status").textContent = translate(member.role === "controller" ? "You have control · single-line commands." : "Read-only access.") +
        (member.requested ? translate(" Control requested.") : "") + translate(" Access expires ") + new Date(data.expires).toLocaleString(document.documentElement.lang) + ". " + translate(member.notice || "");
    el("title").textContent = session.name + translate(session.running ? " · Running" : " · Ended");
    const screen = el("screen");
    const selection = window.getSelection();
    if (screen.textContent !== (data.screen || "") && !(selection && !selection.isCollapsed && selection.containsNode(screen, true))) {
        const top = screen.scrollTop, left = screen.scrollLeft;
        screen.textContent = data.screen || "";
        screen.scrollTo(left, top);
    }
    el("request").hidden = !session.running || member.role !== "viewer" || member.requested;
    el("release").hidden = member.role !== "controller";
    el("commands").hidden = !session.running || member.role !== "controller";
    const key = JSON.stringify([member.role, resources]);
    if (key !== resourcesKey) el("items").replaceChildren(...(resources || []).map(item => {
        const li = document.createElement("li");
        li.textContent = item.title + " (" + item.kind + "): " + item.text;
        const copy = document.createElement("button");
        copy.textContent = translate("Copy");
        copy.onclick = () => navigator.clipboard.writeText(item.text).then(() => { el("receipt").textContent = translate("Copied."); }).catch(() => { el("error").textContent = translate("Select the text and copy it manually."); });
        li.append(" ", copy);
        if (item.kind === "command" && member.role === "controller") {
            const fill = document.createElement("button");
            fill.textContent = translate("Use command");
            fill.onclick = () => { el("command").value = item.text; el("command").focus(); };
            li.append(" ", fill);
        }
        return li;
    }));
    resourcesKey = key;
    el("resources").hidden = !resources?.length;
}
async function update(action, payload) {
    if (changing) return;
    if (payload) changing = true;
    const current = ++sequence;
    try {
        const res = await fetch(action, payload ? {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(payload)} : {});
        if (current !== sequence) return;
        if (res.status === 401 || res.status === 410) {
            clearSession();
            stopped = true;
            el("join").hidden = res.status === 410;
            el("status").dataset.source = (await res.text()).trim();
            el("status").textContent = translate(el("status").dataset.source);
            return;
        }
        if (!res.ok) throw new Error(translate((await res.text()).trim()));
        const data = await res.json();
        if (current !== sequence) return;
        stopped = false;
        render(data);
        el("error").textContent = "";
        if (action === "input") {
            el("command").value = "";
            pendingInput = undefined;
            el("receipt").textContent = translate("Command delivered to the terminal.");
        }
    } catch (err) {
        el("error").textContent = translate(action === "input" ? "Delivery unconfirmed. Retry the same command for its receipt. " : "Could not reach the session: ") + err.message;
    } finally {
        if (payload) changing = false;
    }
}
el("join").onsubmit = event => { event.preventDefault(); update("join", {name:el("name").value.trim()}); };
el("request").onclick = () => update("request", {});
el("release").onclick = () => update("release", {});
el("commands").onsubmit = event => {
    event.preventDefault();
    if (changing) return;
    const text = el("command").value;
    if (pendingInput?.text !== text) pendingInput = {text, receipt:crypto.randomUUID()};
    update("input", pendingInput);
};
async function poll() {if (!stopped && !document.hidden) await update("state"); setTimeout(poll, 2000);}
poll();
