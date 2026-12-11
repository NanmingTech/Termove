import { createHash, randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { expect, it } from "vitest";
import { transferTree } from "../frontend/app/view/remotetools/transfers";
import type { TermoveEnv } from "../frontend/app/waveenv/waveenv";
import { SftpSession } from "./sftp-session";

const helper = process.env.TERMOVE_TEST_SFTP_HELPER;
const config = process.env.TERMOVE_TEST_SFTP_CONFIG;
const host = process.env.TERMOVE_TEST_SFTP_HOST;
const sourceHost = process.env.TERMOVE_TEST_SFTP_SOURCE_HOST;
const sourceDir = process.env.TERMOVE_TEST_SFTP_SOURCE_DIR;
it.skipIf(!helper || !config || !host || !sourceHost || !sourceDir)(
    "copies between two real SFTP panes, removes interrupted staging and retries",
    async () => {
        const owner = Object.assign(new EventEmitter(), { id: 12 }) as unknown as Electron.WebContents;
        const source = new SftpSession(helper, ["--config", config, "--", sourceHost], owner),
            dest = new SftpSession(helper, ["--config", config, "--", host], owner);
        try {
            const [, location] = await Promise.all([source.ready, dest.ready]);
            const folder = String(location),
                id = randomUUID(),
                name = "two-pane-" + id;
            const seed = sourceDir + "/.termove-transfer-" + id;
            const content = Buffer.alloc(512 * 1024, 37);
            await source.request({ op: "create", path: seed, mode: 0o600 });
            await source.request({ op: "append", path: seed, data: content.toString("base64") });
            await source.request({ op: "append", path: seed, data: "YQ==" });
            await source.request({ op: "move", path: seed, destination: sourceDir + "/" + name });
            const entry = (await source.request({ op: "stat", path: sourceDir + "/" + name })) as FileInfo;
            const job = {
                from: { host: sourceHost, dir: sourceDir, sftp: { id: source.id, host: sourceHost } },
                to: { host, dir: folder, sftp: { id: dest.id, host } },
                entry,
            };
            const env = {
                electron: {
                    remoteTools: async (action: { id: string; operation: SftpOperation }) => ({
                        sftpValue: await (action.id === source.id ? source : dest).request(action.operation),
                    }),
                },
            } as unknown as TermoveEnv;
            const stop = new AbortController();
            await expect(transferTree(env, job, stop.signal, () => stop.abort())).rejects.toThrow();
            expect(((await dest.request({ op: "stat", path: folder + "/" + name })) as FileInfo).notfound).toBe(true);
            await transferTree(env, job, new AbortController().signal, () => {});
            const first = Buffer.from(
                (await dest.request({ op: "read", path: folder + "/" + name, size: content.length })) as string,
                "base64"
            );
            expect(first.equals(content)).toBe(true);
            expect(await dest.request({ op: "read", path: folder + "/" + name, offset: content.length, size: 1 })).toBe(
                "YQ=="
            );
        } finally {
            source.close();
            dest.close();
        }
    },
    30000
);
it.skipIf(!helper || !config || !host)(
    "uploads, lists, downloads and recovers an editor conflict on an OpenSSH-only host",
    async () => {
        const owner = Object.assign(new EventEmitter(), { id: 11 }) as unknown as Electron.WebContents;
        const client = new SftpSession(helper, ["--config", config, "--", host], owner);
        try {
            const home = String(await client.ready);
            const id = randomUUID();
            const temp = home + "/.termove-transfer-" + id,
                dest = home + "/verified-" + id;
            const text = Buffer.from("verified SFTP content\n");
            const call = (op: SftpOperation) => client.request(op);
            await call({ op: "mkdir", path: temp });
            await call({ op: "create", path: temp + "/item.txt", mode: 0o600 });
            await call({ op: "append", path: temp + "/item.txt", data: text.toString("base64") });
            await call({ op: "move", path: temp, destination: dest });
            expect(((await call({ op: "list", path: dest })) as FileInfo[]).map((x) => x.name)).toEqual(["item.txt"]);
            const path = dest + "/item.txt";
            const read = async (file: string) =>
                Buffer.from((await call({ op: "read", path: file, size: 200 })) as string, "base64").toString();
            expect(await read(path)).toBe(text.toString());
            const expected = createHash("sha256").update(text).digest("hex");
            const save = (value: string) =>
                call({ op: "save-editor", path, expected, data: Buffer.from(value).toString("base64") });
            expect(await save("first editor")).toBe(path);
            const recovery = (await save("second editor")) as string;
            expect(recovery).toContain(".termove-recovery-");
            expect(await read(path)).toBe("first editor");
            expect(await read(recovery)).toBe("second editor");
            const discarded = home + "/.termove-transfer-" + randomUUID();
            await call({ op: "create", path: discarded, mode: 0o600 });
            await call({ op: "discard", path: discarded });
            expect(((await call({ op: "stat", path: discarded })) as FileInfo).notfound).toBe(true);
        } finally {
            client.close();
        }
    },
    30000
);
