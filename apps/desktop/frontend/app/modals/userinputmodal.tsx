// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { Modal } from "@/app/modals/modal";
import { useIsUiChinese } from "@/app/store/ui-language";
import { Markdown } from "@/element/markdown";
import { modalsModel } from "@/store/modalmodel";
import * as keyutil from "@/util/keyutil";
import { fireAndForget } from "@/util/util";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { UserInputService } from "../store/services";

function localizeUserInputTitle(title: string, isChinese: boolean): string {
    if (!isChinese || !title) {
        return title;
    }
    const map: Record<string, string> = {
        "Password Authentication": "密码身份验证",
        "Publickey Auth + Passphrase": "SSH 私钥密码验证",
        "Keyboard Interactive Authentication": "键盘交互式身份验证",
        "Known Hosts Key Missing": "未知远程主机密钥",
        "Known Hosts File Missing": "未找到 known_hosts 文件",
        "Install Termove Shell Extensions": "安装 Termove 远程 Shell 扩展",
    };
    return map[title] ?? title;
}

function localizeUserInputButtonLabel(label: string | undefined, isChinese: boolean): string | undefined {
    if (!isChinese || !label) {
        return label;
    }
    const map: Record<string, string> = {
        "Install wsh": "安装扩展 (wsh)",
        "No wsh": "暂不安装",
        Cancel: "取消",
        Ok: "确定",
        OK: "确定",
    };
    return map[label] ?? label;
}

function localizeUserInputCheckbox(msg: string, isChinese: boolean): string {
    if (!isChinese || !msg) {
        return msg;
    }
    if (msg === "Automatically install for all connections") {
        return "为所有远程连接自动安装";
    }
    return msg;
}

function localizeUserInputQueryText(text: string, isChinese: boolean): string {
    if (!isChinese || !text) {
        return text;
    }
    const passphraseMatch = text.match(/^Enter passphrase for the SSH key:\s*([\s\S]+)$/);
    if (passphraseMatch) {
        return `请输入 SSH 私钥密码：${passphraseMatch[1]}`;
    }
    const passwordMatch = text.match(/^Password Authentication requested from connection\s*\n([\s\S]+?)\n\nPassword:$/);
    if (passwordMatch) {
        return `远程连接请求密码身份验证  \n${passwordMatch[1]}\n\n密码：`;
    }
    const kbdMatch = text.match(/^Keyboard Interactive Authentication requested from connection\s*\n([\s\S]+?)\n\n([\s\S]*)$/);
    if (kbdMatch) {
        return `远程连接请求交互式身份验证  \n${kbdMatch[1]}\n\n${kbdMatch[2]}`;
    }
    const wshInstallMatch = text.match(
        /^Termove requires Termove Shell Extensions to be\s+installed on "([^"]+)"\s+to ensure a seamless experience\.\s+Would you like to install them\?$/
    );
    if (wshInstallMatch) {
        return `为获得完整的跨设备文件与持久会话体验，Termove 需要在“${wshInstallMatch[1]}”上安装 Termove 远程 Shell 扩展 (wsh)。\n\n是否现在安装？`;
    }
    const unknownKeyMatch = text.match(
        /^The authenticity of host '([^']+)' can't be established as it \*\*does not exist in any checked known_hosts files\*\*\. The host you are attempting to connect to provides this (\S+) key:\s*\n([\s\S]+?)\.\n\n\*\*Would you like to continue connecting\?\*\* If so, the key will be permanently added to the file ([\s\S]+?) to protect from future man-in-the-middle attacks\.$/
    );
    if (unknownKeyMatch) {
        return `无法确认主机 '${unknownKeyMatch[1]}' 的真实性，因为**在已检查的 known_hosts 文件中未找到该主机记录**。目标主机提供的 ${unknownKeyMatch[2]} 公钥指纹为：  \n${unknownKeyMatch[3]}\n\n**是否继续连接？** 确认后，该主机密钥将永久写入 ${unknownKeyMatch[4]}，以防范后续中间人攻击。`;
    }
    const missingKnownHostsMatch = text.match(
        /^The authenticity of host '([^']+)' can't be established as \*\*no known_hosts files could be found\*\*\. The host you are attempting to connect to provides this (\S+) key:\s*\n([\s\S]+?)\.\n\n\*\*Would you like to continue connecting\?\*\* If so:\s*\n- ([\s\S]+?)\s+will be created\s*\n- the key will be added to ([\s\S]+?)\n\nThis will protect from future man-in-the-middle attacks\.$/
    );
    if (missingKnownHostsMatch) {
        return `无法确认主机 '${missingKnownHostsMatch[1]}' 的真实性，因为**未找到任何 known_hosts 文件**。目标主机提供的 ${missingKnownHostsMatch[2]} 公钥指纹为：  \n${missingKnownHostsMatch[3]}\n\n**是否继续连接？** 确认后：  \n- 将创建 ${missingKnownHostsMatch[4]}  \n- 并将该主机密钥写入 ${missingKnownHostsMatch[5]}\n\n以防范后续中间人攻击。`;
    }
    return text;
}

const UserInputModal = (userInputRequest: UserInputRequest) => {
    const isChinese = useIsUiChinese();
    const [responseText, setResponseText] = useState("");
    const [countdown, setCountdown] = useState(Math.floor(userInputRequest.timeoutms / 1000));
    const checkboxRef = useRef<HTMLInputElement>(null);

    const handleSendErrResponse = useCallback(() => {
        fireAndForget(() =>
            UserInputService.SendUserInputResponse({
                type: "userinputresp",
                requestid: userInputRequest.requestid,
                errormsg: "Canceled by the user",
            })
        );
        modalsModel.popModal();
    }, [responseText, userInputRequest]);

    const handleSendText = useCallback(() => {
        fireAndForget(() =>
            UserInputService.SendUserInputResponse({
                type: "userinputresp",
                requestid: userInputRequest.requestid,
                text: responseText,
                checkboxstat: checkboxRef?.current?.checked ?? false,
            })
        );
        modalsModel.popModal();
    }, [responseText, userInputRequest]);

    const handleSendConfirm = useCallback(
        (response: boolean) => {
            fireAndForget(() =>
                UserInputService.SendUserInputResponse({
                    type: "userinputresp",
                    requestid: userInputRequest.requestid,
                    confirm: response,
                    checkboxstat: checkboxRef?.current?.checked ?? false,
                })
            );
            modalsModel.popModal();
        },
        [userInputRequest]
    );

    const handleSubmit = useCallback(() => {
        switch (userInputRequest.responsetype) {
            case "text":
                handleSendText();
                break;
            case "confirm":
                handleSendConfirm(true);
                break;
        }
    }, [handleSendConfirm, handleSendText, userInputRequest.responsetype]);

    const handleKeyDown = useCallback(
        (waveEvent: TermoveKeyboardEvent): boolean => {
            if (keyutil.checkKeyPressed(waveEvent, "Escape")) {
                handleSendErrResponse();
                return true;
            }
            if (keyutil.checkKeyPressed(waveEvent, "Enter")) {
                handleSubmit();
                return true;
            }
			return false;
        },
        [handleSendErrResponse, handleSubmit]
    );

    const localizedQuery = useMemo(
        () => localizeUserInputQueryText(userInputRequest.querytext, isChinese),
        [userInputRequest.querytext, isChinese]
    );

    const queryText = useMemo(() => {
        if (userInputRequest.markdown) {
            return <Markdown text={localizedQuery} />;
        }
        return <span>{localizedQuery}</span>;
    }, [userInputRequest.markdown, localizedQuery]);

    const inputBox = useMemo(() => {
        if (userInputRequest.responsetype === "confirm") {
            return <></>;
        }
        return (
            <input
                type={userInputRequest.publictext ? "text" : "password"}
                onChange={(e) => setResponseText(e.target.value)}
                value={responseText}
                maxLength={400}
                className="resize-none bg-panel rounded-md border border-border py-1.5 pl-4 min-h-[30px] text-inherit cursor-text focus:ring-2 focus:ring-accent focus:outline-none"
                autoFocus={true}
                onKeyDown={(e) => keyutil.keydownWrapper(handleKeyDown)(e)}
            />
        );
    }, [userInputRequest.responsetype, userInputRequest.publictext, responseText, handleKeyDown, setResponseText]);

    const optionalCheckbox = useMemo(() => {
        if (userInputRequest.checkboxmsg == "") {
            return <></>;
        }
        return (
            <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-1.5">
                    <input
                        type="checkbox"
                        id={`uicheckbox-${userInputRequest.requestid}`}
                        className="accent-accent cursor-pointer"
                        ref={checkboxRef}
                    />
                    <label htmlFor={`uicheckbox-${userInputRequest.requestid}`} className="cursor-pointer">
                        {localizeUserInputCheckbox(userInputRequest.checkboxmsg, isChinese)}
                    </label>
                </div>
            </div>
        );
    }, [userInputRequest.checkboxmsg, userInputRequest.requestid, isChinese]);

    useEffect(() => {
        let timeout: ReturnType<typeof setTimeout>;
        if (countdown <= 0) {
            timeout = setTimeout(() => {
                handleSendErrResponse();
            }, 300);
        } else {
            timeout = setTimeout(() => {
                setCountdown(countdown - 1);
            }, 1000);
        }
        return () => clearTimeout(timeout);
    }, [countdown]);

    const handleNegativeResponse = useCallback(() => {
        switch (userInputRequest.responsetype) {
            case "text":
                handleSendErrResponse();
                break;
            case "confirm":
                handleSendConfirm(false);
                break;
        }
    }, [userInputRequest.responsetype, handleSendErrResponse, handleSendConfirm]);

    return (
        <Modal
            className="pt-6 pb-4 px-5"
            onOk={() => handleSubmit()}
            onCancel={() => handleNegativeResponse()}
            onClose={() => handleSendErrResponse()}
            okLabel={localizeUserInputButtonLabel(userInputRequest.oklabel, isChinese)}
            cancelLabel={localizeUserInputButtonLabel(userInputRequest.cancellabel, isChinese)}
        >
            <div className="font-bold text-primary mx-4 pb-2.5">
                {localizeUserInputTitle(userInputRequest.title, isChinese) +
                    (isChinese ? `（${countdown} 秒）` : ` (${countdown}s)`)}
            </div>
            <div className="flex flex-col justify-between gap-4 mx-4 mb-4 max-w-[500px] font-mono text-primary">
                {queryText}
                {inputBox}
                {optionalCheckbox}
            </div>
        </Modal>
    );
};

UserInputModal.displayName = "UserInputModal";

export { UserInputModal };
