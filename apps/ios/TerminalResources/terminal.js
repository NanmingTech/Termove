if (document.documentElement.lang === "zh-Hans") {
    document.title = "终端";
    Terminal.strings.promptLabel = "终端输入";
    Terminal.strings.tooMuchOutput = "输出过多，请滚动查看。";
}
const terminal = new Terminal({fontSize: 13, scrollback: 1000, theme: {background: "#141414"}});
const fit = new FitAddon.FitAddon();
terminal.loadAddon(fit);
terminal.open(document.getElementById("terminal"));
const send = (event) => window.webkit.messageHandlers.terminal.postMessage(event);
const reportModes = () =>
    send({
        op: "modes",
        applicationCursorKeys: Boolean(terminal.modes?.applicationCursorKeysMode),
        bracketedPaste: Boolean(terminal.modes?.bracketedPasteMode),
    });
document.addEventListener("paste", event => {
    const data = event.clipboardData?.getData("text/plain");
    if (data && /[\r\n]/.test(data)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        send({op:"paste", data});
    }
}, true);
terminal.onData(data => send({op:"input", data}));
terminal.onResize(({cols,rows})=>send({op:"resize",cols,rows}));
new ResizeObserver(() => fit.fit()).observe(document.body);
window.writeFrame = value => {
    if (!value) {
        reportModes();
        return;
    }
    terminal.write(value, reportModes);
};
window.setDraftMode = enabled => {
    terminal.options.disableStdin = enabled;
    if (enabled) terminal.blur();
    if (terminal.textarea) terminal.textarea.disabled = enabled;
};
window.setTerminalFont = value => {
    terminal.options.fontSize = value;
    fit.fit();
};
fit.fit();
send({op:"ready",cols:terminal.cols,rows:terminal.rows});
