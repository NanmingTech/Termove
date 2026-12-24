type RemoteToolAction =
    | { op: "sftp-connect"; host: string; port?: number; config?: string }
    | { op: "sftp-close"; id: string }
    | { op: "sftp-request"; id: string; operation: SftpOperation }
    | { op: "select-ssh-config" }
    | { op: "serial-ports" }
    | { op: "save-host-archive"; archive: string }
    | { op: "vnc-open"; host: string; port: number }
    | { op: "vnc-close"; id: string }
    | { op: "diagnose"; host: string; port: number }
    | { op: "probe-relay"; url: string }
    | { op: "forward"; host: string; localPort: number; destination: string; remotePort: number; config?: string }
    | { op: "tunnels" }
    | { op: "show-tunnel-owner"; id: string }
    | { op: "stop"; id: string }
    | { op: "run"; host: string; command: string; id?: string; config?: string }
    | { op: "cancel-run"; id: string }
    | { op: "viewer"; protocol: "rdp" | "vnc"; host: string; port: number };

type RemoteToolResult = {
    sftp?: { id: string; home: string };
    sftpValue?: unknown;
    sshConfig?: { id: string; name: string; path: string; hosts?: string[] };
    serialPorts?: string[];
    saved?: boolean;
    truncated?: boolean;
    vncId?: string;
    vncUrl?: string;
    message?: string;
    probeOk?: boolean;
    probeStatus?: number;
    exit?: number;
    tunnels?: {
        id: string;
        host: string;
        localPort: number;
        destination: string;
        remotePort: number;
        status: string;
        own?: boolean;
        active?: boolean;
    }[];
};

type SftpOperation = {
    op: "stat" | "list" | "create" | "mkdir" | "read" | "append" | "move" | "discard" | "save-editor";
    expected?: string;
    path: string;
    destination?: string;
    offset?: number;
    size?: number;
    data?: string;
    mode?: number;
};
