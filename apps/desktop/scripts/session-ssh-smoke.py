#!/usr/bin/env python3
"""Real OpenSSH direct / ProxyJump / Mac-host smoke test, with disposable peers.

Requires Python 3 + paramiko and a locally built wsh. Only loopback listeners,
temporary keys and temporary HOME directories are used. No system sshd changes.
Pass --serve DIRECTORY to keep peers available for Android emulator acceptance.
"""
import argparse
import errno
import fcntl
import hashlib
import json
import os
from pathlib import Path
import pty
import select
import shlex
import signal
import socket
import struct
import subprocess
import tempfile
import termios
import threading
import time

import paramiko


def size(fd, cols=80, rows=24):
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', rows, cols, 0, 0))


class Peers:
    def __init__(self, root, helper, previous=None, mobile=None):
        self.mobile = mobile
        self.root = root
        self.listeners = []
        self.sessions = []
        self.children = []
        self.client = paramiko.RSAKey.generate(2048)
        self.keyfile = root / 'client.pem'
        self.client.write_private_key_file(str(self.keyfile))
        self.keyfile.chmod(0o600)
        self.known = root / 'known_hosts'
        self.known.write_text('')
        self.homes = {}
        self.ports = {}
        for role in ['target', 'mac']:
            home = root / role
            (home / '.termove/bin').mkdir(parents=True)
            (home / '.termove/bin/wsh').symlink_to(helper)
            if previous and role == 'target':
                prior = home / '.termbay' / 'bin' / 'termbay-session'
                prior.parent.mkdir(parents=True)
                prior.symlink_to(previous)
                (home / '.termove/bin/wsh').unlink()
                result = subprocess.check_output([str(prior), 'session', 'new', '--name', 'UpgradeFixture'],
                    env=dict(os.environ, HOME=str(home), SHELL='/bin/bash', TB_UPGRADE_MARKER='prior-shell'), timeout=15)
                self.ports['previous'] = json.loads(result)['id']
            self.homes[role] = home
            listener = socket.socket()
            listener.bind(('127.0.0.1', 0))
            listener.listen(8)
            self.listeners.append(listener)
            port = listener.getsockname()[1]
            self.ports[role] = port
            key = paramiko.RSAKey.generate(2048)
            with self.known.open('a') as stream:
                stream.write(f'[127.0.0.1]:{port} {key.get_name()} {key.get_base64()}\n')
            threading.Thread(target=self.accept, args=(listener, key, role), daemon=True).start()
        self.config = root / 'ssh_config'
        self.config.write_text(
            f'Host *\n  User termove\n  HostName 127.0.0.1\n  IdentityFile {self.keyfile}\n'
            f'  UserKnownHostsFile {self.known}\n  StrictHostKeyChecking yes\n  IdentitiesOnly yes\n'
            '  BatchMode yes\n  ConnectTimeout 5\n  ForwardAgent no\n'
            f'Host target via-mac\n  Port {self.ports["target"]}\n'
            f'Host mac\n  Port {self.ports["mac"]}\nHost via-mac\n  ProxyJump mac\n')
        (root / 'fixture.json').write_text(json.dumps(self.ports))

    def accept(self, listener, key, role):
        while True:
            try:
                sock, _ = listener.accept()
            except OSError:
                return
            threading.Thread(target=self.connection, args=(sock, key, role), daemon=True).start()

    def connection(self, sock, key, role):
        fixture = self

        class Peer(paramiko.ServerInterface):
            def __init__(self):
                self.destinations = {}
                self.fds = {}
                self.sizes = {}

            def check_auth_publickey(self, username, candidate):
                return paramiko.AUTH_SUCCESSFUL if username == 'termove' and candidate == fixture.client else paramiko.AUTH_FAILED

            def get_allowed_auths(self, username):
                return 'publickey'

            def check_channel_request(self, kind, chanid):
                return paramiko.OPEN_SUCCEEDED if kind == 'session' else paramiko.OPEN_FAILED_ADMINISTRATIVELY_PROHIBITED

            def check_channel_direct_tcpip_request(self, chanid, origin, destination):
                if role != 'mac' or destination != ('127.0.0.1', fixture.ports['target']):
                    return paramiko.OPEN_FAILED_ADMINISTRATIVELY_PROHIBITED
                self.destinations[chanid] = destination
                return paramiko.OPEN_SUCCEEDED

            def check_channel_pty_request(self, channel, term, width, height, *args):
                self.sizes[channel.get_id()] = (width, height)
                return True

            def check_channel_window_change_request(self, channel, width, height, *args):
                fd = self.fds.get(channel.get_id())
                if fd is not None:
                    size(fd, width, height)
                return True

            def check_channel_exec_request(self, channel, command):
                text = command.decode()
                # The fixture exposes only the session helper, never a general shell.
                allowed = text.startswith('"$HOME/.termove/bin/wsh" session ') or text.startswith('if [ -x "$HOME/.termove/bin/wsh" ]; then exec ')
                if fixture.mobile and text.startswith('set -e\numask 077\ndir="$HOME/.termove/bin"'):
                    threading.Thread(target=self.receive_helper, args=(channel,), daemon=True).start()
                    return True
                if not allowed:
                    return False
                threading.Thread(target=self.execute, args=(channel, text), daemon=True).start()
                return True

            def receive_helper(self, channel):
                # A fixture must never execute an arbitrary uploaded binary.
                target = fixture.homes[role] / '.termove/bin/termove-session'
                expected = fixture.mobile.read_bytes()
                data = channel.makefile('rb').read(len(expected) + 1)
                if hashlib.sha256(data).digest() != hashlib.sha256(expected).digest():
                    channel.send_exit_status(1)
                else:
                    target.write_bytes(data)
                    target.chmod(0o700)
                    channel.send_exit_status(0)
                channel.close()

            def execute(self, channel, command):
                master, slave = pty.openpty()
                self.fds[channel.get_id()] = master
                size(master, *self.sizes.get(channel.get_id(), (80, 24)))
                env = dict(os.environ, HOME=str(fixture.homes[role]), SHELL='/bin/bash', TERM='xterm-256color')
                child = subprocess.Popen(['/bin/sh', '-c', command], stdin=slave, stdout=slave, stderr=slave, env=env, cwd=fixture.homes[role], start_new_session=True)
                fixture.children.append(child)
                os.close(slave)
                try:
                    input_open = True
                    while child.poll() is None and not channel.closed:
                        ready, _, _ = select.select([master, channel] if input_open else [master], [], [], .1)
                        if master in ready:
                            data = os.read(master, 65536)
                            if not data:
                                # The slave can close just before the child is reaped.
                                # Preserve the platform probe's SSH exit status.
                                child.wait(timeout=5)
                                break
                            channel.sendall(data)
                        if channel in ready:
                            data = channel.recv(32768)
                            if not data:
                                input_open = False
                            else:
                                os.write(master, data)
                    if child.poll() is not None:
                        # Drain the final JSON output before reporting process exit.
                        while select.select([master], [], [], .05)[0]:
                            data = os.read(master, 65536)
                            if not data:
                                break
                            channel.sendall(data)
                        channel.send_exit_status(child.returncode)
                except OSError as err:
                    if err.errno == errno.EIO and not channel.closed:
                        channel.send_exit_status(child.wait())
                except (EOFError, paramiko.SSHException):
                    pass
                finally:
                    os.close(master)
                    if child.poll() is None:
                        child.kill()
                    child.wait()
                    channel.close()

        transport = paramiko.Transport(sock)
        transport.add_server_key(key)
        peer = Peer()
        try:
            transport.start_server(server=peer)
            while transport.is_active():
                channel = transport.accept(1)
                if channel is not None and channel.get_id() in peer.destinations:
                    target = socket.create_connection(peer.destinations[channel.get_id()], 5)
                    threading.Thread(target=self.forward, args=(channel, target), daemon=True).start()
        except (EOFError, OSError, paramiko.SSHException):
            pass
        finally:
            transport.close()

    @staticmethod
    def forward(channel, target):
        try:
            while True:
                ready, _, _ = select.select([channel, target], [], [], 1)
                for source in ready:
                    data = source.recv(65536)
                    if not data:
                        return
                    (target if source is channel else channel).sendall(data)
        except (EOFError, OSError):
            pass
        finally:
            channel.close()
            target.close()

    def ssh(self, host, *args):
        return ['ssh', '-F', str(self.config), '-tt', host, '"$HOME/.termove/bin/wsh" session --protocol 1 ' + shlex.join(args)]

    def call(self, host, *args):
        result = subprocess.run(self.ssh(host, *args), stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=15)
        if result.returncode not in (0, 255) or not result.stdout.strip():
            raise AssertionError(result.stderr.decode() + result.stdout.decode())
        return json.loads(result.stdout)

    def close(self):
        for listener in self.listeners:
            listener.close()
        # Kill only the exact session UUIDs created under this disposable fixture.
        ids = {p.stem for home in self.homes.values() for p in (home / '.termove/sessions-v1').glob('*.json')}
        if 'previous' in self.ports:
            ids.add(self.ports['previous'])
        for line in subprocess.check_output(['ps', '-axo', 'pid,command'], text=True).splitlines():
            if any(f'session serve --id {id} ' in line for id in ids):
                try:
                    os.kill(int(line.split()[0]), signal.SIGTERM)
                except ProcessLookupError:
                    pass
        for child in self.children:
            if child.poll() is None:
                child.kill()
        for id in ids:
            (Path('/tmp') / f'termove-sessions-{os.getuid()}' / f'{id}.sock').unlink(missing_ok=True)


class Terminal:
    def __init__(self, command):
        self.fd, slave = pty.openpty()
        size(self.fd)
        self.process = subprocess.Popen(command, stdin=slave, stdout=slave, stderr=slave)
        os.close(slave)
        self.data = b''

    def send(self, data):
        os.write(self.fd, data.encode())

    def expect(self, value):
        deadline = time.monotonic() + 10
        while value.encode() not in self.data and time.monotonic() < deadline:
            if select.select([self.fd], [], [], .1)[0]:
                self.data += os.read(self.fd, 65536)
        assert value.encode() in self.data, f'Missing {value}: {self.data[-3000:]!r}'

    def close(self):
        if self.process.poll() is None:
            self.process.kill()
        self.process.wait()
        os.close(self.fd)


def smoke(fixture):
    command = fixture.ssh('target', 'list')
    denied = subprocess.run(command[:4] + ['-l','another-account'] + command[4:], stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=10)
    assert denied.returncode != 0 and b'Permission denied' in denied.stderr, denied.stderr
    bad_known = fixture.root / 'wrong_known_hosts'
    wrong = paramiko.RSAKey.generate(2048)
    bad_known.write_text(f'[127.0.0.1]:{fixture.ports["target"]} {wrong.get_name()} {wrong.get_base64()}\n')
    denied = subprocess.run(command[:4] + ['-o', f'UserKnownHostsFile={bad_known}'] + command[4:], stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=10)
    assert denied.returncode != 0 and b'HOST IDENTIFICATION HAS CHANGED' in denied.stderr, denied.stderr
    denied_config = fixture.root / 'wrong_jump_config'
    denied_config.write_text('Host mac\n  User another-account\n' + fixture.config.read_text())
    command = fixture.ssh('via-mac', 'list')
    command[2] = str(denied_config)
    denied = subprocess.run(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=10)
    assert denied.returncode != 0 and b'Permission denied' in denied.stderr, denied.stderr
    print('PASS authentication: wrong account, changed host key, and independent jump-host authentication rejected', flush=True)
    for host, role in [('target', 'target'), ('via-mac', 'target'), ('mac', 'mac')]:
        item = fixture.call(host, 'new', '--name', host)
        assert any(s['id'] == item['id'] for s in fixture.call(host, 'list'))
        args = ('attach', item['id'], '--takeover', '--device', 'smoke')
        first = Terminal(fixture.ssh(host, *args))
        second = None
        try:
            first.expect('\x1b[?1049h')
            first.send("resume_marker=CONTINUED; echo $$ > \"$HOME/pid\"; printf 'READY_STATE\\n'\r")
            first.expect('READY_STATE')
            time.sleep(.3)
            pid = (fixture.homes[role] / 'pid').read_text()
            first.send("printf '\\033[?1049h\\033[2J\\033[4;5HEDITOR_STATE'\r")
            first.expect('EDITOR_STATE')
            # Abrupt client loss must preserve the PTY and its alternate screen.
            first.close()
            time.sleep(.3)
            second = Terminal(fixture.ssh(host, *args))
            second.expect('EDITOR_STATE')
            second.send("printf '\\033[?1049l\\n%s\\n' \"$resume_marker\"; echo $$ > \"$HOME/pid\"\r")
            second.expect('CONTINUED')
            assert (fixture.homes[role] / 'pid').read_text() == pid
            second.send('exit\r')
            deadline = time.monotonic() + 5
            while time.monotonic() < deadline:
                if not next(s for s in fixture.call(host, 'list') if s['id'] == item['id'])['running']:
                    break
                time.sleep(.1)
            else:
                raise AssertionError('Explicit exit failed')
            print(f'PASS {host}: discovery, abrupt disconnect, alternate screen, shell PID/state, explicit exit', flush=True)
        finally:
            if first.process.poll() is None:
                first.close()
            if second:
                second.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('helper', type=Path)
    parser.add_argument('--serve', type=Path)
    parser.add_argument('--previous-helper', type=Path)
    parser.add_argument('--mobile-helper', type=Path, help='Expected APK session helper for this host')
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix='termove-session-smoke-') as temporary:
        root = args.serve or Path(temporary)
        root.mkdir(parents=True, exist_ok=True)
        if args.previous_helper and not (args.serve and args.mobile_helper):
            parser.error('--previous-helper needs --serve and --mobile-helper')
        fixture = Peers(root, args.helper.resolve(), args.previous_helper and args.previous_helper.resolve(), args.mobile_helper)
        try:
            if args.serve:
                print(f'Ready: disposable SSH peers at {root}/fixture.json', flush=True)
                while True:
                    time.sleep(1)
            else:
                smoke(fixture)
        finally:
            fixture.close()
