"""Run the iOS UI takeover check using a disposable localhost session on macOS."""
import argparse
import contextlib
import json
import os
from pathlib import Path
import plistlib
import socket
import subprocess
import tempfile
import time
import uuid


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--helper", required=True, type=Path)
    parser.add_argument("--xctestrun", required=True, type=Path)
    parser.add_argument("--simulator", required=True)
    parser.add_argument("--device-set", type=Path, help="CoreSimulator device set containing the test device")
    parser.add_argument("--language", choices=["en", "zh-Hans"])
    parser.add_argument("--git-screenshots", type=Path, help="Export only named Git UI test attachments")
    args = parser.parse_args()
    helper = str(args.helper.resolve())
    build = args.xctestrun.resolve()
    with tempfile.TemporaryDirectory(prefix="termove-sim-") as directory, contextlib.ExitStack() as cleanup:
        environment = {**os.environ, "HOME": directory, "SHELL": "/bin/sh", "HISTFILE": os.devnull}
        session_id = str(uuid.uuid4())
        name = "Simulator takeover"
        def process(argv):
            child = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, env=environment)
            def stop():
                child.terminate()
                try:
                    child.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait()
            cleanup.callback(stop)
            return child
        project = Path(directory) / "project"
        project.mkdir()
        (project / "hello.txt").write_text("Git workspace fixture\n")
        (project / "Sources").mkdir()
        (project / "Sources/Compass.swift").write_text("struct Compass { var heading: Double }\n")
        (project / "README.md").write_text("# Atlas\n")
        # Prepare staged and unstaged changes only inside the disposable host.
        subprocess.run(["git", "init", "--quiet"], cwd=project, env=environment, check=True)
        subprocess.run(["git", "add", "hello.txt"], cwd=project, env=environment, check=True)
        (project / "hello.txt").write_text("Updated on host\n")
        process(["/bin/sh", "-c", 'exec "$@" 3>/dev/null', "sh", helper, "session", "serve",
                 "--id", session_id, "--name", name, "--cwd", str(project)])
        for _ in range(50):
            listing = subprocess.check_output([helper, "session", "list"], env=environment)
            if any(row["id"] == session_id for row in json.loads(listing)):
                break
            time.sleep(0.1)
        else:
            raise RuntimeError("The disposable host failed to start.")
        token = subprocess.check_output([helper, "session", "relay", "enroll", "Disposable simulator"], env=environment, text=True).strip()
        with socket.socket() as available:
            available.bind(("127.0.0.1", 0))
            port = available.getsockname()[1]
        relay = process([helper, "session", "relay", "serve", "--listen", f"127.0.0.1:{port}"])
        with build.open("rb") as stream:
            spec = plistlib.load(stream)
        env = {"TERMOVE_TEST_RELAY": f"http://localhost:{port}", "TERMOVE_TEST_DEVICE_KEY": token, "TERMOVE_TEST_SESSION_ID": session_id}
        if args.language:
            env["TERMOVE_TEST_LANGUAGE"] = args.language
        cases = [t for config in spec.get("TestConfigurations", []) for t in config.get("TestTargets", [])]
        if not cases:
            cases = [v for k, v in spec.items() if not k.startswith("__") and isinstance(v, dict)]
        for case in cases:
            case.setdefault("EnvironmentVariables", {}).update(env)
        # Xcode resolves __TESTROOT__ against this file, so preserve the products directory.
        with tempfile.NamedTemporaryFile(dir=build.parent, suffix=".xctestrun", delete=False) as output:
            description = Path(output.name)
            plistlib.dump(spec, output)
        cleanup.callback(description.unlink, missing_ok=True)
        if relay.poll() is not None:
            raise RuntimeError("The disposable relay failed to start.")
        # The results bundle may contain keyboard-test diagnostics. Keep it in the private fixture.
        result_path = str(Path(directory) / "Result.xcresult")
        device_set = [f"-DVTSimulatorSetLocation={args.device_set.resolve()}"] if args.device_set else []
        result = subprocess.call(["xcodebuild", *device_set, "test-without-building", "-xctestrun", str(description),
            "-destination", "platform=iOS Simulator,id=" + args.simulator, "-parallel-testing-enabled", "NO",
            "-resultBundlePath", result_path, "-quiet"])
        summary = subprocess.run(["xcrun", "xcresulttool", "get", "test-results", "summary", "--path", result_path],
                                 capture_output=True, text=True)
        counts = json.loads(summary.stdout or "{}")
        if "passedTests" in counts:
            print(f"Passed {counts['passedTests']}, failed {counts.get('failedTests', 0)}, skipped {counts.get('skippedTests', 0)}")
        if result:
            for failure in counts.get("testFailures", []):
                print(failure.get("testName", "UI test"), failure.get("sourceCodeContext", {}).get("lineNumber", ""), failure.get("failureText", "UI test failed").replace(token, "[private]"))
        if args.git_screenshots and not result:
            export = Path(directory) / "attachments"
            subprocess.run(["xcrun", "xcresulttool", "export", "attachments", "--path", result_path,
                            "--output-path", str(export)], check=True)
            args.git_screenshots.mkdir(exist_ok=True, parents=True)
            for case in json.loads((export / "manifest.json").read_text()):
                for item in case["attachments"]:
                    for name in ("git-list", "git-diff", "files-list", "files-preview"):
                        if item["suggestedHumanReadableName"].startswith(name):
                            (args.git_screenshots / (name + ".png")).write_bytes((export / item["exportedFileName"]).read_bytes())
        return result


if __name__ == "__main__":
    raise SystemExit(main())
