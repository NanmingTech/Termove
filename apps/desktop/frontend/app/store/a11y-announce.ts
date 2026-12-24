// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { atom } from "jotai";

export const liveAnnouncementAtom = atom<string>("");

let clearAnnouncementTimer: ReturnType<typeof setTimeout> | null = null;

export function announceLiveStatus(message: string) {
    if (!message) {
        return;
    }
    globalStore.set(liveAnnouncementAtom, "");
    if (clearAnnouncementTimer != null) {
        clearTimeout(clearAnnouncementTimer);
    }
    clearAnnouncementTimer = setTimeout(() => {
        globalStore.set(liveAnnouncementAtom, message);
        clearAnnouncementTimer = null;
    }, 20);
}
