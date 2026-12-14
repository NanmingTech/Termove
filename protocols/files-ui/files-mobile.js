// Each native bridge loads only bundled resources. Credentials never use browser storage.
(function () {
    const android = globalThis.TermoveFiles;
    if (android) document.documentElement.classList.add("android");
    const ios = globalThis.webkit?.messageHandlers?.files;
    const pending = new Map();
    let next = 0;
    globalThis.receiveFiles = (id, response) => {
        pending.get(id)?.(response);
        pending.delete(id);
    };
    async function request(input) {
        if (ios) return JSON.parse(await ios.postMessage(JSON.stringify(input)));
        if (android) {
            return new Promise((resolve) => {
                const id = ++next;
                pending.set(id, resolve);
                android.request(id, JSON.stringify(input));
            });
        }
        return { error: "unavailable" };
    }
    request({ op: "settings" }).then((options) => {
        const api = globalThis.mountFilesWorkspace(document.querySelector("main"), options || {}, request);
        globalThis.onFilesNativeEvent = (event) => api?.onNativeEvent?.(event);
    });
})();
