"""Sign and notarize using a short-lived keychain, without credentials in argv."""
import os
from pathlib import Path
import pty
import secrets
import select
import shlex
import subprocess
import tempfile


def security(*args):
    # security -i accepts one command on stdin. Never echo the command or its output.
    if any(c in arg for arg in args for c in "\r\n\0"):
        raise ValueError("Invalid keychain input")
    command = " ".join('"' + s.replace('\\', '\\\\').replace('"', '\\"') + '"' for s in args)
    result = subprocess.run(["security", "-i"], input=command + "\n", text=True, capture_output=True)
    if result.returncode:
        raise ValueError("Temporary keychain operation failed: " + args[0])


def search_list():
    return shlex.split(subprocess.check_output(["security", "list-keychains", "-d", "user"], text=True))


def store_profile(keychain, credentials):
    # notarytool reads the password from its controlling terminal. Discard prompts
    # because they can contain the account name.
    pid, fd = pty.fork()
    if not pid:
        os.execvp("xcrun", ["xcrun", "notarytool", "store-credentials", "termove-release", "--keychain", keychain])
    try:
        for prompt, value in [(b"private key:", ""), (b"Developer Apple ID:", credentials["APPLE_ID"]),
                              (b"App-specific password for", credentials["APPLE_APP_SPECIFIC_PASSWORD"]),
                              (b"Developer Team ID:", credentials["APPLE_TEAM_ID"]), (b"Credentials saved", None)]:
            output = b""
            while prompt not in output:
                if not select.select([fd], [], [], 90)[0]:
                    raise ValueError("Notary credential validation timed out")
                chunk = os.read(fd, 4096)
                if not chunk:
                    raise ValueError("Notary credential validation failed")
                output += chunk
            if value is not None:
                os.write(fd, value.encode() + b"\n")
        status = os.waitpid(pid, 0)[1]
    finally:
        os.close(fd)
    if status:
        raise ValueError("Could not store temporary notary profile")


def signed_package(command, desktop, env, version):
    names = ("CSC_LINK", "CSC_KEY_PASSWORD", "APPLE_ID", "APPLE_APP_SPECIFIC_PASSWORD", "APPLE_TEAM_ID")
    credentials = {name: env.pop(name) for name in names}
    for name in names:
        os.environ.pop(name, None)
    original = search_list()
    with tempfile.TemporaryDirectory(prefix="termove-signing-") as temp:
        keychain = str(Path(temp).resolve() / "release.keychain-db")
        password = secrets.token_hex(32)
        try:
            security("create-keychain", "-p", password, keychain)
            subprocess.run(["security", "list-keychains", "-d", "user", "-s", keychain, *original], check=True)
            security("set-keychain-settings", "-lut", "21600", keychain)
            security("unlock-keychain", "-p", password, keychain)
            security("import", credentials["CSC_LINK"], "-f", "pkcs12", "-k", keychain,
                     "-P", credentials["CSC_KEY_PASSWORD"], "-T", "/usr/bin/codesign")
            security("set-key-partition-list", "-S", "apple-tool:,apple:,codesign:", "-s", "-k", password, keychain)
            identities = subprocess.check_output(["security", "find-identity", "-v", "-p", "codesigning", keychain],
                                                 text=True)
            if identities.count("Developer ID Application:") != 1 or "(" + credentials["APPLE_TEAM_ID"] + ")" not in identities:
                raise ValueError("Expected a single Developer ID Application identity for the configured team")
            store_profile(keychain, credentials)
            env.update(CSC_KEYCHAIN=keychain, APPLE_KEYCHAIN=keychain, APPLE_KEYCHAIN_PROFILE="termove-release")
            for args in (command, ["node", "scripts/notarize-dmg.cjs", version]):
                with subprocess.Popen(args, cwd=desktop, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT) as proc:
                    for line in proc.stdout:
                        for secret in credentials.values():
                            line = line.replace(secret.encode(), b"[redacted]")
                        print(line.decode(errors="replace").rstrip(), flush=True)
                    if proc.wait():
                        raise ValueError("macOS packaging failed during " + args[1])
        finally:
            if Path(keychain).is_file():
                subprocess.run(["security", "delete-keychain", keychain], check=True)
            if search_list() != original:
                subprocess.run(["security", "list-keychains", "-d", "user", "-s", *original], check=True)
            if Path(keychain).exists() or search_list() != original:
                raise ValueError("Temporary keychain cleanup failed")
