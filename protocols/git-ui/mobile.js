// Each native bridge loads only bundled resources. Credentials never use browser storage.
(function () {
    const android = globalThis.TermoveGit;
    if (android) document.documentElement.classList.add("android");
    const ios = globalThis.webkit?.messageHandlers.git;
    const pending = new Map();
    let next = 0;
    globalThis.receiveGit = (id, response) => {
        pending.get(id)?.(response);
        pending.delete(id);
    };
    async function request(input) {
        if (ios) return JSON.parse(await ios.postMessage(JSON.stringify(input)));
        return new Promise((resolve) => {
            const id = ++next;
            pending.set(id, resolve);
            android.request(id, JSON.stringify(input));
        });
    }
    request({ op: "settings" }).then((options) => {
        options.onDraft = (value) => request({ op: "draft", value });
        globalThis.mountGitWorkspace(document.querySelector("main"), options, request);
    });
})();
