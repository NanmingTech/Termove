// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0
// All repository-controlled strings enter the document through textContent or value.
function mountGitWorkspace(container, options, transport) {
    const doc = container.ownerDocument;
    const t = (en, zh) => (options.zh ? zh : en);
    const errors = {
        failed: t("Git could not finish. Refresh and check the repository.", "Git 操作失败。请刷新并检查仓库。"),
        invalid: t("Check the path, branch name or repository address.", "请检查路径、分支名或仓库地址。"),
        directory: t("Choose an existing, accessible directory.", "请选择已有且可访问的目录。"),
        confirm: t("Confirm this change on the host.", "请确认此次主机更改。"),
        stale: t("The files changed. Refresh and select them again.", "文件状态已变化。请刷新并重新选择。"),
        denied: t("Access denied. Check host permissions.", "访问被拒绝。请检查主机权限。"),
        auth: t(
            "Authorization failed. Reconnect your account and check repository permissions.",
            "授权失败。请重新连接账号并检查仓库权限。",
        ),
        credential: t(
            "Unlock or install the system credential store and try again.",
            "请解锁或安装系统安全凭据库后重试。",
        ),
        exists: t(
            "The name or remote already exists. Choose another name or use the existing remote.",
            "名称或远端已存在。请更换名称或使用现有远端。",
        ),
        network: t(
            "Cannot reach the server. Check the network and host address.",
            "无法连接服务器。请检查网络和主机地址。",
        ),
        tls: t(
            "Certificate verification failed. Check the host name and trusted certificates.",
            "证书验证失败。请检查主机名和受信任的证书。",
        ),
        unavailable: t(
            "The host is unavailable. Reconnect or update its Termove helper.",
            "主机服务不可用。请重新连接或更新主机组件。",
        ),
        conflict: t(
            "Resolve the conflicting files, stage them and commit, or abort the merge.",
            "请解决冲突文件、暂存并提交，或中止合并。",
        ),
        dirty: t(
            "Local edits would be overwritten. Commit or stash them before switching.",
            "切换会覆盖本地更改。请先提交或贮藏。",
        ),
        behind: t(
            "The remote has new commits. Pull and resolve changes before pushing.",
            "远端有新提交。请先拉取并处理更改，再推送。",
        ),
        upstream: t("Publish the branch first to set its upstream.", "请先发布分支，建立上游跟踪。"),
        identity: t("Set your commit author name and email.", "请设置提交者姓名和邮箱。"),
        message: t("Enter a commit message.", "请填写提交说明。"),
        clean: t("There are no changes to commit.", "没有可提交的更改。"),
        empty: t("Make the first commit before publishing.", "请先完成首次提交，再发布。"),
        binary: t(
            "This file contains binary data. Open it in an external editor.",
            "此文件包含二进制数据。请使用外部编辑器打开。",
        ),
        size: t("This file or response is too large to preview.", "文件或响应过大，无法预览。"),
        nopush: t(
            "The GitHub remote is configured. Check access, then publish the branch to retry.",
            "已配置 GitHub 远端。请检查权限，再点击发布分支重试。",
        ),
        ai: t("Configure your personal AI account or model and try again.", "请配置个人 AI 账号或模型后重试。"),
    };
    let cwd = options.cwd || "",
        status = null,
        busy = false,
        disposed = false,
        epoch = 0;
    let selected = null,
        content = "",
        pins = [],
        tree = false,
        lastStatus = "",
        account = "";
    const collapsed = new Set();
    let activeFile = "";
    function highlight(key) {
        activeFile = key;
        for (const link of changes.querySelectorAll("[data-file]")) {
            link.setAttribute("aria-current", String(link.dataset.file === key));
        }
    }
    const node = (tag, text, cls) => {
        const el = doc.createElement(tag);
        if (text != null) el.textContent = text;
        if (cls) el.className = cls;
        return el;
    };
    const append = (parent, ...children) => {
        parent.append(...children);
        return parent;
    };
    const paths = {
        folder: "M3 6h7l2 2h9v12H3z M3 11h18",
        file: "M6 3h8l5 5v13H6z M14 3v6h5",
        branch: "M6 3v12 M6 15a3 3 0 1 0 .01 0 M18 3a3 3 0 1 0 .01 0 M18 9c0 7-12 3-12 7",
        merge: "M6 3v12 M6 15a3 3 0 1 0 .01 0 M6 7c0 6 12 1 12 8 M15 12l3 3 3-3",
        down: "M6 9l6 6 6-6",
        right: "M9 6l6 6-6 6",
        plus: "M5 12h14 M12 5v14",
        minus: "M5 12h14",
        undo: "M9 5L3 11l6 6 M4 11h10q6 0 6 7",
        open: "M13 4H4v16h16v-9 M12 12l9-9 M15 3h6v6",
        refresh: "M20 10a8 8 0 1 0-1 7 M20 4v6h-6",
        sync: "M4 10a8 8 0 0 1 14-4l2 3 M15 9h5V4 M20 14a8 8 0 0 1-14 4l-2-3 M9 15H4v5",
        push: "M12 17V3 M6 9l6-6 6 6 M4 21h16",
        pull: "M12 3v14 M6 11l6 6 6-6 M4 21h16",
        fetch: "M4 15v5h16v-5 M12 3v12 M7 10l5 5 5-5",
        check: "M4 12l5 5L20 6",
        ai: "M4 20l1-5L16 4l4 4L9 19z M13 7l4 4 M4 5h5 M6.5 2.5v5 M16 17h5 M18.5 14.5v5",
        github: "M9 21v-3c-4 1-4-2-6-2 M15 21v-4l-1-2c4 0 7-2 7-7 0-1-1-3-2-4l-.2-3-4 2a14 14 0 0 0-6 0l-4-2v3Q3 6 3 8q0 6 7 7l-1 2v1",
        tree: "M3 3h6v6H3z M14 8h7v5h-7z M14 17h7v5h-7z M6 9v11h8 M6 11h8",
        list: "M4 6h2m4 0h10 M4 12h2m4 0h10 M4 18h2m4 0h10",
        close: "M5 5l14 14 M5 19L19 5",
        edit: "M4 20l1-5L16 4l4 4L9 19z M13 7l4 4",
        pin: "M8 3h8l-1 8 4 4H5l4-4z M12 15v6",
        trash: "M3 6h18 M6 6l1 15h10l1-15 M9 6V3h6v3 M10 10v7 M14 10v7",
        cloud: "M8 18H6a4 4 0 1 1 0-8 6 6 0 0 1 12 0 4 4 0 1 1 0 8h-2 M12 21V11 M8 15l4-4 4 4",
    };
    function icon(key) {
        const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("aria-hidden", "true");
        const path = doc.createElementNS(svg.namespaceURI, "path");
        path.setAttribute("d", paths[key]);
        return append(svg, path);
    }
    function clip(value, cls = "") {
        const el = node("span", value, "scm-clip " + cls);
        el.title = value;
        return el;
    }
    const root = node("section", null, "scm" + (options.onDiff ? " scm-desktop" : " scm-touch"));
    root.lang = options.zh ? "zh-Hans" : "en";
    container.replaceChildren(root);
    const notice = node("div", "", "scm-notice");
    notice.setAttribute("role", "status");
    const controls = node("div", null, "scm-body");
    const sidebar = node("div", null, "scm-sidebar");
    const location = node("div", null, "scm-location");
    const branch = node("div", null, "scm-branch");
    const changes = node("div", null, "scm-changes");
    const detail = node("section", null, "scm-detail");
    const composer = node("div", null, "scm-composer");
    const draft = node("textarea");
    draft.placeholder = t("Message", "提交说明") + " (" + (options.mac ? "⌘" : "Ctrl+") + "Enter)";
    draft.setAttribute("aria-label", t("Commit message", "提交说明"));
    draft.value = options.draft || "";
    draft.oninput = () => options.onDraft?.(draft.value);
    append(root, notice, controls);
    append(controls, sidebar, detail);
    append(sidebar, location, branch, composer, changes);
    if (options.review) sidebar.append(options.review);
    const cancel = Symbol("cancel");
    const labelButton = (el, label) => {
        el.title = label;
        el.setAttribute("aria-label", label);
        return el;
    };
    function button(label, action, cls = "", glyph) {
        const el = labelButton(node("button", null, cls), label);
        el.type = "button";
        if (glyph) el.append(icon(glyph));
        if (cls !== "scm-icon") el.append(clip(label));
        el.onclick = () => act(action);
        return el;
    }
    const tool = (glyph, label, action) => button(label, action, "scm-icon", glyph);
    let layer = null;
    function closeLayer() {
        layer?.remove();
        layer = null;
    }
    function dismiss() {
        if (layer?.cancel) layer.cancel();
        else closeLayer();
    }
    function outside(e) {
        if (layer && !layer.contains(e.target) && !layer.anchor?.contains(e.target)) dismiss();
    }
    function keys(e) {
        if (!layer) return;
        if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            const anchor = layer.anchor;
            dismiss();
            anchor?.focus();
        } else if (["ArrowDown", "ArrowUp"].includes(e.key) && layer.anchor) {
            const items = [...layer.querySelectorAll("button:not(:disabled)")].filter(
                (item) => !item.closest("[hidden]"),
            );
            if (!items.length) return;
            e.preventDefault();
            const i = items.indexOf(doc.activeElement);
            items[(i + (e.key === "ArrowDown" ? 1 : i < 0 ? 0 : -1) + items.length) % items.length].focus();
        }
    }
    doc.addEventListener("pointerdown", outside, true);
    doc.addEventListener("keydown", keys, true);
    function popup(anchor, render) {
        anchor.setAttribute("aria-haspopup", "true");
        anchor.onclick = () => {
            if (busy) return;
            const toggle = layer?.anchor === anchor;
            closeLayer();
            if (toggle) return;
            const menu = node("div", null, "scm-popup");
            layer = menu;
            menu.anchor = anchor;
            root.append(menu);
            const rect = root.getBoundingClientRect();
            const pos = anchor.getBoundingClientRect();
            const top = pos.bottom - rect.top + 3;
            if (rect.height - top < 160 && pos.top - rect.top > rect.height - top) {
                menu.style.bottom = rect.bottom - pos.top + 3 + "px";
                menu.style.maxHeight = pos.top - rect.top - 10 + "px";
            } else {
                menu.style.top = Math.min(top, rect.height / 2 + 60) + "px";
                menu.style.maxHeight = Math.max(105, rect.height - parseFloat(menu.style.top) - 6) + "px";
            }
            menu.style.left =
                Math.max(5, Math.min(pos.left - rect.left, rect.width - menu.offsetWidth - 5)) + "px";
            Promise.resolve(render(menu)).catch((e) => {
                if (menu.isConnected) menu.replaceChildren(node("p", errors[e.message] || errors.failed));
            });
        };
        return anchor;
    }
    async function act(fn) {
        if (busy || disposed) return;
        closeLayer();
        busy = true;
        const previous = selected;
        epoch++;
        controls.inert = true;
        notice.textContent = "";
        const progress = setTimeout(() => {
            if (!layer) notice.textContent = t("Working…", "正在处理…");
        }, 240);
        try {
            const result = await fn();
            notice.textContent = typeof result === "string" ? result : "";
        } catch (err) {
            notice.textContent = err === cancel ? "" : errors[err.message] || errors.failed;
        } finally {
            clearTimeout(progress);
            busy = false;
            controls.inert = false;
            if (!disposed) await refresh(selected !== previous);
        }
    }
    // A single sheet outside the inert workspace keeps confirmations keyboard accessible.
    function form(title, fields = [], accept = t("Continue", "继续"), description) {
        return new Promise((resolve, reject) => {
            notice.textContent = "";
            const backdrop = node("div", null, "scm-overlay");
            const sheet = node("form", null, "scm-sheet");
            sheet.setAttribute("role", "dialog");
            sheet.setAttribute("aria-label", title);
            sheet.setAttribute("aria-modal", "true");
            const inputs = {};
            append(sheet, node("h3", title));
            if (description) sheet.append(node("p", description));
            for (const [key, label, initial = "", choices, kind] of fields) {
                const group = node(choices ? "div" : "label", label, "scm-field");
                if (choices) {
                    const list = node("div", null, "scm-options");
                    const value = { value: initial };
                    inputs[key] = value;
                    function renderChoices(choices) {
                        list.replaceChildren();
                        for (const [id, caption] of choices) {
                            const item = button(caption);
                            item.setAttribute("aria-pressed", String(id === initial));
                            item.onclick = () => {
                                value.value = id;
                                for (const el of list.children)
                                    el.setAttribute("aria-pressed", String(el === item));
                            };
                            list.append(item);
                        }
                        if (choices.length > 6) group.append(search(label, list));
                    }
                    renderChoices(choices);
                    if (typeof kind === "function") {
                        const load = button(t("Load organizations", "加载组织"), null, "", "github");
                        load.onclick = async () => {
                            load.disabled = true;
                            try {
                                const next = await kind();
                                if (!sheet.isConnected) return;
                                load.remove();
                                renderChoices(next);
                            } catch (error) {
                                load.replaceChildren(clip(errors[error.message] || errors.failed));
                                load.disabled = false;
                            }
                        };
                        group.append(load);
                    }
                    group.append(list);
                } else {
                    const input = node(kind === "multiline" ? "textarea" : "input");
                    if (kind !== "multiline") input.type = kind || "text";
                    input.autocomplete = "off";
                    input.value = initial;
                    inputs[key] = input;
                    group.append(input);
                }
                sheet.append(group);
            }
            const back = button(t("Cancel", "取消"));
            back.onclick = backdrop.cancel = () => {
                closeLayer();
                reject(cancel);
            };
            backdrop.onpointerdown = (e) => {
                if (e.target === backdrop) dismiss();
            };
            const submit = node("button", accept, "scm-primary");
            submit.type = "submit";
            sheet.append(append(node("div", null, "scm-footer"), back, submit));
            sheet.onsubmit = (e) => {
                e.preventDefault();
                const data = {};
                for (const [k, input] of Object.entries(inputs)) data[k] = input.value;
                closeLayer();
                resolve(data);
            };
            layer = backdrop;
            root.append(append(backdrop, sheet));
            (sheet.querySelector("input,textarea") || back).focus();
        });
    }
    function search(label, list) {
        const input = node("input");
        input.type = "search";
        input.placeholder = label;
        input.setAttribute("aria-label", label);
        input.oninput = () => {
            for (const row of list.children)
                row.hidden = !row.textContent.toLowerCase().includes(input.value.toLowerCase());
        };
        return input;
    }
    async function call(op, data = {}) {
        const target = op === "status" ? cwd : status?.root || status?.cwd || cwd;
        const res = await transport({ cwd: target, op, ...data });
        if (disposed) throw cancel;
        if (!res || res.error) throw new Error(res?.error || "unavailable");
        return res.data;
    }
    async function write(op, data = {}, label) {
        if (options.confirmWrites && !data.confirmed) {
            await form(
                label || t("Change the host repository?", "更改主机仓库？"),
                [],
                t("Confirm", "确认"),
                options.host + " · " + (status?.root || cwd || ""),
            );
        }
        lastStatus = "";
        return call(op, { ...data, confirmed: true });
    }
    async function refresh(justOpened = false) {
        const request = ++epoch;
        try {
            const next = await call("status");
            if (disposed || epoch !== request || busy || layer) return;
            const snapshot = JSON.stringify(next);
            if (snapshot !== lastStatus) {
                if (status && status.root !== next.root) {
                    selected = null;
                    content = "";
                    pins = [];
                    resetSections();
                }
                status = next;
                lastStatus = snapshot;
                draw();
            }
            const file = selected;
            if (!justOpened && file?.op === "diff") {
                const diff = await call("diff", {
                    paths: [file.path],
                    flag: file.staged,
                });
                if (!disposed && epoch === request && !busy && selected === file && diff !== content) {
                    content = diff;
                    drawDetail();
                }
            }
        } catch (e) {
            if (!disposed && epoch === request) {
                notice.textContent = errors[e.message] || errors.unavailable;
            }
        }
    }
    function changeDir(next) {
        cwd = next;
        selected = null;
        content = "";
        pins = [];
        lastStatus = "";
        resetSections();
        return options.onDirectory?.(cwd);
    }
    const names = {
        stage: t("Stage", "暂存"),
        unstage: t("Unstage", "取消暂存"),
        discard: t("Discard changes", "放弃更改"),
        open: t("Open file", "打开原文件"),
        sync: t("Sync changes", "同步更改"),
        push: t("Push", "推送"),
        pull: t("Pull", "拉取"),
        fetch: t("Fetch", "抓取"),
        publishbranch: t("Publish branch", "发布分支"),
        publish: t("Publish to GitHub", "发布到 GitHub"),
        branches: t("Branches", "分支"),
        stash: t("Stash", "贮藏"),
        history: t("Recent commits", "最近提交"),
        pending: t("Outgoing commits", "待推送提交"),
        remotes: t("Remotes", "远端"),
        commit: t("Commit", "提交"),
        amend: t("Amend last commit", "修改上次提交"),
        commitpush: t("Commit and push", "提交并推送"),
        commitsync: t("Commit and sync", "提交并同步"),
    };
    async function pick(title, choices) {
        if (!choices.length) {
            await form(title, [], t("Close", "关闭"), t("No entries", "暂无记录"));
            throw cancel;
        }
        return (await form(title, [["choice", title, choices[0][0], choices]])).choice;
    }
    async function view(path, staged, op = "diff", hash = "") {
        if (op === "open" && options.onOpen) {
            await options.onOpen(status.root + "/" + path);
            return;
        }
        if (options.onDiff) {
            const file = status.files.find((f) => f.path === path);
            await options.onDiff({
                path,
                staged,
                hash,
                cwd: status.root,
                origpath: staged ? file?.origpath : "",
                conflict: !hash && file?.status === "conflicted",
            });
            return;
        }
        const value = await call(op, { paths: [path], flag: staged, name: hash });
        content = op === "open" ? value.text : value;
        selected = {
            path,
            staged,
            op,
            hash,
            revision: value?.revision,
            editable: value?.editable,
        };
        drawDetail();
        detail.scrollIntoView({ block: "nearest" });
    }
    async function fileAction(op, files, staged = false) {
        const paths = [...new Set(files.map((f) => f.path))];
        if (op === "open") return view(paths[0], false, "open");
        if (op === "discard") {
            await form(
                names.discard,
                [],
                names.discard,
                staged
                    ? t(
                          `Discard all staged and working changes to ${paths.length} file(s)? Newly added files will be deleted permanently.`,
                          `永久放弃 ${paths.length} 个文件的暂存和工作区更改？新增文件将被删除。`,
                      )
                    : t(
                          `Discard edits in ${paths.length} file(s)? Untracked files will be deleted. This cannot be undone.`,
                          `放弃 ${paths.length} 个文件的修改？未跟踪文件将被删除，操作不可恢复。`,
                      ),
            );
        }
        await write(op, { paths, flag: staged, confirmed: op === "discard" }, names[op]);
        if (selected && paths.includes(selected.path)) {
            selected = null;
            drawDetail();
        }
    }
    function actions(parent, files, bucket, bulk = false) {
        const staged = bucket === "staged";
        const op = staged ? "unstage" : "stage";
        const label = bulk ? (staged ? t("Unstage all", "全部取消暂存") : t("Stage all", "全部暂存")) : names[op];
        const tools = node("div", null, "scm-actions");
        tools.append(
            tool("open", names.open, async () => {
                const path =
                    files.length === 1
                        ? files[0].path
                        : await pick(
                              names.open,
                              files.map((f) => [f.path, f.path]),
                          );
                await view(path, staged, "open");
            }),
        );
        if (bucket !== "conflict")
            tools.append(tool("undo", names.discard, () => fileAction("discard", files, staged)));
        tools.append(tool(staged ? "minus" : "plus", label, () => fileAction(op, files)));
        parent.append(tools);
    }
    function toggle(key) {
        if (collapsed.has(key)) collapsed.delete(key);
        else collapsed.add(key);
    }
    function fileRow(f, bucket, hash = "") {
        const row = node("div", null, "scm-row");
        const i = f.path.lastIndexOf("/");
        const staged = bucket === "staged";
        const link = button(
            f.path,
            async () => {
                await view(f.path, staged, hash ? "show" : "diff", hash);
                highlight(link.dataset.file);
            },
            "scm-path",
        );
        link.dataset.file = JSON.stringify([bucket, hash, f.path]);
        link.setAttribute("aria-current", String(link.dataset.file === activeFile));
        link.replaceChildren(icon("file"), clip(f.path.slice(i + 1)));
        if (i >= 0 && (!tree || hash)) link.append(clip(f.path.slice(0, i), "scm-dir"));
        row.append(link);
        if (!hash) {
            const code =
                bucket === "conflict"
                    ? "!"
                    : bucket === "untracked"
                      ? "U"
                      : (staged ? f.indexstatus : f.worktreestatus) || "M";
            actions(row, [f], bucket);
            const badge = node("b", code, "scm-badge");
            badge.dataset.code = code;
            row.append(badge);
        }
        return row;
    }
    function rows(parent, files, bucket, prefix = "") {
        const folders = new Map(),
            leaves = [];
        for (const f of files) {
            const relative = f.path.slice(prefix.length);
            if (tree && relative.includes("/")) {
                const dir = relative.split("/")[0] + "/";
                if (!folders.has(dir)) folders.set(dir, []);
                folders.get(dir).push(f);
            } else leaves.push(f);
        }
        for (const [dir, descendants] of folders) {
            const key = bucket + ":" + prefix + dir,
                closed = collapsed.has(key);
            const line = node("div", null, "scm-row");
            const folder = button(
                dir,
                () => {
                    toggle(key);
                    drawChanges();
                },
                "scm-path",
                closed ? "right" : "down",
            );
            folder.setAttribute("aria-expanded", String(!closed));
            line.append(folder);
            actions(line, descendants, bucket, true);
            parent.append(line);
            if (!closed) {
                const child = node("div", null, "scm-nest");
                parent.append(child);
                rows(child, descendants, bucket, prefix + dir);
            }
        }
        for (const f of leaves) parent.append(fileRow(f, bucket));
    }
    const expanded = new Set();
    const commits = new Map();
    function section(key, title, count, render, extra) {
        const closed = collapsed.has(key);
        const head = node("div", null, "scm-group");
        const label = button(title, null, "scm-heading", closed ? "right" : "down");
        label.setAttribute("aria-expanded", String(!closed));
        head.append(label);
        extra?.(head);
        if (count != null) head.append(node("span", String(count), "scm-count"));
        const body = node("div");
        body.hidden = closed;
        const load = () => {
            if (body.hidden) return;
            const inner = node("div");
            body.replaceChildren(inner);
            Promise.resolve(render(inner)).catch((e) =>
                inner.replaceChildren(node("p", errors[e.message] || errors.failed)),
            );
        };
        label.onclick = () => {
            toggle(key);
            body.hidden = collapsed.has(key);
            label.setAttribute("aria-expanded", String(!body.hidden));
            label.firstChild.replaceWith(icon(body.hidden ? "right" : "down"));
            load();
        };
        append(changes, head, body);
        load();
    }
    function resetSections() {
        activeFile = "";
        collapsed.clear();
        expanded.clear();
        commits.clear();
        for (const key of ["history", "stash", "remotes"]) collapsed.add(key);
    }
    resetSections();
    function drawChanges() {
        changes.replaceChildren();
        if (!status?.root) return;
        const files = status.files || [];
        const groups = [
            ["conflict", t("Merge conflicts", "合并冲突"), files.filter((f) => f.status === "conflicted")],
            [
                "staged",
                t("Staged changes", "已暂存的更改"),
                files.filter((f) => f.status !== "conflicted" && ![".", "?"].includes(f.indexstatus)),
            ],
            [
                "changes",
                t("Changes", "更改"),
                files.filter((f) => f.status !== "conflicted" && ![".", "?"].includes(f.worktreestatus)),
            ],
            ["untracked", t("Untracked files", "未跟踪文件"), files.filter((f) => f.status === "untracked")],
        ];
        for (const [key, label, items] of groups) {
            if (!items.length) continue;
            section(
                key,
                label,
                items.length,
                (body) => rows(body, items, key),
                (head) => {
                    head.append(
                        tool(
                            tree ? "list" : "tree",
                            tree ? t("List", "平铺列表") : t("Folder tree", "目录树"),
                            () => {
                                tree = !tree;
                                drawChanges();
                            },
                        ),
                    );
                    actions(head, items, key, true);
                    if (key === "conflict")
                        head.append(
                            tool("close", t("Abort merge", "中止合并"), async () => {
                                await form(t("Abort the current merge?", "中止当前合并？"));
                                await write("abort", { confirmed: true });
                            }),
                        );
                },
            );
        }
        if (!files.length) changes.append(node("p", errors.clean, "scm-muted"));
        section("history", t("Commits", "提交历史"), null, history);
        section("stash", t("Stashes", "贮藏"), null, stashes, (head) =>
            head.append(tool("plus", t("Stash changes", "贮藏当前更改"), stash)),
        );
        section("remotes", names.remotes, status.remotes?.length || 0, remotes, (head) =>
            head.append(tool("plus", t("Add remote", "添加远端"), () => editRemote())),
        );
    }
    function diffText(text, plain) {
        const pre = node("pre");
        if (plain) {
            pre.textContent = text;
            return pre;
        }
        let old = 0,
            next = 0,
            inHunk = false;
        const lines = String(text || "").split("\n");
        const fragment = doc.createDocumentFragment();
        for (const [i, line] of lines.entries()) {
            const range = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
            if (range) {
                old = +range[1];
                next = +range[2];
                inHunk = true;
            }
            const signed = inHunk && /^[ +\-]/.test(line);
            const add = signed && line[0] === "+",
                del = signed && line[0] === "-";
            const row = node(
                "span",
                line + (i + 1 < lines.length ? "\n" : ""),
                add ? "scm-added" : del ? "scm-deleted" : signed ? "" : "scm-muted",
            );
            row.dataset.before = signed && !add ? String(old++) : "";
            row.dataset.after = signed && !del ? String(next++) : "";
            fragment.append(row);
        }
        pre.append(fragment);
        return pre;
    }
    function drawDetail() {
        root.classList.toggle("scm-viewing", Boolean(selected || pins.length));
        detail.replaceChildren();
        if (selected) {
            const { path, staged, op } = selected;
            const closeBtn = labelButton(node("button", null, "scm-icon"), t("Close", "关闭"));
            closeBtn.type = "button";
            closeBtn.append(icon("close"));
            closeBtn.onclick = () => {
                selected = null;
                pins = [];
                drawDetail();
            };
            const bar = append(
                node("div", null, "scm-detailbar"),
                closeBtn,
                clip(path),
            );
            if (op !== "show") {
                const f = status.files.find((f) => f.path === path);
                if (f && op !== "open")
                    actions(bar, [f], staged ? "staged" : f.status === "conflicted" ? "conflict" : "changes");
            }
            if (op === "open" && selected.editable)
                bar.append(
                    tool("edit", t("Edit file", "编辑文件"), async () => {
                        const data = await form(
                            path,
                            [["message", t("File contents", "文件内容"), content, null, "multiline"]],
                            t("Save changes", "保存修改"),
                        );
                        await write("save", {
                            paths: [path],
                            value: selected.revision,
                            message: data.message,
                        });
                        await view(path, false, "open");
                    }),
                );
            bar.append(
                tool("pin", t("Pin comparison", "固定对比"), () => {
                    pins.push([path, content, op]);
                    drawDetail();
                }),
            );
            append(detail, bar, diffText(content, op === "open"));
        }
        for (const [i, [path, text, op]] of pins.entries()) {
            append(
                detail,
                append(
                    node("div", null, "scm-detailbar"),
                    clip(path),
                    tool("close", t("Unpin", "取消固定"), () => {
                        pins.splice(i, 1);
                        drawDetail();
                    }),
                ),
                diffText(text, op === "open"),
            );
        }
    }
    async function publishBranch() {
        const remotes = status.remotes || [];
        if (!remotes.length) return publish();
        const name =
            remotes.length === 1
                ? remotes[0]
                : await pick(
                      names.remotes,
                      remotes.map((v) => [v, v]),
                  );
        await write("publishbranch", { name }, names.publishbranch);
    }
    async function commit() {
        const op = mode;
        const msg = draft.value;
        if (!msg.trim()) {
            requestAnimationFrame(() => draft.focus());
            throw new Error("message");
        }
        const files = status.files;
        if (files.some((f) => f.status === "conflicted")) throw new Error("conflict");
        if (
            !files.some((f) => f.status !== "conflicted" && ![".", "?"].includes(f.indexstatus)) &&
            op !== "amend"
        ) {
            if (!files.length) throw new Error("clean");
            await form(
                t("Stage all changed and untracked files?", "暂存全部更改和未跟踪文件？"),
                [],
                names.commit,
                files.length + t(" files", " 个文件"),
            );
            await write("stage", {
                paths: files.map((f) => f.path),
                confirmed: true,
            });
        }
        const save = () => write(op === "amend" ? "amend" : "commit", { message: msg }, names[op]);
        try {
            await save();
        } catch (e) {
            if (e.message !== "identity") throw e;
            const identity = await form(errors.identity, [
                ["name", t("Author name", "提交者姓名")],
                ["value", t("Email", "邮箱")],
            ]);
            await write("identity", identity);
            await save();
        }
        draft.value = "";
        draft.oninput();
        if (op === "commitpush" || op === "commitsync") {
            if (!status.upstream) return publishBranch();
            await write(op === "commitpush" ? "push" : "sync");
        }
    }
    let mode = "commit";
    draft.onkeydown = (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !e.isComposing) {
            e.preventDefault();
            act(commit);
        }
    };
    const primary = button(names.commit, commit, "scm-primary", "check");
    const arrow = popup(tool("down", t("Commit action", "提交操作")), (menu) => {
        for (const key of ["commit", "commitpush", "commitsync", "amend"]) {
            const choice = button(
                names[key],
                null,
                "",
                mode === key ? "check" : null,
            );
            choice.onclick = () => {
                mode = key;
                labelButton(primary, names[key]).lastChild.textContent = names[key];
                primary.lastChild.title = names[key];
                closeLayer();
            };
            menu.append(choice);
        }
    });
    composer.append(draft, append(node("div", null, "scm-split"), primary, arrow));
    if (options.ai?.length)
        composer.append(
            popup(tool("ai", t("Draft with AI", "AI 起草说明")), (menu) => {
                menu.append(node("strong", t("Send changes to", "将改动发送给")));
                for (const name of options.ai)
                    menu.append(
                        button(name, async () => {
                            const diff = await call("draftdiff");
                            if (!diff) throw new Error("clean");
                            draft.value = await call("generate", {
                                name,
                                message: diff.slice(0, 32000),
                            });
                            draft.oninput();
                        }),
                    );
            }),
        );
    async function branches(menu) {
        const list = node("div");
        const filter = search(t("Search branches", "搜索分支"), list);
        menu.append(filter);
        filter.focus();
        const refs = await call("branches");
        if (!menu.isConnected) return;
        const lines = [...refs.local, ...refs.remote];
        menu.append(
            button(
                t("Create and switch…", "新建分支并切换…"),
                async () => {
                    const data = await form(names.branches, [
                        ["name", t("New branch name", "新分支名称"), filter.value],
                        ["value", t("Start at", "起点"), "", [["", "HEAD"], ...lines.map((v) => [v, v])]],
                    ]);
                    await write("branch", data);
                },
                "",
                "plus",
            ),
            list,
        );
        for (const remote of [false, true])
            for (const name of remote ? refs.remote : refs.local) {
                const row = node("div", null, "scm-row");
                const current = !remote && name === status.branch;
                const item = button(
                    name,
                    () => (current ? null : write("switch", { name })),
                    "scm-path",
                    current ? "check" : remote ? "cloud" : "branch",
                );
                item.title = (remote ? t("Remote", "远端") : t("Local", "本地")) + " · " + name;
                row.append(item);
                if (!current)
                    row.append(
                        tool("merge", t("Merge into current branch", "合并到当前分支"), () =>
                            write("merge", { name }),
                        ),
                    );
                if (!remote && !current)
                    row.append(
                        tool("trash", t("Delete local branch", "删除本地分支"), async () => {
                            const del = t("Delete", "删除");
                            await form(t("Delete local branch?", "删除本地分支？"), [], del, name);
                            try {
                                await write("deletebranch", { name, confirmed: true });
                            } catch (e) {
                                if (e.message !== "unmerged") throw e;
                                await form(
                                    t("Delete this unmerged branch?", "删除尚未合并的分支？"),
                                    [],
                                    del,
                                    name,
                                );
                                await write("deletebranch", {
                                    name,
                                    confirmed: true,
                                    flag: true,
                                });
                            }
                        }),
                    );
                list.append(row);
            }
        filter.oninput();
        filter.onkeydown = (e) => {
            if (e.key === "Enter" && !e.isComposing) list.querySelector(".scm-row:not([hidden]) button")?.click();
        };
    }
    async function stash() {
        const data = await form(names.stash, [
            ["message", t("Optional message", "备注（可选）")],
            [
                "include",
                t("Include untracked files", "包含未跟踪文件"),
                "no",
                [
                    ["no", t("No", "否")],
                    ["yes", t("Yes", "是")],
                ],
            ],
        ]);
        await write("stash", {
            message: data.message,
            flag: data.include === "yes",
        });
    }
    function empty(body) {
        if (!body.childElementCount) body.append(node("p", t("No entries", "暂无记录"), "scm-muted"));
    }
    async function stashes(body) {
        const list = (await call("stashes")).trim().split("\n").filter(Boolean);
        for (const line of list) {
            const name = line.split("\t")[0];
            body.append(
                append(
                    node("div", null, "scm-row"),
                    clip(line),
                    tool("check", t("Apply", "应用"), () => write("apply", { name })),
                    tool("undo", t("Pop", "弹出并恢复"), () => write("pop", { name })),
                    tool("trash", t("Delete", "删除"), async () => {
                        await form(
                            t("Permanently delete stash?", "永久删除这条贮藏？"),
                            [],
                            t("Delete", "删除"),
                            line,
                        );
                        await write("drop", { name, confirmed: true });
                    }),
                ),
            );
        }
        empty(body);
    }
    function localizedAge(date, fallback) {
        if (!options.zh) return fallback;
        const minutes = Math.max(0, Math.round((Date.now() - Date.parse(date)) / 60000));
        if (minutes < 1) return "刚刚";
        if (minutes < 60) return minutes + " 分钟前";
        if (minutes < 1440) return Math.floor(minutes / 60) + " 小时前";
        return Math.floor(minutes / 1440) + " 天前";
    }
    async function history(body) {
        const [recent, pending] = await Promise.all([
            call("history"),
            status.upstream && status.ahead ? call("pending") : [],
        ]);
        const seen = new Set();
        for (const fields of [pending, recent]) {
            for (let i = 0; i + 5 < fields.length; i += 6) {
                const [hash, author, date, relative, refs, title] = fields.slice(i, i + 6);
                if (seen.has(hash)) continue;
                seen.add(hash);
                const outgoing = fields === pending;
                const label = (outgoing ? "↑ " : "") + title;
                const entry = button(label, null, "scm-commit");
                const meta = author + " · " + localizedAge(date, relative) + " · " + hash.slice(0, 8);
                entry.append(clip(meta + (refs ? " · " + refs : ""), "scm-meta"));
                entry.title = [label, meta, date, refs].join("\n");
                const files = node("div", null, "scm-nest");
                const render = async () => {
                    const open = expanded.has(hash);
                    files.hidden = !open;
                    entry.setAttribute("aria-expanded", String(open));
                    if (!open || files.childElementCount) return;
                    try {
                        const reqEpoch = epoch;
                        const reqRoot = status?.root || "";
                        if (!commits.has(hash)) {
                            const list = await call("files", { name: hash });
                            if (reqEpoch !== epoch || (status?.root || "") !== reqRoot) return;
                            commits.set(hash, list);
                        }
                        if (!files.isConnected || files.childElementCount) return;
                        for (const path of new Set(commits.get(hash)))
                            files.append(fileRow({ path }, "history", hash));
                        empty(files);
                    } catch (e) {
                        files.append(node("p", errors[e.message] || errors.failed));
                    }
                };
                entry.onclick = () => {
                    if (expanded.has(hash)) expanded.delete(hash);
                    else expanded.add(hash);
                    render();
                };
                append(body, entry, files);
                render();
            }
        }
        empty(body);
    }
    async function editRemote(name = "", value = "") {
        const data = await form(names.remotes, [
            ["name", t("Remote name", "远端名称"), name || "origin"],
            ["value", t("Repository address", "仓库地址"), value],
        ]);
        await write(name ? "setremote" : "addremote", data);
    }
    async function remotes(body) {
        for (const [name, url] of Object.entries(await call("remotes"))) {
            body.append(
                append(
                    node("div", null, "scm-row"),
                    clip(name + " · " + url),
                    tool("edit", t("Edit address", "修改地址"), () => editRemote(name, url)),
                    tool("trash", t("Remove remote", "移除远端"), async () => {
                        await form(t("Remove remote?", "移除远端？"), [], t("Remove", "移除"), name);
                        await write("rmremote", { name, confirmed: true });
                    }),
                ),
            );
        }
        empty(body);
    }
    function github(menu) {
        menu.append(node("strong", "GitHub · " + (account || t("Check connection", "查看连接状态"))));
        for (const [op, label] of [
            ["account", t("Check connection", "查看连接状态")],
            ["connect", t("Connect with access token", "使用访问令牌连接")],
            ["forget", t("Clear saved credential", "清除已保存凭据")],
        ]) {
            menu.append(button(label, () => accountAction(op)));
        }
    }
    async function accountAction(op) {
        lastStatus = "";
        if (op === "forget") {
            await call("forget", { confirmed: true });
            account = "";
            return t("Saved credential removed.", "已清除保存的凭据。");
        }
        if (op === "connect") {
            const { token } = await form(
                t("Connect GitHub", "连接 GitHub"),
                [["token", t("Personal access token", "个人访问令牌"), "", null, "password"]],
                t("Connect", "连接"),
                options.host,
            );
            account = await call(op, { token, confirmed: true });
        } else account = await call(op);
        return "GitHub · " + account;
    }
    async function publish() {
        const login = account || t("Personal account", "个人账号");
        const owners = account ? await call("owners") : [];
        const data = await form(
            names.publish,
            [
                ["name", t("Repository name", "仓库名称"), status.root.split(/[/\\]/).pop()],
                ["message", t("Optional description", "简介（可选）")],
                [
                    "value",
                    t("Owner", "所有者"),
                    "",
                    [["", login], ...(owners || []).map((o) => [o.name, o.name])],
                    account
                        ? null
                        : async () => {
                              const user = await call("account");
                              const orgs = await call("owners");
                              account = user;
                              lastStatus = "";
                              return [["", user], ...(orgs || []).map((o) => [o.name, o.name])];
                          },
                ],
                [
                    "visibility",
                    t("Visibility", "可见范围"),
                    "private",
                    [
                        ["private", t("Private", "私有")],
                        ["public", t("Public", "公开")],
                    ],
                ],
            ],
            names.publish,
        );
        if (!account) account = await call("account");
        const url = await write("publish", {
            ...data,
            flag: data.visibility === "public",
            confirmed: true,
        });
        await form(
            t("Published to GitHub", "已发布到 GitHub"),
            [["url", t("Repository URL", "仓库链接"), url]],
            t("Close", "关闭"),
        );
    }
    async function clone(browse) {
        let url = "";
        if (browse) {
            const repos = (await call("repos")) || [];
            const name = await pick(
                "GitHub",
                repos.map((r) => [r.name, r.name]),
                true,
            );
            url = repos.find((r) => r.name === name).url;
        }
        const data = await form(t("Clone repository", "克隆仓库"), [
            ["value", t("Repository address", "仓库地址"), url],
            [
                "name",
                t("New folder name", "新目录名称"),
                url
                    .split("/")
                    .pop()
                    .replace(/\.git$/, ""),
            ],
            ["cwd", t("Parent directory", "目标父目录"), status?.cwd || cwd],
        ]);
        await changeDir(await write("clone", data));
    }
    const folderTitle = t("Choose project folder…", "选择项目文件夹…");
    function folders(menu) {
        if (options.chooseFolder)
            menu.append(
                button(
                    t("Open folder…", "打开文件夹…"),
                    async () => {
                        const path = await options.chooseFolder();
                        if (path) await changeDir(path);
                    },
                    "",
                    "folder",
                ),
            );
        const directories = options.directories?.() || [];
        if (directories.length) menu.append(node("strong", t("Open in workspace", "工作区目录")));
        for (const path of directories) menu.append(button(path, () => changeDir(path), "", "folder"));
        menu.append(
            button(
                t("Enter path…", "输入路径…"),
                async () => {
                    const data = await form(t("Project folder", "项目目录"), [
                        ["path", t("Path", "路径"), cwd || status?.cwd],
                    ]);
                    if (!data.path.trim()) throw new Error("directory");
                    await changeDir(data.path);
                },
                "",
                "edit",
            ),
        );
    }
    function draw() {
        const path = status?.root || status?.cwd || cwd;
        const title = clip(path.split(/[/\\]/).pop() || path);
        title.title = path;
        const host = clip(options.host, "scm-host");
        const hub = popup(tool("github", "GitHub"), github);
        hub.title = t("GitHub account · Check connection", "GitHub 账号 · 查看连接状态");
        if (account) {
            hub.classList.add("scm-connected");
            labelButton(hub, "GitHub · " + account);
        }
        location.replaceChildren(host, title, popup(tool("folder", t("Change folder", "切换目录")), folders));
        if (status?.root)
            for (const op of ["pull", "push", "fetch"]) location.append(tool(op, names[op], () => write(op)));
        location.append(
            tool("refresh", t("Refresh", "刷新"), () => {
                lastStatus = "";
            }),
            hub,
        );
        branch.replaceChildren();
        composer.hidden = !status?.root;
        if (options.review) options.review.hidden = !status?.root;
        if (!status) {
            if (options.onReconnect)
                branch.append(button(t("Update remote helper", "更新远程组件"), options.onReconnect));
            return;
        }
        branch.classList.toggle("scm-empty", !status.root);
        if (!status.root) {
            const actions = node("div", null, "scm-start");
            append(
                actions,
                icon("branch"),
                node("h3", t("Source Control", "源代码管理")),
                clip(path, "scm-muted"),
                node("p", t("This folder has no Git repository.", "此目录尚未建立 Git 仓库。")),
                popup(button(folderTitle, null, "scm-primary", "folder"), folders),
                button(t("Initialize repository", "初始化仓库"), () => write("init"), "", "plus"),
                button(t("Clone repository", "克隆仓库"), () => clone(false), "", "pull"),
                button(t("Clone from GitHub", "从 GitHub 克隆"), () => clone(true), "", "github"),
            );
            branch.append(actions);
        } else {
            const counts = "↓" + (status.behind || 0) + " ↑" + (status.ahead || 0);
            const ref = popup(button(status.branch || "HEAD", null, "scm-ref", "branch"), branches);
            ref.append(node("small", counts));
            ref.title = [status.branch || "HEAD", status.upstream, counts].filter(Boolean).join(" · ");
            const op = status.upstream ? "sync" : status.remotes?.length ? "publishbranch" : "publish";
            branch.append(
                ref,
                button(
                    names[op] + (op === "sync" ? " " + counts : ""),
                    op === "sync" ? () => write("sync") : publishBranch,
                    "scm-sync",
                    op === "sync" ? "sync" : "cloud",
                ),
            );
        }
        drawChanges();
        drawDetail();
    }
    draw();
    options.onReady?.(refresh, () => {
        draft.focus();
        return doc.activeElement === draft;
    });
    refresh();
    const timer = setInterval(() => {
        if (!disposed && !busy && !doc.hidden) refresh();
    }, 3500);
    return () => {
        disposed = true;
        epoch++;
        clearInterval(timer);
        doc.removeEventListener("pointerdown", outside, true);
        doc.removeEventListener("keydown", keys, true);
        dismiss();
        root.remove();
    };
}
globalThis.mountGitWorkspace = mountGitWorkspace;
