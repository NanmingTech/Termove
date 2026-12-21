// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// TermoveObjectStore

import { isPreviewWindow } from "@/app/store/windowtype";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { getWebServerEndpoint } from "@/util/endpoints";
import { fetch } from "@/util/fetchutil";
import { fireAndForget } from "@/util/util";
import { atom, Atom, Getter, PrimitiveAtom, Setter, useAtomValue } from "jotai";
import { globalStore } from "./jotaiStore";
import { ObjectService } from "./services";

type TermoveObjectDataItemType<T extends TermoveObj> = {
    value: T;
    loading: boolean;
};

type TermoveObjectValue<T extends TermoveObj> = {
    pendingPromise: Promise<T>;
    dataAtom: PrimitiveAtom<TermoveObjectDataItemType<T>>;
};

function splitORef(oref: string): [string, string] {
    if (isBlank(oref)) {
        throw new Error("invalid oref");
    }
    const parts = oref.split(":");
    if (parts.length != 2) {
        throw new Error("invalid oref");
    }
    return [parts[0], parts[1]];
}

function isBlank(str: string): boolean {
    return str == null || str == "";
}

function isBlankNum(num: number): boolean {
    return num == null || isNaN(num) || num == 0;
}

function isValidTermoveObj(val: TermoveObj): boolean {
    if (val == null) {
        return false;
    }
    if (isBlank(val.otype) || isBlank(val.oid) || isBlankNum(val.version)) {
        return false;
    }
    return true;
}

function makeORef(otype: string, oid: string): string {
    if (isBlank(otype) || isBlank(oid)) {
        return null;
    }
    return `${otype}:${oid}`;
}

const previewMockObjects: Map<string, TermoveObj> = new Map();

function mockObjectForPreview<T extends TermoveObj>(oref: string, obj: T): void {
    if (!isPreviewWindow()) {
        throw new Error("mockObjectForPreview can only be called in a preview window");
    }
    previewMockObjects.set(oref, obj);
}

function GetObject<T>(oref: string): Promise<T> {
    if (isPreviewWindow()) {
        return Promise.resolve((previewMockObjects.get(oref) as T) ?? null);
    }
    return callBackendService("object", "GetObject", [oref], true);
}

function debugLogBackendCall(methodName: string, durationStr: string, args: any[]) {
    durationStr = "| " + durationStr;
    if (methodName == "object.UpdateObject" && args.length > 0) {
        console.log("[service] object.UpdateObject", args[0].otype, args[0].oid, durationStr, args[0]);
        return;
    }
    if (methodName == "object.GetObject" && args.length > 0) {
        console.log("[service] object.GetObject", args[0], durationStr);
        return;
    }
    if (methodName == "file.StatFile" && args.length >= 2) {
        console.log("[service] file.StatFile", args[1], durationStr);
        return;
    }
    console.log("[service]", methodName, durationStr);
}

function wpsSubscribeToObject(oref: string): () => void {
    return waveEventSubscribeSingle({
        eventType: "waveobj:update",
        scope: oref,
        handler: (event) => {
            updateTermoveObject(event.data);
        },
    });
}

function callBackendService(service: string, method: string, args: any[], noUIContext?: boolean): Promise<any> {
    const startTs = Date.now();
    let uiContext: UIContext = null;
    if (!noUIContext && globalThis.window != null) {
        uiContext = globalStore.get(((window as any).globalAtoms as GlobalAtomsType).uiContext);
    }
    const waveCall: WebCallType = {
        service: service,
        method: method,
        args: args,
        uicontext: uiContext,
    };
    // usp is just for debugging (easier to filter URLs)
    const methodName = `${service}.${method}`;
    const usp = new URLSearchParams();
    usp.set("service", service);
    usp.set("method", method);
    const webEndpoint = getWebServerEndpoint();
    if (webEndpoint == null) throw new Error(`cannot call ${methodName}: no web endpoint`);
    const url = webEndpoint + "/wave/service?" + usp.toString();
    const fetchPromise = fetch(url, {
        method: "POST",
        body: JSON.stringify(waveCall),
    });
    const prtn = fetchPromise
        .then((resp) => {
            if (!resp.ok) {
                throw new Error(`call ${methodName} failed: ${resp.status} ${resp.statusText}`);
            }
            return resp.json();
        })
        .then((respData: WebReturnType) => {
            if (respData == null) {
                return null;
            }
            if (respData.updates != null) {
                updateTermoveObjects(respData.updates);
            }
            if (respData.error != null) {
                throw new Error(`call ${methodName} error: ${respData.error}`);
            }
            const durationStr = Date.now() - startTs + "ms";
            debugLogBackendCall(methodName, durationStr, args);
            return respData.data;
        });
    return prtn;
}

const waveObjectValueCache = new Map<string, TermoveObjectValue<any>>();

function reloadTermoveObject<T extends TermoveObj>(oref: string): Promise<T> {
    let wov = waveObjectValueCache.get(oref);
    if (wov === undefined) {
        wov = getTermoveObjectValue<T>(oref, true);
        return wov.pendingPromise;
    }
    const prtn = GetObject<T>(oref);
    prtn.then((val) => {
        globalStore.set(wov.dataAtom, { value: val, loading: false });
    });
    return prtn;
}

function createTermoveValueObject<T extends TermoveObj>(oref: string, shouldFetch: boolean): TermoveObjectValue<T> {
    const wov = { pendingPromise: null, dataAtom: null };
    wov.dataAtom = atom({ value: null, loading: true });
    if (!shouldFetch) {
        return wov;
    }
    const startTs = Date.now();
    const localPromise = GetObject<T>(oref);
    wov.pendingPromise = localPromise;
    localPromise.then((val) => {
        if (wov.pendingPromise != localPromise) {
            return;
        }
        const [otype, oid] = splitORef(oref);
        if (val != null) {
            if (val["otype"] != otype) {
                throw new Error("GetObject returned wrong type");
            }
            if (val["oid"] != oid) {
                throw new Error("GetObject returned wrong id");
            }
        }
        wov.pendingPromise = null;
        globalStore.set(wov.dataAtom, { value: val, loading: false });
        console.log("TermoveObj resolved", oref, Date.now() - startTs + "ms");
    });
    return wov;
}

const emptyTermoveObjectValue: TermoveObjectValue<any> = {
    pendingPromise: null,
    dataAtom: atom({ value: null, loading: false }),
};

function getTermoveObjectValue<T extends TermoveObj>(oref: string, createIfMissing = true): TermoveObjectValue<T> {
    if (isBlank(oref)) {
        return emptyTermoveObjectValue as TermoveObjectValue<T>;
    }
    let wov = waveObjectValueCache.get(oref);
    if (wov === undefined && createIfMissing) {
        wov = createTermoveValueObject(oref, true);
        waveObjectValueCache.set(oref, wov);
    }
    return wov;
}

function loadAndPinTermoveObject<T extends TermoveObj>(oref: string): Promise<T> {
    const wov = getTermoveObjectValue<T>(oref);
    if (wov.pendingPromise == null) {
        const dataValue = globalStore.get(wov.dataAtom);
        return Promise.resolve(dataValue.value);
    }
    return wov.pendingPromise;
}

const waveObjectDerivedAtomCache = new Map<string, Atom<any>>();

function getTermoveObjectAtom<T extends TermoveObj>(oref: string): Atom<T> {
    const cacheKey = oref + ":value";
    let cachedAtom = waveObjectDerivedAtomCache.get(cacheKey) as Atom<T>;
    if (cachedAtom != null) {
        return cachedAtom;
    }
    const wov = getTermoveObjectValue<T>(oref);
    cachedAtom = atom((get) => get(wov.dataAtom).value);
    waveObjectDerivedAtomCache.set(cacheKey, cachedAtom);
    return cachedAtom;
}

function getTermoveObjectLoadingAtom(oref: string): Atom<boolean> {
    const cacheKey = oref + ":loading";
    let cachedAtom = waveObjectDerivedAtomCache.get(cacheKey) as Atom<boolean>;
    if (cachedAtom != null) {
        return cachedAtom;
    }
    const wov = getTermoveObjectValue(oref);
    cachedAtom = atom((get) => {
        const dataValue = get(wov.dataAtom);
        return dataValue.loading;
    });
    waveObjectDerivedAtomCache.set(cacheKey, cachedAtom);
    return cachedAtom;
}

function isTermoveObjectNullAtom(oref: string): Atom<boolean> {
    const cacheKey = oref + ":isnull";
    let cachedAtom = waveObjectDerivedAtomCache.get(cacheKey) as Atom<boolean>;
    if (cachedAtom != null) {
        return cachedAtom;
    }
    cachedAtom = atom((get) => get(getTermoveObjectAtom(oref)) == null);
    waveObjectDerivedAtomCache.set(cacheKey, cachedAtom);
    return cachedAtom;
}

function useTermoveObjectValue<T extends TermoveObj>(oref: string): [T, boolean] {
    const wov = getTermoveObjectValue<T>(oref);
    const atomVal = useAtomValue(wov.dataAtom);
    return [atomVal.value, atomVal.loading];
}

function updateTermoveObject(update: TermoveObjUpdate) {
    if (update == null) {
        return;
    }
    const oref = makeORef(update.otype, update.oid);
    const wov = getTermoveObjectValue(oref);
    if (update.updatetype == "delete") {
        console.log("TermoveObj deleted", oref);
        globalStore.set(wov.dataAtom, { value: null, loading: false });
    } else {
        if (!isValidTermoveObj(update.obj)) {
            console.log("invalid Termove object update", update);
            return;
        }
        const curValue: TermoveObjectDataItemType<TermoveObj> = globalStore.get(wov.dataAtom);
        if (curValue.value != null && curValue.value.version >= update.obj.version) {
            return;
        }
        console.log("TermoveObj updated", oref);
        globalStore.set(wov.dataAtom, { value: update.obj, loading: false });
    }
    return;
}

function updateTermoveObjects(vals: TermoveObjUpdate[]) {
    for (const val of vals) {
        updateTermoveObject(val);
    }
}

// gets the value of a TermoveObject from the cache.
// should provide getFn if it is available (e.g. inside of a jotai atom)
// otherwise it will use the globalStore.get function
function getObjectValue<T extends TermoveObj>(oref: string, getFn?: Getter): T {
    const wov = getTermoveObjectValue<T>(oref);
    if (getFn == null) {
        getFn = globalStore.get;
    }
    const atomVal = getFn(wov.dataAtom);
    return atomVal.value;
}

// sets the value of a TermoveObject in the cache.
// should provide setFn if it is available (e.g. inside of a jotai atom)
// otherwise it will use the globalStore.set function
function setObjectValue<T extends TermoveObj>(value: T, setFn?: Setter, pushToServer?: boolean) {
    const oref = makeORef(value.otype, value.oid);
    const wov = getTermoveObjectValue(oref, false);
    if (wov === undefined) {
        return;
    }
    if (setFn === undefined) {
        setFn = globalStore.set;
    }
    setFn(wov.dataAtom, { value: value, loading: false });
    if (pushToServer) {
        fireAndForget(() => ObjectService.UpdateObject(value, false));
    }
}

function seedTermoveObject<T extends TermoveObj>(obj: T): boolean {
    if (!isValidTermoveObj(obj)) {
        return false;
    }
    const oref = makeORef(obj.otype, obj.oid);
    let wov = waveObjectValueCache.get(oref);
    if (wov === undefined) {
        wov = createTermoveValueObject<T>(oref, false);
        waveObjectValueCache.set(oref, wov);
    }
    wov.pendingPromise = null;
    globalStore.set(wov.dataAtom, { value: obj, loading: false });
    return true;
}

export {
    callBackendService,
    getObjectValue,
    getTermoveObjectAtom,
    getTermoveObjectLoadingAtom,
    isTermoveObjectNullAtom,
    loadAndPinTermoveObject,
    makeORef,
    mockObjectForPreview,
    reloadTermoveObject,
    seedTermoveObject,
    setObjectValue,
    splitORef,
    updateTermoveObject,
    updateTermoveObjects,
    useTermoveObjectValue,
    wpsSubscribeToObject,
};
