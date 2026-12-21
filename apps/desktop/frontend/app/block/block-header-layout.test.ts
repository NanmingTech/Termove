// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { compileString } from "sass";
import { describe, expect, it } from "vitest";

const TestDir = dirname(fileURLToPath(import.meta.url));

function readBlockSource(filename: string): string {
    return readFileSync(join(TestDir, filename), "utf8");
}

describe("preview block header layout", () => {
    it("marks preview view headers with the two-row layout class", () => {
        const source = readBlockSource("blockframe-header.tsx");
        const frameSource = readBlockSource("blockframe.tsx");

        expect(source).toContain('const isPreviewHeader = metaView === "preview" && !useTermHeader;');
        expect(source).toContain('isPreviewHeader && "block-frame-preview-header"');
        expect(frameSource).toContain('"block-view-preview": metaView === "preview"');
    });

    it("gives preview paths their own full-width row", () => {
        const css = compileString(readBlockSource("block.scss")).css;

        expect(css).toContain(".block.block-frame-default.block-view-preview");
        expect(css).toContain(".block-frame-default-header.block-frame-preview-header");
        expect(css).toContain("min-height: var(--preview-header-height)");
        expect(css).toContain("max-height: none");
        expect(css).toContain("height: auto");
        expect(css).toContain("flex-wrap: wrap");
        expect(css).toContain("flex-basis: 100%");
        expect(css).toContain("order: 2");
    });

    it("renders the preview path as an editable header input", () => {
        const source = readFileSync(join(TestDir, "../view/preview/preview-model.tsx"), "utf8");

        expect(source).toContain('elemtype: "input"');
        expect(source).toContain('className: "preview-filename"');
        expect(source).toContain("onKeyDown: this.handlePathInputKeyDown.bind(this)");
    });

    it("keeps preview headers as a single editable path without an open path button", () => {
        const source = readFileSync(join(TestDir, "../view/preview/preview-model.tsx"), "utf8");

        expect(source).toContain('className: "preview-filename"');
        expect(source).not.toContain('className: "preview-open-path-button"');
        expect(source).not.toContain("click: () => this.toggleOpenFileModal()");
    });

    it("keeps directory preview headers as a clean editable path", () => {
        const previewModelSource = readFileSync(join(TestDir, "../view/preview/preview-model.tsx"), "utf8");
        const directorySource = readFileSync(join(TestDir, "../view/preview/preview-directory.tsx"), "utf8");
        const css = compileString(readFileSync(join(TestDir, "../view/preview/directorypreview.scss"), "utf8")).css;

        expect(previewModelSource).toContain('className: "preview-filename"');
        expect(previewModelSource).not.toContain('className: "preview-directory-header-row"');
        expect(previewModelSource).not.toContain('className: "dir-view-mode-toggle"');
        expect(previewModelSource).not.toContain('className: "preview-path-controls"');
        expect(previewModelSource).not.toContain("setDirectoryViewMode");
        expect(directorySource).not.toContain('className="dir-preview-toolbar"');
        expect(css).not.toContain(".block-frame-div.preview-directory-header-row");
        expect(css).not.toContain(".block-frame-div.preview-path-controls");
        expect(css).not.toContain(".block-frame-div.dir-view-mode-toggle");
    });

    it("keeps editable header controls from starting layout drags", () => {
        const blockHeaderSource = readBlockSource("blockframe-header.tsx");
        const layoutSource = readFileSync(join(TestDir, "../../layout/lib/TileLayout.tsx"), "utf8");
        const blockUtilSource = readBlockSource("blockutil.tsx");

        expect(blockHeaderSource).toContain("const headerDragHandleRef = preview ? null : nodeModel.dragHandleRef;");
        expect(blockHeaderSource).toContain("ref={headerDragHandleRef}");
        expect(layoutSource).toContain("isTileDragExcludedTarget(event.target)");
        expect(layoutSource).toContain("input, textarea, select, button, a");
        expect(layoutSource).toContain("dragHandle.draggable = !isExcludedTarget");
        expect(layoutSource).toContain("dragHandle.draggable = true");
        expect(layoutSource).toContain("canDrag: () => !(isEphemeral || isMagnified) && dragStartAllowedRef.current");
        expect(blockUtilSource).toContain('data-layout-drag-exclude="true"');
    });

    it("lets pointer drags in the preview path input adjust the text selection", () => {
        const previewModelSource = readFileSync(join(TestDir, "../view/preview/preview-model.tsx"), "utf8");
        const blockUtilSource = readBlockSource("blockutil.tsx");
        const customTypesSource = readFileSync(join(TestDir, "../../types/custom.d.ts"), "utf8");
        const appSource = readFileSync(join(TestDir, "../app.tsx"), "utf8");

        expect(previewModelSource).toContain("pathInputPointerDownRef");
        expect(previewModelSource).toContain("onPointerDown: this.handlePathInputPointerDown.bind(this)");
        expect(previewModelSource).toContain("if (!this.pathInputPointerDownRef.current)");
        expect(previewModelSource).toContain("if (this.pathInputPointerDownRef.current) {");
        expect(previewModelSource).toContain("return;");
        expect(blockUtilSource).toContain("onPointerDown={(e) => onPointerDown?.(e)}");
        expect(customTypesSource).toContain("onMouseDown?: (e: React.MouseEvent<HTMLInputElement>) => void;");
        expect(customTypesSource).toContain("onMouseUp?: (e: React.MouseEvent<HTMLInputElement>) => void;");
        expect(previewModelSource).toContain("onMouseDown: this.handlePathInputPointerDown.bind(this)");
        expect(previewModelSource).toContain("onMouseUp: this.handlePathInputMouseUp.bind(this)");
        expect(previewModelSource).toContain("shouldSelectPreviewPathInputOnMouseUp");
        expect(blockUtilSource).toContain("onMouseDown={(e) => onMouseDown?.(e)}");
        expect(blockUtilSource).toContain("onMouseUp={(e) => onMouseUp?.(e)}");
        expect(appSource).toContain("isMacOSFirstClickPassthroughTarget(e.target)");
        expect(appSource).toContain("input, textarea, select, button, a");
    });
});
