#!/usr/bin/env python3
"""Disposable, loopback-only SSH/SFTP/Git peer for package acceptance.

Requires paramiko in a temporary host venv. No real user keys or login accepted.
Usage: python package-ssh-peer.py /tmp/termove-ssh-fixture --port 22228
Use the generated client.pem and known_hosts on Termove_API_35. If host NAT is
unavailable, use adb reverse tcp:22228 tcp:22228, connect to 127.0.0.1 and set
-o HostKeyAlias=[10.0.2.2]:22228. Remove the temporary keys after acceptance.
"""
import argparse
import hashlib
import os
from pathlib import Path
import socket
import subprocess
import threading
import zlib
import paramiko

parser = argparse.ArgumentParser()
parser.add_argument('directory', type=Path)
parser.add_argument('--port', type=int, default=22228)
args = parser.parse_args()
args.directory.mkdir(parents=True, exist_ok=True)
root = args.directory.resolve()
key = paramiko.RSAKey.generate(2048)
client = paramiko.RSAKey.generate(2048)
client.write_private_key_file(str(root / 'client.pem'))
(root / 'client.pem').chmod(0o600)
(root / 'known_hosts').write_text(f'[10.0.2.2]:{args.port} {key.get_name()} {key.get_base64()}\n')
repo = root / 'fixture.git'
subprocess.run(['git', 'init', '--bare', str(repo)], check=True, stdout=subprocess.DEVNULL)
def object_id(kind, data):
    content = f'{kind} {len(data)}\0'.encode() + data
    sha = hashlib.sha1(content).hexdigest()
    target = repo / 'objects' / sha[:2] / sha[2:]
    target.parent.mkdir(exist_ok=True); target.write_bytes(zlib.compress(content))
    return sha
blob = object_id('blob', b'TERMOVE_GIT_OK\n')
tree = object_id('tree', b'100644 README.txt\0' + bytes.fromhex(blob))
commit = object_id('commit', f'tree {tree}\nauthor Fixture <fixture@example.invalid> 1 +0000\ncommitter Fixture <fixture@example.invalid> 1 +0000\n\nFixture\n'.encode())
(repo / 'refs/heads/main').write_text(commit + '\n')
(repo / 'HEAD').write_text('ref: refs/heads/main\n')

class Handle(paramiko.SFTPHandle):
    def stat(self): return paramiko.SFTPAttributes.from_stat(os.fstat(self.readfile.fileno()))
    def chattr(self, attr): return paramiko.SFTP_OK

class Sftp(paramiko.SFTPServerInterface):
    def local(self, path):
        target = root / 'upload' / path.lstrip('/')
        if not target.resolve().is_relative_to(root / 'upload'): raise OSError('outside fixture')
        return target
    def stat(self, path):
        try: return paramiko.SFTPAttributes.from_stat(self.local(path).stat())
        except OSError as error: return paramiko.SFTPServer.convert_errno(error.errno or 2)
    lstat = stat
    def open(self, path, flags, attr):
        try:
            target = self.local(path); target.parent.mkdir(parents=True, exist_ok=True)
            fd = os.open(target, flags, 0o600)
            mode = 'r+b' if flags & os.O_RDWR else ('wb' if flags & os.O_WRONLY else 'rb')
            stream = os.fdopen(fd, mode)
            handle = Handle(flags)
            handle.readfile = stream; handle.writefile = stream
            return handle
        except OSError as error: return paramiko.SFTPServer.convert_errno(error.errno or 2)

class SftpServer(paramiko.SFTPServer):
    def start_subsystem(self, name, transport, channel):
        try: super().start_subsystem(name, transport, channel)
        finally: channel.send_exit_status(0)

class Peer(paramiko.ServerInterface):
    def check_auth_publickey(self, username, candidate):
        return paramiko.AUTH_SUCCESSFUL if username == 'termove' and candidate == client else paramiko.AUTH_FAILED
    def get_allowed_auths(self, username): return 'publickey'
    def check_channel_request(self, kind, chanid): return paramiko.OPEN_SUCCEEDED if kind == 'session' else paramiko.OPEN_FAILED_ADMINISTRATIVELY_PROHIBITED
    def check_channel_exec_request(self, channel, command):
        if command == b'printf TERMOVE_SSH_OK':
            def reply(): channel.sendall(b'TERMOVE_SSH_OK'); channel.send_exit_status(0); channel.close()
            threading.Thread(target=reply, daemon=True).start(); return True
        if command != b"git-upload-pack '/fixture.git'": return False
        def git():
            process = subprocess.Popen(['git-upload-pack', str(repo)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            def incoming():
                try:
                    while data := channel.recv(65536): process.stdin.write(data); process.stdin.flush()
                except (OSError, EOFError): pass
                finally: process.stdin.close()
            def errors():
                try:
                    while data := os.read(process.stderr.fileno(), 65536): channel.sendall_stderr(data)
                except (OSError, EOFError): pass
            threading.Thread(target=incoming, daemon=True).start()
            threading.Thread(target=errors, daemon=True).start()
            try:
                while data := os.read(process.stdout.fileno(), 65536): channel.sendall(data)
                channel.send_exit_status(process.wait())
            finally: channel.close(); process.kill() if process.poll() is None else None
        threading.Thread(target=git, daemon=True).start(); return True

def connection(sock):
    transport = paramiko.Transport(sock)
    transport.add_server_key(key)
    transport.set_subsystem_handler('sftp', SftpServer, sftp_si=Sftp)
    try:
        transport.start_server(server=Peer())
        channels = []
        while transport.is_active():
            channel = transport.accept(1)
            if channel is not None: channels.append(channel)
    except (EOFError, OSError, paramiko.SSHException): pass
    finally: transport.close()

with socket.socket() as listener:
    listener.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    listener.bind(('127.0.0.1', args.port)); listener.listen(8)
    print(f'Ready on loopback port {args.port}; temporary credentials in {root}', flush=True)
    while True:
        sock, _ = listener.accept()
        threading.Thread(target=connection, args=(sock,), daemon=True).start()
