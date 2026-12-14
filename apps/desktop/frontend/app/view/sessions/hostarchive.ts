// Copyright 2026, Nanming Tech.
// SPDX-License-Identifier: Apache-2.0

import { uiText } from "@/app/store/ui-language";
import { readSessionLink } from "./sessionlink";

export type ArchivedHost = { name: string; group: string; link: string };
export const MaxArchive = 512 * 1024;
function base64(bytes: Uint8Array): string {
    return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
}
function bytes(value: string) {
    return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}
async function derive(password: string, salt: Uint8Array<ArrayBuffer>) {
    if (!password || password.length > 1024)
        throw new Error(uiText("Enter the archive passphrase.", "请输入归档口令。"));
    const input = new TextEncoder().encode(password.normalize("NFC"));
    const key = await crypto.subtle.importKey("raw", input, "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
        { name: "PBKDF2", hash: "SHA-256", salt, iterations: 600000 },
        key,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"]
    );
}
function validate(hosts: ArchivedHost[]): ArchivedHost[] {
    if (!Array.isArray(hosts) || hosts.length < 1 || hosts.length > 100)
        throw new Error(uiText("Choose 1–100 hosts.", "请选择 1 到 100 台主机。"));
    return hosts.map(({ name, group, link }) => {
        if (
            typeof name !== "string" ||
            name.length > 100 ||
            typeof group !== "string" ||
            group.length > 64 ||
            /[\x00-\x1f\x7f]/.test(name + group) ||
            typeof link !== "string"
        )
            throw new Error(uiText("Invalid host entry.", "主机条目格式无效。"));
        readSessionLink(link);
        return { name, group, link };
    });
}
export async function encryptHosts(hosts: ArchivedHost[], password: string) {
    if (password.length < 12)
        throw new Error(uiText("Use a passphrase of at least 12 characters.", "请使用至少 12 个字符的归档口令。"));
    const plain = new TextEncoder().encode(JSON.stringify(validate(hosts)));
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await derive(password, salt), plain);
    return JSON.stringify({
        format: "termove-hosts-v1",
        salt: base64(salt),
        iv: base64(iv),
        data: base64(new Uint8Array(cipher)),
    });
}
export async function decryptHosts(content: string, password: string) {
    if (content.length > MaxArchive) throw new Error(uiText("Archive too large.", "归档文件过大。"));
    const file = JSON.parse(content);
    if (file?.format !== "termove-hosts-v1" || typeof file.data !== "string")
        throw new Error(uiText("Choose an encrypted Termove hosts archive.", "请选择有效的 Termove 加密主机归档文件。"));
    const iv = bytes(file.iv),
        salt = bytes(file.salt);
    if (salt.length !== 16 || iv.length !== 12) throw new Error(uiText("Invalid archive.", "归档文件已损坏或格式无效。"));
    let plain: ArrayBuffer;
    try {
        plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await derive(password, salt), bytes(file.data));
    } catch {
        throw new Error(uiText("Incorrect passphrase or damaged archive.", "口令不正确或归档文件已损坏。"));
    }
    return validate(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plain)));
}
