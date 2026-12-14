// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { type TabModel, useTabModelMaybe } from "@/app/store/tab-model";
import { atom, useAtomValue } from "jotai";
import { useEffect, useState } from "react";

const AlwaysActiveAtom = atom(true);

export function useIsTabAndDocumentVisible(explicitTabModel?: TabModel | null): boolean {
    const ctxTabModel = useTabModelMaybe();
    const tabModel = explicitTabModel ?? ctxTabModel;
    const isTabActive = useAtomValue(tabModel?.isActiveAtom ?? AlwaysActiveAtom);
    const [isDocVisible, setIsDocVisible] = useState(() =>
        typeof document === "undefined" ? true : document.visibilityState !== "hidden"
    );

    useEffect(() => {
        if (typeof document === "undefined") {
            return;
        }
        const onVisibilityChange = () => {
            setIsDocVisible(document.visibilityState !== "hidden");
        };
        document.addEventListener("visibilitychange", onVisibilityChange);
        return () => document.removeEventListener("visibilitychange", onVisibilityChange);
    }, []);

    return isTabActive && isDocVisible;
}
