// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0
// Pure DOM construction: all remote filenames, paths, and file contents use textContent or value.
(function () {
    const ICONS = {
        folder: "M3 6.5A1.5 1.5 0 0 1 4.5 5h3.6l1.7 1.8h9.7A1.5 1.5 0 0 1 21 8.3v9.2a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z",
        file: "M6 3h8l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zm8 0v4h4",
        code: "M9 9 5 12l4 3m6-6 4 3-4 3M13.5 7l-3 10",
        image: "M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm4.5 4.5a1.5 1.5 0 1 0 0 .01zM21 15l-4.5-4.5L7 19",
        up: "M12 19V5m-6 6 6-6 6 6",
        home: "M3 10.5 12 3l9 7.5M5.5 9v10.5h13V9",
        refresh: "M20 11a8 8 0 1 0 2 5.3M20 4v7h-7",
        upload: "M12 16V4m-5 5 5-5 5 5M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2",
        download: "M12 4v12m-5-5 5 5 5-5M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2",
        plus: "M12 5v14M5 12h14",
        more: "M5 12h.01M12 12h.01M19 12h.01",
        back: "M19 12H5m6-6-6 6 6 6",
        copy: "M9 9h10v11H9zM5 15H4V4h10v1",
        terminal: "M4 6l6 6-6 6m8 0h8",
        edit: "M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3z",
        eye: "M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12zm10 2.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
        path: "M4 7h16M4 12h10M4 17h16",
        close: "M6 6l12 12M18 6 6 18",
    };

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text != null) node.textContent = text;
        return node;
    }

    function icon(name, className) {
        const ns = "http://www.w3.org/2000/svg";
        const svg = document.createElementNS(ns, "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("aria-hidden", "true");
        if (className) svg.setAttribute("class", className);
        const p = document.createElementNS(ns, "path");
        p.setAttribute("d", ICONS[name] || ICONS.file);
        svg.appendChild(p);
        return svg;
    }

    function formatSize(bytes) {
        if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return "";
        if (bytes < 1024) return bytes + " B";
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1).replace(/\.0$/, "") + " KB";
        if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, "") + " MB";
        return (bytes / (1024 * 1024 * 1024)).toFixed(2) + " GB";
    }

    function formatTime(ms, zh) {
        if (!ms || !Number.isFinite(ms)) return "";
        try {
            const d = new Date(ms);
            const pad = (n) => String(n).padStart(2, "0");
            const now = new Date();
            if (d.getFullYear() === now.getFullYear()) {
                return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
            }
            return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        } catch {
            return zh ? "未知时间" : "Unknown time";
        }
    }

    function formatShortPath(fullPath, home, platform) {
        if (!fullPath) return "~";
        if (!home) return fullPath;
        if (platform === "windows") {
            const fp = fullPath.replace(/\//g, "\\");
            const hp = home.replace(/\//g, "\\").replace(/\\+$/, "");
            if (fp.toLowerCase() === hp.toLowerCase()) return "~";
            if (fp.toLowerCase().startsWith(hp.toLowerCase() + "\\")) {
                return "~" + fp.slice(hp.length);
            }
            return fp;
        }
        const hp = home.replace(/\/+$/, "");
        if (hp && fullPath === hp) return "~";
        if (hp && fullPath.startsWith(hp + "/")) return "~" + fullPath.slice(hp.length);
        return fullPath;
    }

    function quoteForShell(targetPath, platform) {
        if (!targetPath) return "";
        if (platform === "windows") {
            if (/^[A-Za-z0-9_.:\\/-]+$/.test(targetPath)) return targetPath;
            return "'" + targetPath.replace(/'/g, "''") + "'";
        }
        if (/^[A-Za-z0-9_./:@+-]+$/.test(targetPath)) return targetPath;
        return "'" + targetPath.replace(/'/g, "'\\''") + "'";
    }

    function buildBreadcrumbs(fullPath, platform) {
        if (!fullPath) return [];
        if (platform === "windows") {
            const norm = fullPath.replace(/\//g, "\\");
            if (/^[A-Za-z]:/.test(norm)) {
                const drive = norm.slice(0, 2).toUpperCase();
                const rest = norm.slice(2).replace(/^\\+/, "");
                const segments = rest ? rest.split(/\\+/).filter(Boolean) : [];
                const crumbs = [{ label: drive, path: drive + "\\" }];
                let acc = drive;
                for (const seg of segments) {
                    acc += "\\" + seg;
                    crumbs.push({ label: seg, path: acc });
                }
                return crumbs;
            }
            const uncMatch = /^\\\\([^\\]+)\\([^\\]+)(.*)$/.exec(norm);
            if (uncMatch) {
                const root = `\\\\${uncMatch[1]}\\${uncMatch[2]}`;
                const rest = (uncMatch[3] || "").replace(/^\\+/, "");
                const segments = rest ? rest.split(/\\+/).filter(Boolean) : [];
                const crumbs = [{ label: root, path: root }];
                let acc = root;
                for (const seg of segments) {
                    acc += "\\" + seg;
                    crumbs.push({ label: seg, path: acc });
                }
                return crumbs;
            }
        }
        const clean = fullPath.replace(/\/+$/, "") || "/";
        if (clean === "/") return [{ label: "/", path: "/" }];
        const segments = clean.split("/").filter(Boolean);
        const crumbs = [{ label: "/", path: "/" }];
        let acc = "";
        for (const seg of segments) {
            acc += "/" + seg;
            crumbs.push({ label: seg, path: acc });
        }
        return crumbs;
    }

    function appendInlineMarkdown(parent, text) {
        const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;
        let last = 0;
        let match;
        while ((match = pattern.exec(text)) !== null) {
            if (match.index > last) {
                parent.appendChild(document.createTextNode(text.slice(last, match.index)));
            }
            const token = match[0];
            if (token.startsWith("`")) {
                parent.appendChild(el("code", "", token.slice(1, -1)));
            } else if (token.startsWith("**")) {
                parent.appendChild(el("strong", "", token.slice(2, -2)));
            } else if (token.startsWith("*")) {
                parent.appendChild(el("em", "", token.slice(1, -1)));
            } else if (token.startsWith("[")) {
                const closeBracket = token.indexOf("](");
                const label = token.slice(1, closeBracket);
                const url = token.slice(closeBracket + 2, -1);
                const span = el("span", "");
                span.appendChild(el("strong", "", label));
                span.appendChild(document.createTextNode(" "));
                span.appendChild(el("code", "", url));
                parent.appendChild(span);
            }
            last = match.index + token.length;
        }
        if (last < text.length) {
            parent.appendChild(document.createTextNode(text.slice(last)));
        }
    }

    function renderMarkdownDOM(source) {
        const wrap = el("div", "xfb-md");
        const lines = (source || "").replace(/\r\n/g, "\n").split("\n");
        let i = 0;
        while (i < lines.length) {
            const line = lines[i];
            if (!line.trim()) {
                i++;
                continue;
            }
            if (line.startsWith("```")) {
                const codeLines = [];
                i++;
                while (i < lines.length && !lines[i].startsWith("```")) {
                    codeLines.push(lines[i]);
                    i++;
                }
                if (i < lines.length) i++;
                const pre = el("pre");
                pre.appendChild(el("code", "", codeLines.join("\n")));
                wrap.appendChild(pre);
                continue;
            }
            const headingMatch = /^(#{1,4})\s+(.*)$/.exec(line);
            if (headingMatch) {
                const level = headingMatch[1].length;
                const h = el("h" + level);
                appendInlineMarkdown(h, headingMatch[2]);
                wrap.appendChild(h);
                i++;
                continue;
            }
            if (line.startsWith(">")) {
                const quoteLines = [];
                while (i < lines.length && lines[i].startsWith(">")) {
                    quoteLines.push(lines[i].replace(/^>\s?/, ""));
                    i++;
                }
                const bq = el("blockquote");
                appendInlineMarkdown(bq, quoteLines.join(" "));
                wrap.appendChild(bq);
                continue;
            }
            if (/^\s*[-*+]\s+/.test(line)) {
                const ul = el("ul");
                while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
                    const li = el("li");
                    appendInlineMarkdown(li, lines[i].replace(/^\s*[-*+]\s+/, ""));
                    ul.appendChild(li);
                    i++;
                }
                wrap.appendChild(ul);
                continue;
            }
            if (/^\s*\d+\.\s+/.test(line)) {
                const ol = el("ol");
                while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
                    const li = el("li");
                    appendInlineMarkdown(li, lines[i].replace(/^\s*\d+\.\s+/, ""));
                    ol.appendChild(li);
                    i++;
                }
                wrap.appendChild(ol);
                continue;
            }
            if (line.includes("|") && i + 1 < lines.length && /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])) {
                const splitCells = (row) =>
                    row
                        .trim()
                        .replace(/^\||\|$/g, "")
                        .split("|")
                        .map((c) => c.trim());
                const table = el("table");
                const thead = el("thead");
                const trHead = el("tr");
                for (const cell of splitCells(line)) {
                    const th = el("th");
                    appendInlineMarkdown(th, cell);
                    trHead.appendChild(th);
                }
                thead.appendChild(trHead);
                table.appendChild(thead);
                i += 2;
                const tbody = el("tbody");
                while (i < lines.length && lines[i].includes("|") && lines[i].trim()) {
                    const tr = el("tr");
                    for (const cell of splitCells(lines[i])) {
                        const td = el("td");
                        appendInlineMarkdown(td, cell);
                        tr.appendChild(td);
                    }
                    tbody.appendChild(tr);
                    i++;
                }
                table.appendChild(tbody);
                wrap.appendChild(table);
                continue;
            }
            const paraLines = [];
            while (
                i < lines.length &&
                lines[i].trim() &&
                !lines[i].startsWith("```") &&
                !/^(#{1,4})\s+/.test(lines[i]) &&
                !lines[i].startsWith(">") &&
                !/^\s*([-*+]|\d+\.)\s+/.test(lines[i])
            ) {
                paraLines.push(lines[i]);
                i++;
            }
            const p = el("p");
            appendInlineMarkdown(p, paraLines.join(" "));
            wrap.appendChild(p);
        }
        return wrap;
    }

    function errorMessage(code, zh) {
        switch (code) {
            case "auth":
                return zh
                    ? "此设备的凭据已被主机撤销或拒绝（401），操作已中止。请在主机重新登记设备。"
                    : "Device credential was revoked or rejected by the host (401). Re-enroll this device on the host.";
            case "confirm":
                return zh ? "需要明确确认远端主机写入操作。" : "Explicit host write confirmation is required.";
            case "notfound":
                return zh ? "远端目录或文件不存在，请刷新后重试。" : "Remote file or folder does not exist. Refresh and try again.";
            case "notdir":
                return zh ? "所选路径不是文件夹。" : "The target path is not a directory.";
            case "directory":
                return zh ? "目标路径是文件夹，无法按文件打开或覆盖。" : "Target is a folder and cannot be opened or overwritten as a file.";
            case "exists":
                return zh ? "同名文件或文件夹已存在。" : "A file or folder with this name already exists.";
            case "denied":
                return zh ? "没有权限访问或修改该路径。" : "Permission denied on remote host.";
            case "size":
                return zh ? "文件体积超出在线编辑上限（512 KB）。" : "File exceeds the online text editor limit (512 KB).";
            case "binary":
                return zh ? "检测到二进制内容，无法作为 UTF-8 文本编辑。" : "Binary content cannot be edited as UTF-8 text.";
            case "conflict":
            case "stale":
                return zh ? "远端文件已被外部修改，请检查最新版本。" : "File changed on the host; review the latest version.";
            case "tls":
                return zh ? "TLS 证书校验失败，请核对主机地址和受信任证书。" : "TLS certificate verification failed.";
            case "network":
                return zh ? "网络连接中断或主机不可达，请检查局域网 / Tailscale 后重试。" : "Network unreachable or timed out. Check LAN / Tailscale and retry.";
            case "notempty":
                return zh ? "文件夹非空。" : "Directory is not empty.";
            case "invalid":
                return zh ? "无效的路径或文件名。" : "Invalid path or file name.";
            default:
                return zh ? "无法访问远端主机文件服务，请确认主机在线且连接有效。" : "Remote file service unavailable. Verify the host connection.";
        }
    }

    globalThis.mountFilesWorkspace = function mountFilesWorkspace(container, options, transport) {
        const zh = Boolean(options.zh);
        const t = (en, cn) => (zh ? cn : en);
        const touch = options.touch !== false;
        const hostLabel = options.host || t("Remote host", "远程主机");
        const confirmWrites = Boolean(options.confirmWrites);
        const hasTerminal = Boolean(options.hasTerminal);

        const savedDraft = options.draft && typeof options.draft === "object" ? options.draft : null;

        const state = {
            platform: options.platform || "posix",
            home: "",
            drives: [],
            path: savedDraft?.dir || options.cwd || "",
            parent: "",
            entries: [],
            hiddenCount: 0,
            showHidden: Boolean(savedDraft?.showHidden),
            filter: "",
            pathBarOpen: false,
            pathInput: "",
            loading: false,
            viewing: false,
            selected: null,
            readData: null,
            viewMode: "preview",
            zoom: 1,
            draftPath: savedDraft?.path || "",
            draftText: savedDraft?.text ?? null,
            draftExpectedSha: savedDraft?.expectedSha256 || "",
            conflict: null,
            notice: "",
            error: "",
            lastUploaded: null,
            transfer: null,
            sheet: null,
        };

        const root = el("div", "xfb" + (touch ? " xfb-touch" : ""));
        container.textContent = "";
        container.appendChild(root);

        function syncDraft(path, text, expectedSha256) {
            state.draftPath = path || "";
            state.draftText = text;
            state.draftExpectedSha = expectedSha256 || "";
            const payload =
                text == null
                    ? null
                    : {
                          dir: state.path || "",
                          showHidden: Boolean(state.showHidden),
                          path: state.draftPath,
                          text,
                          expectedSha256: state.draftExpectedSha,
                      };
            options.onDraft?.(payload);
            transport({ op: "draft", value: payload }).catch(() => {});
        }

        function hasUnsavedDraft() {
            if (state.draftText == null || !state.draftPath) return false;
            if (state.readData?.missingOnHost || state.readData?.readError) return true;
            return (
                state.selected != null &&
                state.draftPath === state.selected.path &&
                state.readData != null &&
                state.draftText !== (state.readData.text ?? "")
            );
        }

        async function callHost(req, needsWriteConfirm, summaryText) {
            if (needsWriteConfirm && confirmWrites && !req.confirmed) {
                const ok = await askConfirmSheet(
                    t("Confirm change on host", "确认修改远端主机文件"),
                    summaryText || `${hostLabel} · ${req.path || req.dir || state.path}`,
                    t("Confirm", "确认执行")
                );
                if (!ok) return { cancelled: true };
                req = { ...req, confirmed: true };
            } else if (needsWriteConfirm) {
                req = { ...req, confirmed: true };
            }
            const res = await transport(req);
            if (!res || res.error) {
                state.error = errorMessage(res?.error || "unavailable", zh);
                render();
                return { error: res?.error || "unavailable" };
            }
            return { data: res.data };
        }

        function askConfirmSheet(title, description, confirmLabel, danger = false) {
            return new Promise((resolve) => {
                state.sheet = {
                    renderSheet(box) {
                        box.appendChild(el("h4", "", title));
                        box.appendChild(el("p", "", description));
                        const row = el("div", "xfb-sheet-row");
                        const cancelBtn = el("button", "xfb-outlined", t("Cancel", "取消"));
                        cancelBtn.onclick = () => {
                            state.sheet = null;
                            render();
                            resolve(false);
                        };
                        const okBtn = el("button", danger ? "xfb-danger" : "xfb-primary", confirmLabel);
                        okBtn.onclick = () => {
                            state.sheet = null;
                            render();
                            resolve(true);
                        };
                        row.append(cancelBtn, okBtn);
                        box.appendChild(row);
                    },
                    onCancel: () => resolve(false),
                };
                render();
            });
        }

        function askInputSheet(title, label, initialValue, confirmLabel) {
            return new Promise((resolve) => {
                let current = initialValue || "";
                state.sheet = {
                    renderSheet(box) {
                        box.appendChild(el("h4", "", title));
                        box.appendChild(el("p", "", label));
                        const input = el("input");
                        input.type = "text";
                        input.value = current;
                        input.oninput = () => {
                            current = input.value;
                        };
                        input.onkeydown = (e) => {
                            if (e.key === "Enter" && current.trim()) {
                                state.sheet = null;
                                render();
                                resolve(current.trim());
                            }
                        };
                        box.appendChild(input);
                        const row = el("div", "xfb-sheet-row");
                        const cancelBtn = el("button", "xfb-outlined", t("Cancel", "取消"));
                        cancelBtn.onclick = () => {
                            state.sheet = null;
                            render();
                            resolve(null);
                        };
                        const okBtn = el("button", "xfb-primary", confirmLabel);
                        okBtn.onclick = () => {
                            if (!current.trim()) return;
                            state.sheet = null;
                            render();
                            resolve(current.trim());
                        };
                        row.append(cancelBtn, okBtn);
                        box.appendChild(row);
                        setTimeout(() => input.focus(), 20);
                    },
                    onCancel: () => resolve(null),
                };
                render();
            });
        }

        function askDuplicateUploadSheet(fileName, existingSize, suggestedName) {
            return new Promise((resolve) => {
                let renameValue = suggestedName || fileName + ".copy";
                state.sheet = {
                    renderSheet(box) {
                        box.appendChild(el("h4", "", t("File already exists", "远端已存在同名文件")));
                        box.appendChild(
                            el(
                                "p",
                                "",
                                zh
                                    ? `当前目录已存在 "${fileName}"（${formatSize(existingSize)}）。请选择改名上传、跳过或确认覆盖：`
                                    : `"${fileName}" (${formatSize(existingSize)}) already exists in this folder. Rename, skip, or overwrite:`
                            )
                        );
                        const input = el("input");
                        input.type = "text";
                        input.value = renameValue;
                        input.setAttribute("aria-label", t("New file name", "新文件名"));
                        input.oninput = () => {
                            renameValue = input.value;
                        };
                        box.appendChild(input);

                        const actions = el("div", "xfb-sheet-actions");
                        const renameBtn = el("button", "xfb-primary", t("Upload with new name", "按新名称上传"));
                        renameBtn.onclick = () => {
                            if (!renameValue.trim()) return;
                            state.sheet = null;
                            render();
                            resolve({ policy: "rename", newName: renameValue.trim() });
                        };
                        const skipBtn = el("button", "xfb-outlined", t("Skip this file", "跳过此文件"));
                        skipBtn.onclick = () => {
                            state.sheet = null;
                            render();
                            resolve({ policy: "skip" });
                        };
                        const overwriteBtn = el("button", "xfb-danger", t("Confirm overwrite", "确认覆盖原文件"));
                        overwriteBtn.onclick = () => {
                            state.sheet = null;
                            render();
                            resolve({ policy: "overwrite" });
                        };
                        actions.append(renameBtn, skipBtn, overwriteBtn);
                        box.appendChild(actions);
                    },
                    onCancel: () => resolve({ policy: "skip" }),
                };
                render();
            });
        }

        let listSeq = 0;
        let readSeq = 0;
        let initialDraftAttempted = false;

        async function loadDirectory(targetPath) {
            const seq = ++listSeq;
            state.loading = true;
            state.error = "";
            render();
            const res = await transport({
                op: "list",
                path: targetPath != null ? targetPath : state.path,
                showHidden: state.showHidden,
            });
            if (seq !== listSeq) return;
            state.loading = false;
            if (!res || res.error) {
                state.error = errorMessage(res?.error || "unavailable", zh);
                render();
                return;
            }
            const data = res.data || {};
            const prevPath = state.path;
            state.platform = data.platform || state.platform;
            state.home = data.home || state.home;
            state.drives = Array.isArray(data.drives) ? data.drives : state.drives;
            state.path = data.path || targetPath || "";
            if (prevPath && state.path && prevPath !== state.path) {
                state.filter = "";
            }
            state.parent = data.parent || "";
            state.entries = Array.isArray(data.entries) ? data.entries : [];
            state.hiddenCount = data.hiddenCount || 0;
            state.pathInput = state.path;

            const short = formatShortPath(state.path, state.home, state.platform);
            options.onTitleChange?.(`${hostLabel} · ${short}`);
            transport({ op: "cwdChanged", path: state.path, shortPath: short }).catch(() => {});

            const isSameDirRefresh = !prevPath || state.path === prevPath;
            const filePresentInDir = Boolean(
                state.draftPath && state.entries.some((e) => !e.isDir && e.path === state.draftPath)
            );
            const hasUnrecoveredSelectedDraft = Boolean(
                state.selected &&
                    state.selected.path === state.draftPath &&
                    (state.readData?.missingOnHost || state.readData?.readError)
            );
            const shouldRestoreDraft =
                Boolean(state.draftPath && state.draftText != null) &&
                (!initialDraftAttempted ||
                    (isSameDirRefresh && hasUnrecoveredSelectedDraft) ||
                    (!state.selected && filePresentInDir));
            if (shouldRestoreDraft) {
                initialDraftAttempted = true;
                const match = state.entries.find((e) => !e.isDir && e.path === state.draftPath) || {
                    path: state.draftPath,
                    name: state.draftPath.split(/[\\/]/).pop() || state.draftPath,
                    isDir: false,
                };
                await openEntry(match, true);
                return;
            }
            render();
        }

        async function openEntry(entry, restoreDraft = false) {
            if (entry.isDir) {
                readSeq++;
                state.selected = null;
                state.readData = null;
                state.viewing = false;
                state.filter = "";
                await loadDirectory(entry.path);
                return;
            }
            if (!restoreDraft && hasUnsavedDraft()) {
                const discard = await askConfirmSheet(
                    t("Discard unsaved changes?", "放弃未保存的编辑草稿？"),
                    state.selected.name,
                    t("Discard", "放弃草稿"),
                    true
                );
                if (!discard) return;
                syncDraft("", null, "");
            }
            const seq = ++readSeq;
            state.loading = true;
            state.error = "";
            state.conflict = null;
            render();
            const res = await transport({ op: "read", path: entry.path, preview: true });
            if (seq !== readSeq) return;
            state.loading = false;
            if (!res || res.error) {
                if (restoreDraft && state.draftPath === entry.path && state.draftText != null) {
                    const missingOnHost = res?.error === "notfound";
                    state.selected = entry;
                    state.readData = {
                        entry,
                        kind: "text",
                        mimeType: "text/plain",
                        text: "",
                        sha256: "",
                        editable: true,
                        missingOnHost,
                        readError: res?.error || "unavailable",
                    };
                    state.viewing = true;
                    state.viewMode = "edit";
                    state.zoom = 1;
                    state.error = "";
                    render();
                    return;
                }
                state.error = errorMessage(res?.error || "unavailable", zh);
                render();
                return;
            }
            state.selected = res.data.entry || entry;
            state.readData = res.data;
            state.viewing = true;
            state.zoom = 1;
            if (restoreDraft && state.draftPath === state.selected.path && state.draftText != null) {
                state.viewMode = "edit";
            } else {
                state.viewMode = "preview";
            }
            render();
        }

        function enterEditMode() {
            if (!state.readData || !state.readData.editable) return;
            state.conflict = null;
            state.viewMode = "edit";
            if (state.draftPath !== state.selected.path || state.draftText == null) {
                syncDraft(state.selected.path, state.readData.text || "", state.readData.sha256 || "");
            }
            render();
        }

        async function saveCurrentEdit(conflictPolicy = "") {
            if (!state.selected || state.draftText == null) return;
            const summary = `${hostLabel} · ${state.selected.path}`;
            const expected = state.draftExpectedSha || state.readData?.sha256 || "";
            const { data, error, cancelled } = await callHost(
                {
                    op: "save",
                    path: state.selected.path,
                    text: state.draftText,
                    expectedSha256: expected,
                    conflictPolicy,
                },
                true,
                summary
            );
            if (cancelled || error || !data) return;

            if (data.conflict) {
                state.conflict = data;
                render();
                return;
            }
            if (data.savedCopy && data.entry) {
                state.conflict = null;
                syncDraft("", null, "");
                state.notice = zh
                    ? `已另存恢复副本：${data.entry.name}`
                    : `Saved recovery copy: ${data.entry.name}`;
                await loadDirectory(state.path);
                await openEntry(data.entry, false);
                return;
            }
            state.conflict = null;
            const savedText = state.draftText;
            state.selected = data.entry || state.selected;
            state.readData = {
                ...state.readData,
                entry: state.selected,
                text: savedText,
                sha256: data.sha256 || state.readData.sha256,
            };
            syncDraft("", null, "");
            state.viewMode = "preview";
            state.notice = zh ? `已保存 ${state.selected.name}` : `Saved ${state.selected.name}`;
            await loadDirectory(state.path);
        }

        function suggestSaveAsName(fileName) {
            const base = fileName || "draft.txt";
            const dot = base.lastIndexOf(".");
            if (dot > 0 && dot < base.length - 1) {
                return `${base.slice(0, dot)}-copy${base.slice(dot)}`;
            }
            return `${base}-copy`;
        }

        async function saveDraftAsNewFile() {
            if (!state.selected || state.draftText == null) return;
            const newName = await askInputSheet(
                t("Save draft as new file", "将草稿另存为新文件"),
                state.path || "~",
                suggestSaveAsName(state.selected.name),
                t("Save as", "另存为")
            );
            if (!newName) return;
            const summary = `${hostLabel} · ${newName}`;
            const { data, error, cancelled } = await callHost(
                {
                    op: "save",
                    path: state.selected.path,
                    text: state.draftText,
                    expectedSha256: state.draftExpectedSha || state.readData?.sha256 || "",
                    conflictPolicy: "copy",
                    newName,
                },
                true,
                summary
            );
            if (cancelled || error || !data) return;
            if (data.entry) {
                state.conflict = null;
                syncDraft("", null, "");
                state.notice = zh ? `已另存为 ${data.entry.name}` : `Saved as ${data.entry.name}`;
                await loadDirectory(state.path);
                await openEntry(data.entry, false);
            }
        }

        async function discardCurrentDraft() {
            if (!state.selected) return;
            if (hasUnsavedDraft()) {
                const ok = await askConfirmSheet(
                    t("Discard unsaved edits?", "放弃未保存的编辑？"),
                    state.selected.name,
                    t("Discard", "放弃草稿"),
                    true
                );
                if (!ok) return;
            }
            const wasMissing = Boolean(state.readData?.missingOnHost || state.readData?.readError);
            syncDraft("", null, "");
            state.conflict = null;
            if (wasMissing) {
                state.selected = null;
                state.readData = null;
                state.viewing = false;
                state.viewMode = "preview";
            } else {
                state.viewMode = "preview";
            }
            render();
        }

        async function reloadSelectedFromHost() {
            if (!state.selected) return;
            syncDraft("", null, "");
            state.conflict = null;
            await openEntry(state.selected, false);
        }

        async function copyRemotePath(targetPath) {
            if (!targetPath) return;
            await transport({ op: "copyPath", path: targetPath }).catch(() => {});
            try {
                await navigator.clipboard?.writeText(targetPath);
            } catch {}
            state.notice = zh ? `已复制远端路径：${targetPath}` : `Copied remote path: ${targetPath}`;
            render();
        }

        async function insertPathIntoTerminal(targetPath) {
            if (!targetPath) return;
            const quoted = quoteForShell(targetPath, state.platform);
            const res = await transport({ op: "insertPath", path: targetPath, quotedPath: quoted });
            if (res?.error) {
                state.error = errorMessage(res.error, zh);
            } else {
                state.notice = zh ? `已插入路径到当前终端：${quoted}` : `Inserted into terminal: ${quoted}`;
            }
            render();
        }

        async function triggerNativeUpload(source) {
            state.error = "";
            if (confirmWrites) {
                const ok = await askConfirmSheet(
                    t("Upload files to remote host", "上传文件到远端当前目录"),
                    `${hostLabel} · ${state.path}`,
                    t("Choose files", "选择并上传")
                );
                if (!ok) return;
            }
            const res = await transport({
                op: "pickUpload",
                source,
                dir: state.path,
                confirmed: true,
            });
            if (res?.error) {
                state.error = errorMessage(res.error, zh);
                render();
            }
        }

        async function triggerNativeDownload(entry, mode = "save") {
            if (!entry || entry.isDir) return;
            state.error = "";
            state.transfer = {
                id: "dl-" + Date.now(),
                kind: "download",
                name: entry.name,
                done: 0,
                total: entry.size || 0,
            };
            render();
            const res = await transport({
                op: "download",
                path: entry.path,
                name: entry.name,
                size: entry.size || 0,
                mimeType: entry.mimeType || "application/octet-stream",
                mode,
            });
            if (res?.cancelled) {
                state.transfer = null;
                state.notice = t("Download cancelled.", "已取消下载。");
                render();
                return;
            }
            if (!res || res.error) {
                state.transfer = {
                    ...state.transfer,
                    error: errorMessage(res?.error || "unavailable", zh),
                    retryFn: () => triggerNativeDownload(entry, mode),
                };
                render();
                return;
            }
            state.transfer = null;
            if (res.savedPath) {
                state.notice = zh ? `已保存到本机：${res.savedPath}` : `Saved to device: ${res.savedPath}`;
            } else {
                state.notice = zh ? `已下载 ${entry.name}` : `Downloaded ${entry.name}`;
            }
            render();
        }

        function openUploadMenu() {
            state.sheet = {
                renderSheet(box) {
                    box.appendChild(el("h4", "", t("Upload to current folder", "上传到远端当前目录")));
                    box.appendChild(el("p", "", `${hostLabel} · ${state.path}`));
                    const actions = el("div", "xfb-sheet-actions");
                    const photosBtn = el("button", "", t("Photos & Screenshots", "从系统相册选择（照片 / 截图）"));
                    photosBtn.prepend(icon("image"));
                    photosBtn.onclick = () => {
                        state.sheet = null;
                        render();
                        triggerNativeUpload("photos");
                    };
                    const filesBtn = el("button", "", t("Browse Device Files", "从系统文件选择器选择"));
                    filesBtn.prepend(icon("upload"));
                    filesBtn.onclick = () => {
                        state.sheet = null;
                        render();
                        triggerNativeUpload("files");
                    };
                    actions.append(photosBtn, filesBtn);
                    box.appendChild(actions);
                    const row = el("div", "xfb-sheet-row");
                    const cancelBtn = el("button", "xfb-outlined", t("Cancel", "取消"));
                    cancelBtn.onclick = () => {
                        state.sheet = null;
                        render();
                    };
                    row.appendChild(cancelBtn);
                    box.appendChild(row);
                },
            };
            render();
        }

        function openCreateMenu() {
            state.sheet = {
                renderSheet(box) {
                    box.appendChild(el("h4", "", t("Create in current folder", "在当前目录新建")));
                    const actions = el("div", "xfb-sheet-actions");
                    const fileBtn = el("button", "", t("New text file…", "新建文本文件…"));
                    fileBtn.prepend(icon("file"));
                    fileBtn.onclick = async () => {
                        state.sheet = null;
                        const name = await askInputSheet(
                            t("New text file", "新建文本文件"),
                            state.path,
                            "",
                            t("Create", "创建")
                        );
                        if (!name) return;
                        const { data } = await callHost({ op: "newfile", dir: state.path, name }, true, `${hostLabel} · ${state.path}/${name}`);
                        if (data) {
                            await loadDirectory(state.path);
                            await openEntry(data, false);
                            enterEditMode();
                        }
                    };
                    const folderBtn = el("button", "", t("New folder…", "新建文件夹…"));
                    folderBtn.prepend(icon("folder"));
                    folderBtn.onclick = async () => {
                        state.sheet = null;
                        const name = await askInputSheet(
                            t("New folder", "新建文件夹"),
                            state.path,
                            "",
                            t("Create", "创建")
                        );
                        if (!name) return;
                        const { data } = await callHost({ op: "mkdir", dir: state.path, name }, true, `${hostLabel} · ${state.path}/${name}`);
                        if (data) await loadDirectory(state.path);
                    };
                    actions.append(fileBtn, folderBtn);
                    box.appendChild(actions);
                    const row = el("div", "xfb-sheet-row");
                    const cancelBtn = el("button", "xfb-outlined", t("Cancel", "取消"));
                    cancelBtn.onclick = () => {
                        state.sheet = null;
                        render();
                    };
                    row.appendChild(cancelBtn);
                    box.appendChild(row);
                },
            };
            render();
        }

        function openEntryMenu(entry) {
            state.sheet = {
                renderSheet(box) {
                    box.appendChild(el("h4", "", entry.name));
                    box.appendChild(el("p", "", entry.path));
                    const actions = el("div", "xfb-sheet-actions");

                    const copyBtn = el("button", "", t("Copy remote path", "复制远端路径"));
                    copyBtn.prepend(icon("copy"));
                    copyBtn.onclick = () => {
                        state.sheet = null;
                        copyRemotePath(entry.path);
                    };
                    actions.appendChild(copyBtn);

                    if (hasTerminal) {
                        const insertBtn = el("button", "", t("Insert path into terminal", "插入路径到当前终端"));
                        insertBtn.prepend(icon("terminal"));
                        insertBtn.onclick = () => {
                            state.sheet = null;
                            insertPathIntoTerminal(entry.path);
                        };
                        actions.appendChild(insertBtn);
                    }

                    if (!entry.isDir) {
                        const dlBtn = el("button", "", t("Download to this device", "下载保存到本机"));
                        dlBtn.prepend(icon("download"));
                        dlBtn.onclick = () => {
                            state.sheet = null;
                            triggerNativeDownload(entry, "save");
                        };
                        actions.appendChild(dlBtn);

                        const shareBtn = el("button", "", t("Export / Open with…", "导出 / 用其他应用打开"));
                        shareBtn.prepend(icon("upload"));
                        shareBtn.onclick = () => {
                            state.sheet = null;
                            triggerNativeDownload(entry, "share");
                        };
                        actions.appendChild(shareBtn);
                    }

                    const renameBtn = el("button", "", t("Rename…", "重命名…"));
                    renameBtn.prepend(icon("edit"));
                    renameBtn.onclick = async () => {
                        state.sheet = null;
                        const newName = await askInputSheet(
                            t("Rename", "重命名"),
                            entry.path,
                            entry.name,
                            t("Rename", "确认重命名")
                        );
                        if (!newName || newName === entry.name) return;
                        const { data } = await callHost(
                            { op: "rename", path: entry.path, newName },
                            true,
                            `${entry.name} -> ${newName}`
                        );
                        if (data) {
                            if (state.selected?.path === entry.path) state.selected = data;
                            await loadDirectory(state.path);
                        }
                    };
                    actions.appendChild(renameBtn);

                    const delBtn = el("button", "xfb-danger", t("Delete…", "删除…"));
                    delBtn.onclick = async () => {
                        state.sheet = null;
                        const confirmed = await askConfirmSheet(
                            t("Permanently delete?", "确认永久删除？"),
                            zh
                                ? `将删除远端主机上的 "${entry.name}"，此操作不可恢复。`
                                : `Permanently delete "${entry.name}" on the remote host? This cannot be undone.`,
                            t("Delete", "确认删除"),
                            true
                        );
                        if (!confirmed) return;
                        const { data } = await callHost(
                            { op: "delete", path: entry.path, recursive: entry.isDir, confirmed: true },
                            false
                        );
                        if (data) {
                            if (state.selected?.path === entry.path) {
                                state.selected = null;
                                state.readData = null;
                                state.viewing = false;
                            }
                            await loadDirectory(state.path);
                        }
                    };
                    actions.appendChild(delBtn);

                    box.appendChild(actions);
                    const row = el("div", "xfb-sheet-row");
                    const closeBtn = el("button", "xfb-outlined", t("Close", "关闭"));
                    closeBtn.onclick = () => {
                        state.sheet = null;
                        render();
                    };
                    row.appendChild(closeBtn);
                    box.appendChild(row);
                },
            };
            render();
        }

        function onNativeEvent(event) {
            if (!event || typeof event !== "object") return;
            if (event.type === "transferProgress") {
                state.transfer = {
                    id: event.id || "transfer",
                    kind: event.kind || "upload",
                    name: event.name || "",
                    done: event.done || 0,
                    total: event.total || 0,
                };
                render();
            } else if (event.type === "uploadDuplicate") {
                askDuplicateUploadSheet(event.name, event.existingSize, event.suggestedName).then((choice) => {
                    transport({
                        op: "resolveUploadDuplicate",
                        requestId: event.requestId,
                        policy: choice.policy,
                        newName: choice.newName || "",
                    }).catch(() => {});
                });
            } else if (event.type === "uploadComplete") {
                state.transfer = null;
                state.lastUploaded = { name: event.name, path: event.path };
                state.notice = "";
                loadDirectory(state.path);
            } else if (event.type === "transferError") {
                state.transfer = {
                    id: event.id || "transfer",
                    kind: event.kind || "upload",
                    name: event.name || "",
                    done: event.done || 0,
                    total: event.total || 0,
                    error: errorMessage(event.error || "unavailable", zh),
                    retryFn: event.canRetry
                        ? () => transport({ op: "retryTransfer", id: event.id }).catch(() => {})
                        : null,
                };
                render();
            } else if (event.type === "transferCancelled") {
                state.transfer = null;
                state.notice = t("Transfer cancelled; temporary files cleaned up.", "已取消传输并清理临时文件。");
                render();
            }
        }

        function makeIconBtn(iconName, label, onClick, extraClass = "") {
            const btn = el("button", ("xfb-icon " + extraClass).trim());
            btn.type = "button";
            btn.title = label;
            btn.setAttribute("aria-label", label);
            btn.appendChild(icon(iconName));
            btn.onclick = onClick;
            return btn;
        }

        function renderDetailPane() {
            const detail = el("section", "xfb-detail");
            if (!state.selected || !state.readData) {
                const card = el("div", "xfb-card");
                card.appendChild(icon("folder"));
                card.appendChild(el("strong", "", hostLabel));
                card.appendChild(el("div", "xfb-card-path", state.path || "~"));
                card.appendChild(
                    el(
                        "div",
                        "",
                        zh
                            ? `当前目录共 ${state.entries.length} 项。点击左侧文件在线预览代码、Markdown 或图片，也可直接上传照片或文件。`
                            : `${state.entries.length} items in this folder. Select a file to preview or edit, or upload photos and files directly.`
                    )
                );
                const actions = el("div", "xfb-card-actions");
                const upBtn = el("button", "xfb-primary", t("Upload…", "上传文件 / 照片…"));
                upBtn.prepend(icon("upload"));
                upBtn.onclick = openUploadMenu;
                actions.appendChild(upBtn);

                const cpDirBtn = el("button", "xfb-outlined", t("Copy folder path", "复制当前目录路径"));
                cpDirBtn.onclick = () => copyRemotePath(state.path);
                actions.appendChild(cpDirBtn);

                if (hasTerminal && state.path) {
                    const insDirBtn = el("button", "xfb-outlined", t("Insert folder path", "插入目录路径到终端"));
                    insDirBtn.onclick = () => insertPathIntoTerminal(state.path);
                    actions.appendChild(insDirBtn);
                }
                card.appendChild(actions);
                detail.appendChild(card);
                return detail;
            }

            const entry = state.selected;
            const rd = state.readData;
            const bar = el("div", "xfb-detailbar");

            const backBtn = makeIconBtn("back", t("Back to folder", "返回目录列表"), async () => {
                if (hasUnsavedDraft()) {
                    const ok = await askConfirmSheet(
                        t("Keep or discard draft?", "放弃未保存的更改？"),
                        entry.name,
                        t("Discard", "放弃草稿"),
                        true
                    );
                    if (!ok) return;
                    const wasMissing = Boolean(state.readData?.missingOnHost || state.readData?.readError);
                    syncDraft("", null, "");
                    if (wasMissing) {
                        state.selected = null;
                        state.readData = null;
                    }
                }
                state.viewing = false;
                render();
            }, "xfb-back-detail");
            bar.appendChild(backBtn);

            const title = el("div", "xfb-detail-title xfb-clip", entry.name);
            title.title = entry.path;
            bar.appendChild(title);
            bar.appendChild(el("span", "xfb-detail-meta", `${formatSize(entry.size)} · ${formatTime(entry.modTime, zh)}`));

            if (state.viewMode === "edit") {
                const saveBtn = el("button", "xfb-primary", t("Save", "保存"));
                saveBtn.onclick = () => saveCurrentEdit("");
                const saveAsBtn = el("button", "xfb-outlined", touch ? t("Save as", "另存") : t("Save as…", "另存为…"));
                saveAsBtn.onclick = saveDraftAsNewFile;
                const cancelEditBtn = el("button", "xfb-outlined", touch ? t("Cancel", "取消") : t("Cancel", "取消编辑"));
                cancelEditBtn.onclick = discardCurrentDraft;
                bar.append(saveBtn, saveAsBtn, cancelEditBtn);
            } else {
                if (rd.kind === "markdown" && !rd.tooLarge && !rd.previewUnsupported) {
                    const toggleRaw = el(
                        "button",
                        "xfb-outlined",
                        state.viewMode === "raw" ? t("Rendered", "渲染视图") : t("Raw", "原始文本")
                    );
                    toggleRaw.onclick = () => {
                        state.viewMode = state.viewMode === "raw" ? "preview" : "raw";
                        render();
                    };
                    bar.appendChild(toggleRaw);
                }
                if ((rd.kind === "text" || rd.kind === "markdown") && !rd.tooLarge && !rd.previewUnsupported) {
                    const copyAllBtn = el("button", "xfb-outlined", t("Copy text", "复制全文"));
                    copyAllBtn.onclick = async () => {
                        const txt = rd.text || "";
                        await transport({ op: "copyText", text: txt }).catch(() => {});
                        try {
                            await navigator.clipboard?.writeText(txt);
                        } catch {}
                        state.notice = t("Copied file contents.", "已复制文件全文。");
                        render();
                    };
                    bar.appendChild(copyAllBtn);
                }
                if (rd.editable) {
                    const editBtn = el("button", "xfb-outlined", t("Edit", "编辑"));
                    editBtn.prepend(icon("edit"));
                    editBtn.onclick = enterEditMode;
                    bar.appendChild(editBtn);
                }
                const pathBtn = makeIconBtn("copy", t("Copy remote path", "复制远端路径"), () => copyRemotePath(entry.path));
                bar.appendChild(pathBtn);
                if (hasTerminal) {
                    const termBtn = makeIconBtn("terminal", t("Insert path into terminal", "插入路径到当前终端"), () =>
                        insertPathIntoTerminal(entry.path)
                    );
                    bar.appendChild(termBtn);
                }
                const dlBtn = makeIconBtn("download", t("Download / Export", "下载 / 导出"), () =>
                    triggerNativeDownload(entry, "save")
                );
                bar.appendChild(dlBtn);
            }
            detail.appendChild(bar);

            if (rd.missingOnHost || rd.readError) {
                const mb = el("div", "xfb-banner is-error");
                mb.setAttribute("role", "alert");
                mb.appendChild(
                    el(
                        "div",
                        "xfb-banner-text",
                        rd.missingOnHost
                            ? t(
                                  "The original file was not found on the host. Your unsaved draft is preserved — refresh to retry after restoring the file, save as another file, or discard the draft.",
                                  "远端原文件当前不存在，未保存的草稿已保留。可在恢复原文件后刷新重试、另存为新文件，或确认放弃草稿。"
                              )
                            : t(
                                  "Could not read the remote file. Your unsaved draft is preserved — refresh to retry, save as another file, or discard the draft.",
                                  "暂时无法读取远端原文件，未保存的草稿已保留。可刷新重试、另存为新文件，或确认放弃草稿。"
                              )
                    )
                );
                const mActions = el("div", "xfb-banner-actions");
                const retryDraftBtn = el("button", "xfb-primary", t("Retry", "刷新重试"));
                retryDraftBtn.onclick = () => loadDirectory(state.path);
                const saveAsBannerBtn = el("button", "xfb-outlined", t("Save as…", "另存为…"));
                saveAsBannerBtn.onclick = saveDraftAsNewFile;
                const copyRecoveryBtn = el("button", "xfb-outlined", t("Save recovery copy", "另存恢复副本"));
                copyRecoveryBtn.onclick = () => saveCurrentEdit("copy");
                const discardBtn = el("button", "xfb-danger", t("Discard draft", "放弃草稿"));
                discardBtn.onclick = discardCurrentDraft;
                mActions.append(retryDraftBtn, saveAsBannerBtn, copyRecoveryBtn, discardBtn);
                mb.appendChild(mActions);
                detail.appendChild(mb);
            }

            if (state.conflict) {
                const cb = el("div", "xfb-banner is-error");
                cb.appendChild(
                    el(
                        "div",
                        "xfb-banner-text",
                        t(
                            "File changed on the host while you were editing. Your draft was not lost — choose how to resolve:",
                            "远端文件在打开编辑期间已被外部修改（例如终端 AI 更新了该文件），未覆盖原文件。请选择处理方式："
                        )
                    )
                );
                const cActions = el("div", "xfb-banner-actions");
                const copySaveBtn = el("button", "xfb-primary", t("Save recovery copy", "另存恢复副本"));
                copySaveBtn.onclick = () => saveCurrentEdit("copy");
                const reloadBtn = el("button", "xfb-outlined", t("Reload host version", "保留外部版本并重新加载"));
                reloadBtn.onclick = reloadSelectedFromHost;
                const forceBtn = el("button", "xfb-danger", t("Confirm overwrite", "确认覆盖原文件"));
                forceBtn.onclick = () => saveCurrentEdit("overwrite");
                cActions.append(copySaveBtn, reloadBtn, forceBtn);
                cb.appendChild(cActions);
                detail.appendChild(cb);
            }

            const content = el("div", "xfb-detail-content");
            if (state.viewMode === "edit") {
                const ta = el("textarea", "xfb-editor");
                ta.setAttribute("aria-label", t("File editor", "文本编辑器"));
                ta.spellcheck = false;
                ta.value = state.draftText ?? rd.text ?? "";
                ta.oninput = () => {
                    syncDraft(entry.path, ta.value, state.draftExpectedSha || rd.sha256 || "");
                };
                content.appendChild(ta);
            } else if (rd.tooLarge || rd.previewUnsupported) {
                const card = el("div", "xfb-card");
                card.appendChild(icon("file"));
                card.appendChild(el("strong", "", entry.name));
                card.appendChild(el("div", "xfb-card-path", entry.path));
                card.appendChild(
                    el(
                        "div",
                        "",
                        `${formatSize(entry.size)} · ${formatTime(entry.modTime, zh)} · ${rd.mimeType || entry.mimeType}`
                    )
                );
                card.appendChild(
                    el(
                        "div",
                        "",
                        rd.tooLarge
                            ? zh
                                ? `文件体积超出在线预览上限（${formatSize(rd.limitBytes)}），为避免卡顿未直接拉入内存。请下载或导出后打开。`
                                : `This file exceeds the inline preview limit (${formatSize(rd.limitBytes)}). Download or export it to open on this device.`
                            : zh
                              ? "此文件类型不支持应用内直接渲染，可下载保存到本机或导出到其他应用打开。"
                              : "Inline preview is not supported for this binary file type. Download or export to open on this device."
                    )
                );
                const actions = el("div", "xfb-card-actions");
                const saveLocalBtn = el("button", "xfb-primary", t("Download to device", "下载到本机"));
                saveLocalBtn.prepend(icon("download"));
                saveLocalBtn.onclick = () => triggerNativeDownload(entry, "save");
                const exportBtn = el("button", "xfb-outlined", t("Export / Share…", "导出打开…"));
                exportBtn.onclick = () => triggerNativeDownload(entry, "share");
                const cpBtn = el("button", "xfb-outlined", t("Copy remote path", "复制远端路径"));
                cpBtn.onclick = () => copyRemotePath(entry.path);
                actions.append(saveLocalBtn, exportBtn, cpBtn);
                if (hasTerminal) {
                    const insBtn = el("button", "xfb-outlined", t("Insert to terminal", "插入路径到当前终端"));
                    insBtn.onclick = () => insertPathIntoTerminal(entry.path);
                    actions.appendChild(insBtn);
                }
                card.appendChild(actions);
                content.appendChild(card);
            } else if (rd.kind === "image" && rd.data64) {
                const imgWrap = el("div", "xfb-imgwrap");
                const stage = el("div", "xfb-imgstage");
                const img = document.createElement("img");
                img.alt = entry.name;
                img.src = `data:${rd.mimeType || "image/png"};base64,${rd.data64}`;
                img.style.transform = `scale(${state.zoom})`;
                stage.appendChild(img);
                imgWrap.appendChild(stage);

                const imgBar = el("div", "xfb-imgbar");
                const zoomOut = el("button", "xfb-outlined", "−");
                zoomOut.setAttribute("aria-label", t("Zoom out", "缩小"));
                zoomOut.onclick = () => {
                    state.zoom = Math.max(0.25, +(state.zoom - 0.25).toFixed(2));
                    render();
                };
                const zoomReset = el("button", "xfb-outlined", `${Math.round(state.zoom * 100)}%`);
                zoomReset.onclick = () => {
                    state.zoom = 1;
                    render();
                };
                const zoomIn = el("button", "xfb-outlined", "+");
                zoomIn.setAttribute("aria-label", t("Zoom in", "放大"));
                zoomIn.onclick = () => {
                    state.zoom = Math.min(5, +(state.zoom + 0.25).toFixed(2));
                    render();
                };
                imgBar.append(zoomOut, zoomReset, zoomIn);
                imgWrap.appendChild(imgBar);
                content.appendChild(imgWrap);
            } else if (rd.kind === "markdown" && state.viewMode === "preview") {
                content.appendChild(renderMarkdownDOM(rd.text || ""));
            } else {
                const pre = el("pre", "xfb-code");
                const lines = (rd.text || "").replace(/\r\n/g, "\n").split("\n");
                lines.forEach((ln, idx) => {
                    const span = el("span", "xfb-code-line", ln || " ");
                    span.dataset.line = String(idx + 1);
                    pre.appendChild(span);
                });
                content.appendChild(pre);
            }
            detail.appendChild(content);
            return detail;
        }

        function populateEntriesList(list) {
            list.textContent = "";
            const needle = state.filter.trim().toLowerCase();
            const filtered = needle
                ? state.entries.filter((e) => e.name.toLowerCase().includes(needle))
                : state.entries;

            if (state.loading && state.entries.length === 0) {
                list.appendChild(el("div", "xfb-empty", t("Loading remote folder…", "正在读取远端目录…")));
            } else if (filtered.length === 0) {
                const empty = el("div", "xfb-empty");
                empty.appendChild(
                    el(
                        "div",
                        "",
                        needle
                            ? t("No matching files in this folder.", "当前目录没有匹配的文件。")
                            : !state.showHidden && state.hiddenCount > 0
                              ? zh
                                  ? `此目录有 ${state.hiddenCount} 个隐藏文件。`
                                  : `This folder contains ${state.hiddenCount} hidden items.`
                              : t("This folder is empty.", "此目录为空。")
                    )
                );
                if (!needle && !state.showHidden && state.hiddenCount > 0) {
                    const showHBtn = el("button", "xfb-outlined", t("Show hidden files", "显示隐藏文件"));
                    showHBtn.onclick = () => {
                        state.showHidden = true;
                        loadDirectory(state.path);
                    };
                    empty.appendChild(showHBtn);
                }
                list.appendChild(empty);
            } else {
                for (const entry of filtered) {
                    const row = el("div", "xfb-row" + (state.selected?.path === entry.path ? " is-selected" : ""));
                    const entryBtn = el("button", "xfb-entry");
                    entryBtn.type = "button";
                    entryBtn.setAttribute("aria-label", entry.name);
                    const glyphName = entry.isDir
                        ? "folder"
                        : entry.kind === "image"
                          ? "image"
                          : entry.kind === "text" || entry.kind === "markdown"
                            ? "code"
                            : "file";
                    entryBtn.appendChild(icon(glyphName, "xfb-entry-icon" + (entry.isDir ? " is-dir" : "")));
                    const mainCol = el("div", "xfb-entry-main");
                    mainCol.appendChild(el("span", "xfb-entry-name xfb-clip", entry.name));
                    const metaText = entry.isDir
                        ? formatTime(entry.modTime, zh)
                        : `${formatSize(entry.size)} · ${formatTime(entry.modTime, zh)}`;
                    mainCol.appendChild(el("span", "xfb-entry-meta xfb-clip", metaText));
                    entryBtn.appendChild(mainCol);
                    entryBtn.onclick = () => openEntry(entry, false);

                    const moreBtn = makeIconBtn(
                        "more",
                        zh ? `${entry.name} 的操作` : `Actions for ${entry.name}`,
                        () => openEntryMenu(entry)
                    );
                    row.append(entryBtn, moreBtn);
                    list.appendChild(row);
                }
            }
        }

        function render() {
            const activeEl = document.activeElement;
            const focusFilter = activeEl?.dataset?.role === "filter";
            const focusEditor = activeEl?.classList?.contains("xfb-editor");
            const filterSel = focusFilter ? [activeEl.selectionStart, activeEl.selectionEnd] : null;
            const editorSel = focusEditor ? [activeEl.selectionStart, activeEl.selectionEnd, activeEl.scrollTop] : null;

            root.className =
                "xfb" +
                (touch ? " xfb-touch" : "") +
                (state.viewing ? " is-viewing" : "") +
                (state.viewMode === "edit" ? " is-editing" : "");
            root.textContent = "";

            // Top header bar
            const topbar = el("header", "xfb-topbar");
            const titleBox = el("div", "xfb-titlebox");
            const hostSpan = el("span", "xfb-host xfb-clip", hostLabel);
            hostSpan.title = hostLabel;
            const shortPath = formatShortPath(state.path, state.home, state.platform);
            const cwdSpan = el("span", "xfb-cwd xfb-clip", shortPath);
            cwdSpan.title = state.path || "~";
            titleBox.append(hostSpan, cwdSpan);
            topbar.appendChild(titleBox);

            const actions = el("div", "xfb-topbar-actions");
            const upBtn = makeIconBtn("up", t("Parent folder", "返回上级目录"), () => {
                if (state.parent) loadDirectory(state.parent);
            });
            upBtn.disabled = !state.parent;
            const homeBtn = makeIconBtn("home", t("Home folder (~)", "回到主目录 (~)"), () => loadDirectory("~"));
            const pathBtn = makeIconBtn("path", t("Enter path…", "手动输入跳转路径"), () => {
                state.pathBarOpen = !state.pathBarOpen;
                state.pathInput = state.path || "~";
                render();
            });
            const newBtn = makeIconBtn("plus", t("New file or folder", "新建文件或文件夹"), openCreateMenu);
            const uploadBtn = makeIconBtn("upload", t("Upload files or photos", "上传文件或相册图片"), openUploadMenu);
            const refreshBtn = makeIconBtn("refresh", t("Refresh", "刷新"), () => loadDirectory(state.path));
            actions.append(upBtn, homeBtn, pathBtn, newBtn, uploadBtn, refreshBtn);
            topbar.appendChild(actions);
            root.appendChild(topbar);

            // Windows Drive Switcher
            if (state.platform === "windows" && state.drives.length > 0) {
                const driveBar = el("div", "xfb-drives");
                driveBar.appendChild(el("span", "xfb-drive-label", t("Drives", "盘符")));
                const currentUpper = (state.path || "").slice(0, 2).toUpperCase();
                for (const drv of state.drives) {
                    const cleanDrv = drv.slice(0, 2).toUpperCase();
                    const dBtn = el("button", "xfb-drive", cleanDrv);
                    dBtn.type = "button";
                    if (currentUpper === cleanDrv) dBtn.setAttribute("aria-current", "true");
                    dBtn.onclick = () => loadDirectory(cleanDrv + "\\");
                    driveBar.appendChild(dBtn);
                }
                root.appendChild(driveBar);
            }

            // Manual Path Jump Input Bar (inline, zero modal)
            if (state.pathBarOpen) {
                const pbar = el("div", "xfb-pathbar");
                const pInput = el("input");
                pInput.type = "text";
                pInput.value = state.pathInput;
                pInput.placeholder = state.platform === "windows" ? "C:\\Users\\..." : "/path/to/folder";
                pInput.setAttribute("aria-label", t("Remote directory path", "远端目录路径"));
                pInput.oninput = () => {
                    state.pathInput = pInput.value;
                };
                pInput.onkeydown = (e) => {
                    if (e.key === "Enter" && state.pathInput.trim()) {
                        state.pathBarOpen = false;
                        loadDirectory(state.pathInput.trim());
                    } else if (e.key === "Escape") {
                        state.pathBarOpen = false;
                        render();
                    }
                };
                const goBtn = el("button", "xfb-primary", t("Go", "跳转"));
                goBtn.onclick = () => {
                    if (!state.pathInput.trim()) return;
                    state.pathBarOpen = false;
                    loadDirectory(state.pathInput.trim());
                };
                pbar.append(pInput, goBtn);
                root.appendChild(pbar);
            }

            // Transfer progress banner
            if (state.transfer) {
                const tr = state.transfer;
                const tb = el("div", "xfb-banner" + (tr.error ? " is-error" : ""));
                const pct = tr.total > 0 ? Math.min(100, Math.round((tr.done / tr.total) * 100)) : 0;
                const label = tr.error
                    ? `${tr.name}: ${tr.error}`
                    : zh
                      ? `${tr.kind === "download" ? "正在下载" : "正在上传"} ${tr.name} · ${pct}% (${formatSize(tr.done)} / ${formatSize(tr.total)})`
                      : `${tr.kind === "download" ? "Downloading" : "Uploading"} ${tr.name} · ${pct}% (${formatSize(tr.done)} / ${formatSize(tr.total)})`;
                tb.appendChild(el("div", "xfb-banner-text", label));
                const tActions = el("div", "xfb-banner-actions");
                if (tr.error) {
                    if (tr.retryFn) {
                        const retryBtn = el("button", "xfb-primary", t("Retry", "重试"));
                        retryBtn.onclick = tr.retryFn;
                        tActions.appendChild(retryBtn);
                    }
                    const dismissBtn = el("button", "xfb-outlined", t("Dismiss", "关闭"));
                    dismissBtn.onclick = () => {
                        state.transfer = null;
                        render();
                    };
                    tActions.appendChild(dismissBtn);
                } else {
                    const cancelBtn = el("button", "xfb-outlined", t("Cancel", "取消"));
                    cancelBtn.onclick = () => {
                        transport({ op: "cancelTransfer", id: tr.id }).catch(() => {});
                        state.transfer = null;
                        render();
                    };
                    tActions.appendChild(cancelBtn);
                }
                tb.appendChild(tActions);
                if (!tr.error) {
                    const prog = el("div", "xfb-progress");
                    const fill = el("span");
                    fill.style.width = `${pct}%`;
                    prog.appendChild(fill);
                    tb.appendChild(prog);
                }
                root.appendChild(tb);
            }

            // Post-upload AI Terminal Path Quick-Action Banner
            if (state.lastUploaded) {
                const up = state.lastUploaded;
                const ub = el("div", "xfb-banner is-ok");
                ub.appendChild(
                    el(
                        "div",
                        "xfb-banner-text",
                        zh ? `已上传 ${up.name}` : `Uploaded ${up.name}`
                    )
                );
                const uActions = el("div", "xfb-banner-actions");
                const cpBtn = el("button", "xfb-outlined", t("Copy remote path", "复制远端路径"));
                cpBtn.onclick = () => copyRemotePath(up.path);
                uActions.appendChild(cpBtn);
                if (hasTerminal) {
                    const insBtn = el("button", "xfb-primary", t("Insert into terminal", "插入路径到当前终端"));
                    insBtn.onclick = () => insertPathIntoTerminal(up.path);
                    uActions.appendChild(insBtn);
                }
                const closeUp = makeIconBtn("close", t("Dismiss", "关闭提示"), () => {
                    state.lastUploaded = null;
                    render();
                });
                uActions.appendChild(closeUp);
                ub.appendChild(uActions);
                root.appendChild(ub);
            }

            // Error / Notice Banners
            if (state.error) {
                const eb = el("div", "xfb-banner is-error");
                eb.setAttribute("role", "alert");
                eb.appendChild(el("div", "xfb-banner-text", state.error));
                const retryBtn = el("button", "xfb-outlined", t("Retry", "重试"));
                retryBtn.onclick = () => loadDirectory(state.path);
                eb.appendChild(retryBtn);
                root.appendChild(eb);
            } else if (state.notice) {
                const nb = el("div", "xfb-banner");
                nb.setAttribute("role", "status");
                nb.appendChild(el("div", "xfb-banner-text", state.notice));
                const closeNotice = makeIconBtn("close", t("Dismiss", "关闭"), () => {
                    state.notice = "";
                    render();
                });
                nb.appendChild(closeNotice);
                root.appendChild(nb);
            }

            // Main Split / Single Body
            const body = el("div", "xfb-body");
            const sidebar = el("section", "xfb-sidebar");

            // Breadcrumbs
            const crumbs = buildBreadcrumbs(state.path, state.platform);
            if (crumbs.length > 0) {
                const crumbBar = el("nav", "xfb-crumbs");
                crumbBar.setAttribute("aria-label", t("Breadcrumbs", "路径导航"));
                crumbs.forEach((c, idx) => {
                    if (idx > 0) crumbBar.appendChild(el("span", "xfb-crumb-sep", "›"));
                    const cBtn = el("button", "xfb-crumb", c.label);
                    cBtn.type = "button";
                    cBtn.onclick = () => loadDirectory(c.path);
                    crumbBar.appendChild(cBtn);
                });
                sidebar.appendChild(crumbBar);
            }

            // Directory Entries List
            const list = el("div", "xfb-list");

            // Filter & Hidden toggle bar
            const fbar = el("div", "xfb-filterbar");
            const fInput = el("input");
            fInput.type = "search";
            fInput.dataset.role = "filter";
            fInput.value = state.filter;
            fInput.placeholder = t("Filter files…", "筛选当前目录文件名…");
            fInput.setAttribute("aria-label", t("Filter files", "筛选文件名"));
            fInput.oninput = () => {
                state.filter = fInput.value;
                populateEntriesList(list);
            };
            const hiddenBtn = el("button", "xfb-icon xfb-toggle");
            hiddenBtn.type = "button";
            hiddenBtn.setAttribute("aria-pressed", String(state.showHidden));
            const hiddenLabel = state.showHidden
                ? t("Hide hidden files", "隐藏点号开头文件")
                : t("Show hidden files", "显示隐藏文件");
            hiddenBtn.title = hiddenLabel;
            hiddenBtn.setAttribute("aria-label", hiddenLabel);
            hiddenBtn.appendChild(icon("eye"));
            hiddenBtn.onclick = () => {
                state.showHidden = !state.showHidden;
                loadDirectory(state.path);
            };
            fbar.append(fInput, hiddenBtn);
            sidebar.appendChild(fbar);

            populateEntriesList(list);
            sidebar.appendChild(list);
            body.appendChild(sidebar);
            body.appendChild(renderDetailPane());
            root.appendChild(body);

            // Overlay Sheet (zero native <dialog>/<select>/<details>)
            if (state.sheet) {
                const overlay = el("div", "xfb-overlay");
                overlay.onclick = (e) => {
                    if (e.target === overlay) {
                        const cancel = state.sheet.onCancel;
                        state.sheet = null;
                        render();
                        cancel?.();
                    }
                };
                const sheetBox = el("div", "xfb-sheet");
                state.sheet.renderSheet(sheetBox);
                overlay.appendChild(sheetBox);
                root.appendChild(overlay);
            }

            if (focusFilter) {
                const nextFilter = root.querySelector('input[data-role="filter"]');
                if (nextFilter) {
                    nextFilter.focus();
                    if (filterSel) nextFilter.setSelectionRange(filterSel[0], filterSel[1]);
                }
            } else if (focusEditor) {
                const nextEditor = root.querySelector(".xfb-editor");
                if (nextEditor) {
                    nextEditor.focus();
                    if (editorSel) {
                        nextEditor.setSelectionRange(editorSel[0], editorSel[1]);
                        nextEditor.scrollTop = editorSel[2];
                    }
                }
            }
        }

        loadDirectory(state.path);
        return {
            refresh: () => loadDirectory(state.path),
            onNativeEvent,
        };
    };
})();
