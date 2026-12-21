// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../../../../../../protocols/files-ui/files-workspace.js";

const tick = async (turns = 4) => {
    for (let i = 0; i < turns; i++) {
        await new Promise((resolve) => setTimeout(resolve, 0));
    }
};

function findButton(label: string, within: ParentNode = document): HTMLButtonElement | undefined {
    return Array.from(within.querySelectorAll("button")).find(
        (btn) => btn.getAttribute("aria-label") === label || btn.textContent?.trim() === label
    );
}

describe("files-workspace draft recovery on missing remote file", () => {
    let container: HTMLDivElement;

    beforeEach(() => {
        container = document.createElement("div");
        document.body.innerHTML = "";
        document.body.appendChild(container);
    });

    afterEach(() => {
        document.body.innerHTML = "";
    });

    it("preserves unsaved draft on initial notfound and restores editing on refresh after file returns", async () => {
        const files = new Map<string, { text: string; sha256: string }>();
        const draftEvents: Array<unknown> = [];
        const onDraft = vi.fn((val) => draftEvents.push(val));

        const transport = vi.fn(async (req: any) => {
            if (req.op === "draft") {
                draftEvents.push(req.value);
                return {};
            }
            if (req.op === "cwdChanged") {
                return {};
            }
            if (req.op === "list") {
                const entries = Array.from(files.keys()).map((p) => ({
                    path: p,
                    name: p.split("/").pop() || p,
                    isDir: false,
                    kind: "text",
                    size: files.get(p)!.text.length,
                    modTime: 1700000000000,
                }));
                return {
                    data: {
                        platform: "posix",
                        home: "/home/u",
                        path: "/home/u/proj",
                        parent: "/home/u",
                        entries,
                        hiddenCount: 0,
                    },
                };
            }
            if (req.op === "read") {
                const f = files.get(req.path);
                if (!f) return { error: "notfound" };
                return {
                    data: {
                        entry: {
                            path: req.path,
                            name: req.path.split("/").pop(),
                            isDir: false,
                            kind: "text",
                            size: f.text.length,
                            modTime: 1700000000000,
                        },
                        kind: "text",
                        mimeType: "text/plain",
                        text: f.text,
                        sha256: f.sha256,
                        editable: true,
                    },
                };
            }
            if (req.op === "save") {
                const nextSha = "sha-saved";
                files.set(req.path, { text: req.text, sha256: nextSha });
                return {
                    data: {
                        entry: {
                            path: req.path,
                            name: req.path.split("/").pop(),
                            isDir: false,
                            kind: "text",
                            size: req.text.length,
                            modTime: 1700000000001,
                        },
                        sha256: nextSha,
                    },
                };
            }
            return { error: "unsupported" };
        });

        const mount = (globalThis as any).mountFilesWorkspace;
        const handle = mount(
            container,
            {
                host: "macmini",
                cwd: "/home/u/proj",
                zh: false,
                onDraft,
                draft: {
                    dir: "/home/u/proj",
                    path: "/home/u/proj/notes.txt",
                    text: "unsaved work that must survive",
                    expectedSha256: "sha-orig",
                },
            },
            transport
        );
        await tick();

        // 1. Initial read got notfound: must NOT clear draft, editor keeps unsaved draft text.
        expect(draftEvents).toEqual([]);
        expect(onDraft).not.toHaveBeenCalled();
        const editorBefore = container.querySelector("textarea.xfb-editor") as HTMLTextAreaElement | null;
        expect(editorBefore).not.toBeNull();
        expect(editorBefore!.value).toBe("unsaved work that must survive");
        expect(container.textContent).toContain("not found");

        // 2. Restore original file on host and refresh: must re-read host file while preserving draft.
        files.set("/home/u/proj/notes.txt", { text: "original content", sha256: "sha-orig" });
        await handle.refresh();
        await tick();

        expect(draftEvents).toEqual([]);
        const editorAfterRefresh = container.querySelector("textarea.xfb-editor") as HTMLTextAreaElement | null;
        expect(editorAfterRefresh).not.toBeNull();
        expect(editorAfterRefresh!.value).toBe("unsaved work that must survive");
        expect(container.textContent).not.toContain("not found");

        // 3. Saving clears the draft only after save succeeds.
        const saveBtn = findButton("Save", container);
        expect(saveBtn).toBeDefined();
        saveBtn!.click();
        await tick();

        expect(files.get("/home/u/proj/notes.txt")?.text).toBe("unsaved work that must survive");
        expect(onDraft).toHaveBeenLastCalledWith(null);
        expect(transport).toHaveBeenCalledWith({ op: "draft", value: null });
    });

    it("supports Save as and explicit Discard while original file remains missing", async () => {
        const savedCopies = new Map<string, string>();
        const onDraft = vi.fn();

        const transport = vi.fn(async (req: any) => {
            if (req.op === "draft" || req.op === "cwdChanged") return {};
            if (req.op === "list") {
                const entries = Array.from(savedCopies.keys()).map((p) => ({
                    path: p,
                    name: p.split("/").pop() || p,
                    isDir: false,
                    kind: "text",
                    size: savedCopies.get(p)!.length,
                    modTime: 1700000000000,
                }));
                return {
                    data: {
                        platform: "posix",
                        home: "/home/u",
                        path: "/home/u/proj",
                        parent: "/home/u",
                        entries,
                        hiddenCount: 0,
                    },
                };
            }
            if (req.op === "read") {
                const existing = savedCopies.get(req.path);
                if (existing == null) return { error: "notfound" };
                return {
                    data: {
                        entry: {
                            path: req.path,
                            name: req.path.split("/").pop(),
                            isDir: false,
                            kind: "text",
                            size: existing.length,
                            modTime: 1700000000000,
                        },
                        kind: "text",
                        mimeType: "text/plain",
                        text: existing,
                        sha256: "sha-copy",
                        editable: true,
                    },
                };
            }
            if (req.op === "save" && req.conflictPolicy === "copy") {
                const newName = req.newName || "notes.recovery.txt";
                const copyPath = `/home/u/proj/${newName}`;
                savedCopies.set(copyPath, req.text);
                return {
                    data: {
                        entry: {
                            path: copyPath,
                            name: newName,
                            isDir: false,
                            kind: "text",
                            size: req.text.length,
                            modTime: 1700000000002,
                        },
                        sha256: "sha-copy",
                        savedCopy: true,
                    },
                };
            }
            return { error: "unsupported" };
        });

        const mount = (globalThis as any).mountFilesWorkspace;
        mount(
            container,
            {
                host: "macmini",
                cwd: "/home/u/proj",
                zh: false,
                onDraft,
                draft: {
                    dir: "/home/u/proj",
                    path: "/home/u/proj/notes.txt",
                    text: "save-as draft content",
                    expectedSha256: "sha-orig",
                },
            },
            transport
        );
        await tick();

        // Cancel Discard must NOT clear draft.
        const discardBtn = findButton("Discard draft", container);
        expect(discardBtn).toBeDefined();
        discardBtn!.click();
        await tick();
        const cancelSheetBtn = findButton("Cancel", container.querySelector(".xfb-sheet")!);
        expect(cancelSheetBtn).toBeDefined();
        cancelSheetBtn!.click();
        await tick();
        expect(onDraft).not.toHaveBeenCalled();

        // Save as… saves under a new file name and clears draft only after success.
        const saveAsBtn = findButton("Save as…", container);
        expect(saveAsBtn).toBeDefined();
        saveAsBtn!.click();
        await tick();
        const input = container.querySelector(".xfb-sheet input") as HTMLInputElement;
        expect(input).not.toBeNull();
        input.value = "rescued.txt";
        input.dispatchEvent(new Event("input", { bubbles: true }));
        const confirmSaveAs = findButton("Save as", container.querySelector(".xfb-sheet")!);
        expect(confirmSaveAs).toBeDefined();
        confirmSaveAs!.click();
        await tick(6);

        expect(savedCopies.get("/home/u/proj/rescued.txt")).toBe("save-as draft content");
        expect(onDraft).toHaveBeenLastCalledWith(null);

        // Now verify explicit Discard confirmation clears draft on a fresh mount.
        const onDraftDiscard = vi.fn();
        mount(
            container,
            {
                host: "macmini",
                cwd: "/home/u/proj",
                zh: false,
                onDraft: onDraftDiscard,
                draft: {
                    dir: "/home/u/proj",
                    path: "/home/u/proj/notes.txt",
                    text: "discard-me",
                    expectedSha256: "sha-orig",
                },
            },
            transport
        );
        await tick();
        expect(onDraftDiscard).not.toHaveBeenCalled();
        findButton("Discard draft", container)!.click();
        await tick();
        findButton("Discard", container.querySelector(".xfb-sheet")!)!.click();
        await tick();
        expect(onDraftDiscard).toHaveBeenLastCalledWith(null);
        expect(container.querySelector("textarea.xfb-editor")).toBeNull();
    });
});
