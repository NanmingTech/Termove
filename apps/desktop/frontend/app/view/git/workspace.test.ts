// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../../../../../protocols/git-ui/workspace.js";

const state = () => ({
    root: "/project",
    cwd: "/project",
    branch: "main",
    upstream: "origin/main",
    remotes: ["origin"],
    files: ["a/one", "a/two", "three"].map((path) => ({
        path,
        status: "modified",
        indexstatus: ".",
        worktreestatus: "M",
    })),
});

let dispose: () => void;
let transport: ReturnType<typeof vi.fn>;
let repo: ReturnType<typeof state>;
let error: string;
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const buttons = (name: string, within: ParentNode = document) =>
    Array.from(within.querySelectorAll("button")).filter(
        (el) => (el.getAttribute("aria-label") || el.textContent) === name
    );
async function click(name: string, within: ParentNode = document) {
    const button = buttons(name, within)[0];
    expect(button, name).toBeDefined();
    button.click();
    await tick();
}
function open(zh = false) {
    dispose = globalThis.mountGitWorkspace(document.body, { cwd: "/project", host: "Test host", zh }, transport);
    return tick();
}
beforeEach(() => {
    repo = state();
    error = "";
    Element.prototype.scrollIntoView = () => {};
    transport = vi.fn(async (q) => {
        if (q.op === "status") return { data: structuredClone(repo) };
        if (error) return { error };
        if (q.op === "account" || q.op === "connect") return { data: "fixture-owner" };
        if (q.op === "owners") return { data: [{ name: "fixture-org" }] };
        if (q.op === "publish") return { data: "https://example.invalid/fixture-org/project" };
        if (q.op === "branches") return { data: { local: ["main", "feature"], remote: ["origin/feature"] } };
        if (q.op === "files") return { data: ["nested/lib.ts"] };
        if (q.op === "history")
            return { data: ["a".repeat(40), "Tester", "2026-01-01", "yesterday", "main", "Release"] };
        if (q.op === "diff") return { data: "+" + q.paths[0] };
        if (q.op === "stage")
            repo.files.forEach((f) => {
                if (q.paths.includes(f.path)) {
                    f.indexstatus = "M";
                    f.worktreestatus = ".";
                }
            });
        if (q.op === "commit") repo.files = [];
        return { data: null };
    });
});
afterEach(() => {
    dispose?.();
    document.body.replaceChildren();
});

describe("Source control workspace", () => {
    it("reuses the comparison, pins explicitly and preserves collapsed folders on refresh", async () => {
        await open();
        for (const path of ["a/one", "a/two", "three"]) await click(path);
        expect(document.querySelectorAll(".scm-detail pre")).toHaveLength(1);
        await click("Pin comparison");
        await click("a/one");
        expect(Array.from(document.querySelectorAll("pre"), (el) => el.textContent)).toEqual(["+a/one", "+three"]);
        await click("Folder tree");
        await click("a/");
        await click("Refresh");
        expect(buttons("a/one")).toHaveLength(0);
        expect(buttons("a/")).toHaveLength(1);
    });
    it("cancels a batch discard or sends exactly the confirmed paths", async () => {
        await open(true);
        await click("放弃更改", document.querySelector(".scm-group"));
        expect(document.querySelector(".scm-sheet p").textContent).toContain("3 个文件");
        await click("取消", document.querySelector(".scm-sheet"));
        expect(transport.mock.calls.some(([q]) => q.op === "discard")).toBe(false);
        await click("放弃更改", document.querySelector(".scm-group"));
        await click("放弃更改", document.querySelector(".scm-sheet"));
        expect(transport).toHaveBeenCalledWith(
            expect.objectContaining({ op: "discard", confirmed: true, paths: ["a/one", "a/two", "three"] })
        );
    });
    it.each([["commit"], ["commitpush"], ["commitsync"]])(
        "stages after confirmation and completes %s in order",
        async (option) => {
            await open();
            await click("Commit action");
            await click(
                { commit: "Commit", commitpush: "Commit and push", commitsync: "Commit and sync" }[option],
                document.querySelector(".scm-popup")
            );
            const draft = document.querySelector("textarea");
            draft.value = "Title\n\nBody";
            draft.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true }));
            await tick();
            expect(transport.mock.calls.some(([q]) => q.op === "stage")).toBe(false);
            await click("Commit", document.querySelector(".scm-sheet"));
            const steps = transport.mock.calls.map(([q]) => q.op).filter((op) => op !== "status");
            expect(steps).toEqual([
                "stage",
                "commit",
                ...(option === "commit" ? [] : [option === "commitpush" ? "push" : "sync"]),
            ]);
            expect(draft.value).toBe("");
        }
    );
    it("keeps the draft and translates actionable host errors", async () => {
        await open(true);
        const draft = document.querySelector("textarea");
        draft.value = "保留草稿";
        error = "behind";
        await click("推送");
        expect(document.querySelector('[role="status"]').textContent).toContain("请先拉取");
        expect(draft.value).toBe("保留草稿");
    });
    it("publishes privately by default to the selected owner only after confirmation", async () => {
        repo.remotes = [];
        repo.upstream = "";
        await open();
        await click("GitHub");
        await click("Check connection");
        await click("Publish to GitHub");
        const dialog = document.querySelector(".scm-sheet");
        expect(buttons("Private", dialog)[0].getAttribute("aria-pressed")).toBe("true");
        await click("fixture-org", dialog);
        expect(transport.mock.calls.some(([q]) => q.op === "publish")).toBe(false);
        await click("Publish to GitHub", dialog);
        expect(transport).toHaveBeenCalledWith(
            expect.objectContaining({
                op: "publish",
                name: "project",
                value: "fixture-org",
                flag: false,
                confirmed: true,
            })
        );
        expect(document.querySelector(".scm-sheet input").getAttribute("type")).toBe("text");
        expect(document.querySelector<HTMLInputElement>(".scm-sheet input").value).toContain("fixture-org/project");
    });
    it("masks credential input and removes it from the document after connecting", async () => {
        await open(true);
        await click("GitHub");
        await click("使用访问令牌连接");
        const field = document.querySelector<HTMLInputElement>('.scm-sheet input[type="password"]');
        expect(field).toBeTruthy();
        const sample = crypto.randomUUID();
        field.value = sample;
        await click("连接", document.querySelector(".scm-sheet"));
        expect(document.body.textContent).not.toContain(sample);
        expect(document.querySelector('input[type="password"]')).toBeNull();
        expect(document.querySelector('[role="status"]').textContent).toContain("fixture-owner");
    });
    it("filters local and remote refs inline and never opens a picker dialog", async () => {
        await open();
        await click("main");
        const filter = document.querySelector<HTMLInputElement>(".scm-popup input");
        filter.value = "origin";
        filter.dispatchEvent(new Event("input"));
        expect(document.querySelectorAll(".scm-popup .scm-row:not([hidden])")).toHaveLength(1);
        await click("origin/feature");
        expect(transport).toHaveBeenCalledWith(expect.objectContaining({ op: "switch", name: "origin/feature" }));
        expect(document.querySelector("select,dialog,details,.scm-sheet")).toBeNull();
    });
    it("routes history and working files to the desktop comparison with no sidebar patch", async () => {
        const onDiff = vi.fn();
        dispose = globalThis.mountGitWorkspace(
            document.body,
            { cwd: "/project", host: "Test host", onDiff },
            transport
        );
        await tick();
        await click("a/one");
        await click("Commits");
        await click("Release");
        await click("nested/lib.ts");
        expect(onDiff).toHaveBeenNthCalledWith(1, expect.objectContaining({ path: "a/one", hash: "" }));
        expect(onDiff).toHaveBeenNthCalledWith(
            2,
            expect.objectContaining({ path: "nested/lib.ts", hash: "a".repeat(40) })
        );
        expect(document.querySelector("select,dialog,details,pre,.scm-sheet")).toBeNull();
    });
    it("supports workspace shortcuts and cancelled native selection", async () => {
        const onDirectory = vi.fn(),
            chooseFolder = vi.fn(async () => "");
        dispose = globalThis.mountGitWorkspace(
            document.body,
            { host: "Test host", directories: () => ["/demo"], onDirectory, chooseFolder },
            transport
        );
        await tick();
        await click("Change folder");
        await click("Open folder…");
        expect(chooseFolder).toHaveBeenCalledOnce();
        expect(onDirectory).not.toHaveBeenCalled();
        await click("Change folder");
        await click("/demo");
        expect(onDirectory).toHaveBeenCalledWith("/demo");
    });
    it("shows initialization and clone entry points in an ordinary folder", async () => {
        repo.root = "";
        repo.files = [];
        await open(true);
        expect(buttons("初始化仓库")).toHaveLength(1);
        expect(buttons("克隆仓库")).toHaveLength(1);
    });
    it("tracks the old and new line numbers across mobile diff hunks", async () => {
        await open();
        transport.mockResolvedValueOnce({
            data: "--- a/test\n+++ b/test\n@@ -7,2 +7,3 @@\n before\n-old\n+new\n+extra\n@@ -13 +14 @@\n-last\n+final",
        });
        await click("a/one");
        const numbers = (selector: string) =>
            Array.from(document.querySelectorAll<HTMLElement>(selector), (row) => [
                row.dataset.before,
                row.dataset.after,
            ]);
        expect(numbers(".scm-deleted")).toEqual([
            ["8", ""],
            ["13", ""],
        ]);
        expect(numbers(".scm-added")).toEqual([
            ["", "8"],
            ["", "9"],
            ["", "14"],
        ]);
    });
    it("renders stash and remote entries inline and cancels deletion without a host write", async () => {
        await open();
        transport.mockResolvedValueOnce({ data: "stash@{0}\tOn main: Demo" });
        await click("Stashes");
        expect(document.querySelector(".scm-changes").textContent).toContain("On main: Demo");
        await click("Delete");
        await click("Cancel");
        transport.mockResolvedValueOnce({ data: { origin: "https://example.invalid/project" } });
        await click("Remotes");
        expect(document.querySelector(".scm-changes").textContent).toContain("https://example.invalid/project");
        await click("Remove remote");
        await click("Cancel");
        expect(transport.mock.calls.some(([q]) => ["drop", "rmremote"].includes(q.op))).toBe(false);
        expect(document.querySelector(".scm-sheet")).toBeNull();
    });
});
