// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

let isJetBrainsMonoLoaded = false;
let isHackNerdFontLoaded = false;
let isInterFontLoaded = false;
let primaryFontsPromise: Promise<unknown> | null = null;
let secondaryFontsScheduled = false;
const deferredFontFaces: FontFace[] = [];

function addToFontFaceSet(fontFaceSet: FontFaceSet, fontFace: FontFace) {
    // any cast to work around typing issue
    (fontFaceSet as any).add(fontFace);
}

function scheduleSecondaryFonts() {
    if (secondaryFontsScheduled || deferredFontFaces.length === 0) {
        return;
    }
    secondaryFontsScheduled = true;
    const loadDeferred = () => {
        while (deferredFontFaces.length > 0) {
            const face = deferredFontFaces.shift();
            void face?.load().catch(() => {});
        }
    };
    setTimeout(() => {
        if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
            window.requestIdleCallback(loadDeferred, { timeout: 3000 });
        } else {
            loadDeferred();
        }
    }, 1500);
}

function loadJetBrainsMonoFont(): Promise<FontFace> | null {
    if (isJetBrainsMonoLoaded) {
        return null;
    }
    isJetBrainsMonoLoaded = true;
    const jbmFontNormal = new FontFace("JetBrains Mono", "url('fonts/jetbrains-mono-v13-latin-regular.woff2')", {
        style: "normal",
        weight: "400",
    });
    const jbmFont200 = new FontFace("JetBrains Mono", "url('fonts/jetbrains-mono-v13-latin-200.woff2')", {
        style: "normal",
        weight: "200",
    });
    const jbmFont700 = new FontFace("JetBrains Mono", "url('fonts/jetbrains-mono-v13-latin-700.woff2')", {
        style: "normal",
        weight: "700",
    });
    addToFontFaceSet(document.fonts, jbmFontNormal);
    addToFontFaceSet(document.fonts, jbmFont200);
    addToFontFaceSet(document.fonts, jbmFont700);
    deferredFontFaces.push(jbmFont200, jbmFont700);
    return jbmFontNormal.load();
}

function loadHackNerdFont(): Promise<FontFace> | null {
    if (isHackNerdFontLoaded) {
        return null;
    }
    isHackNerdFontLoaded = true;
    const hackRegular = new FontFace("Hack", "url('fonts/hacknerdmono-regular.ttf')", {
        style: "normal",
        weight: "400",
    });
    const hackBold = new FontFace("Hack", "url('fonts/hacknerdmono-bold.ttf')", {
        style: "normal",
        weight: "700",
    });
    const hackItalic = new FontFace("Hack", "url('fonts/hacknerdmono-italic.ttf')", {
        style: "italic",
        weight: "400",
    });
    const hackBoldItalic = new FontFace("Hack", "url('fonts/hacknerdmono-bolditalic.ttf')", {
        style: "italic",
        weight: "700",
    });
    addToFontFaceSet(document.fonts, hackRegular);
    addToFontFaceSet(document.fonts, hackBold);
    addToFontFaceSet(document.fonts, hackItalic);
    addToFontFaceSet(document.fonts, hackBoldItalic);
    deferredFontFaces.push(hackBold, hackItalic, hackBoldItalic);
    return hackRegular.load();
}

function loadInterFont(): Promise<FontFace> | null {
    if (isInterFontLoaded) {
        return null;
    }
    isInterFontLoaded = true;
    const interFont = new FontFace("Inter", "url('fonts/inter-variable.woff2')", {
        style: "normal",
        weight: "100 900",
    });
    addToFontFaceSet(document.fonts, interFont);
    return interFont.load();
}

function loadFonts(): Promise<unknown> {
    if (primaryFontsPromise == null) {
        const pending = [loadInterFont(), loadJetBrainsMonoFont(), loadHackNerdFont()].filter(Boolean);
        primaryFontsPromise = Promise.allSettled(pending).finally(() => {
            scheduleSecondaryFonts();
        });
    }
    return primaryFontsPromise;
}

export { loadFonts };
