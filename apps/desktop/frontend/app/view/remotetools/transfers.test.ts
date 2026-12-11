import type { TermoveEnv } from "@/app/waveenv/waveenv";
import { atom } from "jotai";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { resolveRetryLocation, Transfers, transferTree } from "./transfers";
vi.mock("@/app/store/ui-language", () => ({useUiText: () => (english:string) => english}));

it("shows the same app-saved hosts and OpenSSH aliases once in each file pane", () => {
    const env = {
        atoms: {
            fullConfigAtom: atom({
                connections: {
                    "termove-session-unit1234": { "ssh:hostname": "lab.example", "ssh:user": "sam" },
                    shared: { "ssh:hostname": "same.example" },
                    secretHost: { "display:hidden": true },
                },
            }),
        },
    } as unknown as TermoveEnv;
    const html = renderToStaticMarkup(createElement(Transfers, { env, hosts: ["shared", "work", "*"] }));
    const selectors = [...html.matchAll(/<select\b[^>]*>([\s\S]*?)<\/select>/g)].map((match) => match[1]);
    expect(selectors).toHaveLength(2);
    for (const options of selectors) {
        expect(options).toMatch(/value="" selected="">This computer/);
        expect(options.match(/value="shared"/g)).toHaveLength(1);
        expect(options.match(/value="work"/g)).toHaveLength(1);
        expect(options).toContain('value="termove-session-unit1234">sam@lab.example:22');
        expect(options).not.toContain("secretHost");
        expect(options).not.toContain('value="*"');
    }
});

it("keeps originals and existing destinations intact across interruption and retry", async () => {
    const bytes = Buffer.alloc(750000, 23),
        files = new Map<string, Buffer>([["wsh://left/~/dir/sample.bin", bytes]]);
    const rpc = {
        FileInfoCommand: vi.fn(async (_, { info }) =>
            files.has(info.path) ? { size: files.get(info.path).length, modtime: 10 } : { notfound: true }
        ),
        FileMkdirCommand: vi.fn(async () => {}),
        FileListStreamCommand: vi.fn(async function* (_client: unknown, _params: { path: string }) {
            yield { fileinfo: [{ name: "sample.bin", size: bytes.length, modtime: 10 }] };
        }),
        FileCreateCommand: vi.fn(async (_, { info }) => {
            files.set(info.path, Buffer.alloc(0));
        }),
        FileReadCommand: vi.fn(async (_, { info, at }) => ({
            data64: files
                .get(info.path)
                .subarray(at.offset, at.offset + at.size)
                .toString("base64"),
        })),
        FileAppendCommand: vi.fn(async (_, { info, data64 }) => {
            files.set(info.path, Buffer.concat([files.get(info.path), Buffer.from(data64, "base64")]));
        }),
        FileDeleteCommand: vi.fn(async (_, { path }) => {
            for (const key of files.keys()) if (key === path || key.startsWith(path + "/")) files.delete(key);
        }),
        FileMoveCommand: vi.fn(async (_, { srcuri, desturi }) => {
            for (const [key, b] of [...files])
                if (key === srcuri || key.startsWith(srcuri + "/")) {
                    files.delete(key);
                    files.set(desturi + key.slice(srcuri.length), b);
                }
        }),
    };
    const env = { rpc } as unknown as TermoveEnv;
    const job = {
        from: { host: "left", dir: "~" },
        to: { host: "right", dir: "~" },
        entry: { name: "dir", path: "~/dir", isdir: true },
    };
    const cancel = new AbortController();
    await expect(transferTree(env, job, cancel.signal, () => cancel.abort())).rejects.toThrow();
    expect([...files.keys()]).toEqual(["wsh://left/~/dir/sample.bin"]);
    await transferTree(env, job, new AbortController().signal, () => {});
    expect(files.get("wsh://right/~/dir/sample.bin").equals(bytes)).toBe(true);
    expect(rpc.FileListStreamCommand.mock.calls[0][1]).toEqual({ path: "wsh://left/~/dir" });
});

it("keeps SFTP retry bound to its own pane and SSH config even when both panes share alias and port", () => {
    const prevLeft = {
        host: "prod",
        dir: "/srv/a",
        sftp: { id: "left-sftp-1", host: "prod", port: 22, config: "cfg-a" },
    };
    const prevRight = {
        host: "prod",
        dir: "/srv/b",
        sftp: { id: "right-sftp-1", host: "prod", port: 22, config: "cfg-b" },
    };
    const currentLeft = {
        host: "prod",
        dir: "/srv/a",
        sftp: { id: "left-sftp-1", host: "prod", port: 22, config: "cfg-a" },
    };
    const reconnectedRight = {
        host: "prod",
        dir: "/srv/b",
        sftp: { id: "right-sftp-2", host: "prod", port: 22, config: "cfg-b" },
    };

    expect(resolveRetryLocation(prevRight, "right", currentLeft, reconnectedRight).sftp?.id).toBe("right-sftp-2");
    expect(resolveRetryLocation(prevLeft, "left", currentLeft, reconnectedRight).sftp?.id).toBe("left-sftp-1");

    const switchedConfigRight = {
        host: "prod",
        dir: "/srv/b",
        sftp: { id: "wrong-config-sftp", host: "prod", port: 22, config: "cfg-a" },
    };
    expect(resolveRetryLocation(prevRight, "right", currentLeft, switchedConfigRight).sftp?.id).toBe("right-sftp-1");
});
