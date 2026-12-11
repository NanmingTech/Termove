"""Check X11 forwarding with an extracted Ubuntu OpenSSH server and WSLg.

Pass the private directory containing usr/sbin/sshd, usr/lib/openssh and libwrap.
The loopback server accepts a disposable key and exits after the test.
"""
import os
import pathlib
import socket
import subprocess
import sys
import tempfile
import time


def available_port():
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        return listener.getsockname()[1]


def check_window(client):
    display = subprocess.check_output(client + ["xdpyinfo | head -1"], text=True, timeout=12)
    if "localhost:" not in display:
        raise RuntimeError("Expected an SSH-forwarded X display")
    name = "TermoveX11Verification" + str(os.getpid())
    message = 'xmessage -timeout 6 -name ' + name + ' "Termove X11 forwarding test"'
    with subprocess.Popen(client + [message]) as window:
        try:
            for _ in range(50):
                listing = subprocess.check_output(["xwininfo", "-root", "-tree"], text=True)
                if name in listing:
                    print(display.strip(), "with named xmessage window visible in WSLg")
                    return
                time.sleep(0.1)
            raise RuntimeError("The forwarded window did not appear")
        finally:
            window.wait(timeout=10)


def main():
    base = pathlib.Path(sys.argv[1]).resolve()
    with tempfile.TemporaryDirectory(dir=base, prefix="run-") as directory:
        root = pathlib.Path(directory)
        environment = {**os.environ, "HOME": directory, "LD_LIBRARY_PATH": str(base / "usr/lib/x86_64-linux-gnu")}
        for key in ["user", "server"]:
            subprocess.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", str(root / key)],
                           check=True, env=environment)
        port = available_port()
        xauth = root / "xauth"
        xauth.write_text('#!/bin/sh\nexport XAUTHORITY="' + str(root / "Xauthority") + '"\nexec /usr/bin/xauth "$@"\n')
        xauth.chmod(0o700)
        (root / "Xauthority").touch(mode=0o600)
        (root / "known_hosts").write_text(f"[127.0.0.1]:{port} " + (root / "server.pub").read_text())
        user = subprocess.check_output(["id", "-un"], text=True).strip()
        conf = root / "sshd_config"
        conf.write_text("\n".join([
            "ListenAddress 127.0.0.1",
            f"Port {port}",
            f"HostKey {root / 'server'}",
            f"PidFile {root / 'pid'}",
            f"AuthorizedKeysFile {root / 'user.pub'}",
            f"AllowUsers {user}",
            "StrictModes no",
            "UsePAM no",
            "PasswordAuthentication no",
            "KbdInteractiveAuthentication no",
            "X11Forwarding yes",
            "X11UseLocalhost yes",
            f"XAuthLocation {xauth}",
            f"SshdSessionPath {base / 'usr/lib/openssh/sshd-session'}",
            f"SshdAuthPath {base / 'usr/lib/openssh/sshd-auth'}",
            f"SetEnv HOME={root} XAUTHORITY={root / 'Xauthority'}",
        ]) + "\n")
        with (root / "server.log").open("w") as log:
            server = subprocess.Popen([str(base / "usr/sbin/sshd"), "-D", "-e", "-f", str(conf)], stderr=log, env=environment)
            try:
                for _ in range(50):
                    if server.poll() is not None:
                        raise RuntimeError((root / "server.log").read_text())
                    try:
                        with socket.create_connection(("127.0.0.1", port), timeout=0.15):
                            break
                    except OSError:
                        time.sleep(0.1)
                client = ["ssh", "-X", "-o", "BatchMode=yes", "-o", "IdentitiesOnly=yes",
                          "-o", "UserKnownHostsFile=" + str(root / "known_hosts"),
                          "-i", str(root / "user"), "-p", str(port), "--", user + "@127.0.0.1"]
                check_window(client)
            finally:
                server.terminate()
                server.wait(timeout=3)


if __name__ == "__main__":
    main()
