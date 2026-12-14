// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { atom, PrimitiveAtom } from "jotai";
import { globalStore } from "./jotaiStore";

export const filesRefreshVersionAtom: PrimitiveAtom<number> = atom(0);

export function bumpFilesRefreshVersion(): void {
    globalStore.set(filesRefreshVersionAtom, (version) => version + 1);
}
