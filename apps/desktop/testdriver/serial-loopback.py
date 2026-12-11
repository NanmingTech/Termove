"""Check the built wsh serial command on a disposable POSIX pseudo-terminal."""
import os
import pty
import select
import subprocess
import sys
import termios
import time


def read_exact(fd, size):
    data = b""
    deadline = time.monotonic() + 5
    while len(data) < size:
        if not select.select([fd], [], [], max(0, deadline - time.monotonic()))[0]:
            raise TimeoutError("Serial transfer timed out")
        data += os.read(fd, size - len(data))
    return data


master, slave = pty.openpty()
try:
    for attempt in range(2):
        with subprocess.Popen([sys.argv[1], "serial", "--baud", "115200", "--", os.ttyname(slave)],
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE) as child:
            try:
                for _ in range(100):
                    if child.poll() is not None:
                        raise RuntimeError("wsh closed before opening the port")
                    if not termios.tcgetattr(slave)[3] & termios.ICANON:
                        break
                    time.sleep(0.02)
                sent = b"serial-outgoing"
                child.stdin.write(sent)
                child.stdin.flush()
                assert read_exact(master, len(sent)) == sent
                received = b"serial-incoming"
                os.write(master, received)
                assert read_exact(child.stdout.fileno(), len(received)) == received
                child.stdin.write(b"\x1d")
                child.stdin.flush()
                assert child.wait(timeout=5) == 0
            finally:
                if child.poll() is None:
                    child.kill()
        print("Serial read, write and disconnect passed", attempt + 1)
finally:
    os.close(slave)
    os.close(master)
