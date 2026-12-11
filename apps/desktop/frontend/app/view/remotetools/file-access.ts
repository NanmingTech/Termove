import { TabRpcClient } from "@/app/store/wshrpcutil";
import type { TermoveEnv } from "@/app/waveenv/waveenv";
import { formatRemoteUri } from "@/util/waveutil";

export type FileLocation = {
    host: string;
    dir: string;
    sftp?: { id: string; host: string; port?: number; config?: string };
};
export function fileAccess(env: TermoveEnv, location: FileLocation) {
    const { rpc } = env;
    const uri = (path: string) => formatRemoteUri(path, location.host);
    async function sftp<T>(operation: SftpOperation): Promise<T> {
        const result = await env.electron.remoteTools({ op: "sftp-request", id: location.sftp.id, operation });
        return result.sftpValue as T;
    }
    if (location.sftp)
        return {
            stat: (path: string) => sftp<FileInfo>({ op: "stat", path }),
            list: (path: string) => sftp<FileInfo[]>({ op: "list", path }),
            read: (path: string, offset: number, size: number) => sftp<string>({ op: "read", path, offset, size }),
            mkdir: (path: string) => sftp<void>({ op: "mkdir", path }),
            create: (path: string, mode: number) => sftp<void>({ op: "create", path, mode }),
            append: (path: string, data: string) => sftp<void>({ op: "append", path, data }),
            move: (path: string, destination: string) => sftp<void>({ op: "move", path, destination }),
            discard: (path: string, _recursive: boolean) => sftp<void>({ op: "discard", path }),
        };
    return {
        stat: (path: string) => rpc.FileInfoCommand(TabRpcClient, { info: { path: uri(path) } }),
        list: async (path: string) => {
            const list: FileInfo[] = [];
            for await (const chunk of rpc.FileListStreamCommand(TabRpcClient, { path: uri(path) }))
                list.push(...(chunk.fileinfo ?? []));
            return list;
        },
        read: async (path: string, offset: number, size: number) =>
            (await rpc.FileReadCommand(TabRpcClient, { info: { path: uri(path) }, at: { offset, size } })).data64,
        mkdir: (path: string) => rpc.FileMkdirCommand(TabRpcClient, { info: { path: uri(path) } }),
        create: (path: string, mode: number) =>
            rpc.FileCreateCommand(TabRpcClient, { info: { path: uri(path), mode } }),
        append: (path: string, data: string) =>
            rpc.FileAppendCommand(TabRpcClient, { info: { path: uri(path) }, data64: data }),
        move: (source: string, target: string) =>
            rpc.FileMoveCommand(TabRpcClient, { srcuri: uri(source), desturi: uri(target) }),
        discard: (path: string, recursive: boolean) =>
            rpc.FileDeleteCommand(TabRpcClient, { path: uri(path), recursive }),
    };
}
