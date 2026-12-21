"""Run the Termove checks on the Mac mini. Name the changed parts to check only those."""
import argparse
import fcntl
import os
import subprocess
import sys
import tempfile
import time
from contextlib import ExitStack, contextmanager
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ANDROID = ROOT / "apps/android"
DESKTOP = ROOT / "apps/desktop"
WEBSITE = ROOT / "apps/website"
PARTS = {"android": "安卓", "desktop": "桌面端", "website": "官网"}
BREW = Path(subprocess.check_output(["brew", "--prefix"], text=True).strip())
SDK = Path(os.environ.get("ANDROID_HOME", BREW / "share/android-commandlinetools"))
ADB = SDK / "platform-tools/adb"
SERIAL = "emulator-5580"
ENV = dict(os.environ, ANDROID_HOME=str(SDK))
ENV.setdefault("JAVA_HOME", str(BREW / "opt/openjdk@17/libexec/openjdk.jdk/Contents/Home"))
ENV["PATH"] = str(BREW / "opt/node@22/bin") + os.pathsep + ENV["PATH"]
ENV.setdefault("NODE_OPTIONS", "--max-old-space-size=8192")


@contextmanager
def emulator():
    # Give this run its own AVD, data partition and name. Never install on a user's device.
    with tempfile.TemporaryDirectory(prefix="termove-check-") as tmp:
        name = Path(tmp).name
        avd = Path(tmp) / (name + ".avd")
        avd.mkdir()
        (Path(tmp) / (name + ".ini")).write_text(f"path={avd}\ntarget=android-35\n")
        (avd / "config.ini").write_text(
            "image.sysdir.1=system-images/android-35/default/arm64-v8a/\n"
            "abi.type=arm64-v8a\nhw.cpu.arch=arm64\nhw.cpu.ncore=4\nhw.ramSize=3072\n"
            "hw.lcd.width=1080\nhw.lcd.height=2400\nhw.lcd.density=420\n"
            "disk.dataPartition.size=6G\nhw.keyboard=no\n"
        )
        with subprocess.Popen(
            [SDK / "emulator/emulator", "-avd", name, "-port", "5580", "-no-window",
             "-no-audio", "-no-snapshot", "-gpu", "swiftshader_indirect"],
            env=dict(ENV, ANDROID_AVD_HOME=tmp),
        ) as process:
            try:
                deadline = time.monotonic() + 180
                while process.poll() is None and time.monotonic() < deadline:
                    boot = subprocess.run([ADB, "-s", SERIAL, "shell", "getprop", "sys.boot_completed"],
                                          capture_output=True, timeout=15)
                    if boot.stdout.strip() == b"1":
                        identity = subprocess.check_output([ADB, "-s", SERIAL, "emu", "avd", "name"],
                                                           timeout=10).decode().splitlines()
                        if name not in identity:
                            raise RuntimeError(f"{SERIAL} belongs to another emulator")
                        break
                    time.sleep(2)
                else:
                    raise RuntimeError("API 35 emulator failed to boot within three minutes")
                # Keep system transitions consistent across UI instrumentation runs.
                for setting in ("window_animation_scale", "transition_animation_scale", "animator_duration_scale"):
                    subprocess.run([ADB, "-s", SERIAL, "shell", "settings", "put", "global", setting, "0"],
                                   check=True, timeout=10)
                yield
            finally:
                if process.poll() is None:
                    process.terminate()
                    try:
                        process.wait(timeout=20)
                    except subprocess.TimeoutExpired:
                        process.kill()


def main(parts):
    start = time.monotonic()
    results = {}

    def check(label, cwd, args, *, ready=True, env=ENV):
        if not ready:
            results[label] = "未运行（前置检查失败）"
            return False
        print(f"\n>>> {label}", flush=True)
        before = time.monotonic()
        try:
            passed = subprocess.run(args, cwd=cwd, env=env).returncode == 0
        except OSError as error:
            print(error, file=sys.stderr)
            passed = False
        status = "通过" if passed else "失败"
        results[label] = f"{status}（{time.monotonic() - before:.0f} 秒）"
        return passed

    if "android" in parts or "desktop" in parts:
        check("共享会话 Go vet", ROOT / "protocols/sessionhost", ["go", "vet", "./..."])
        check("共享会话 Go 测试", ROOT / "protocols/sessionhost", ["go", "test", "-count=1", "./..."])
    if "android" in parts:
        check_android(check, results)
    if "desktop" in parts:
        desktop_go_env = dict(ENV, CGO_ENABLED="1")
        check("桌面 Go vet", DESKTOP,
              ["go", "vet", "-tags", "osusergo,sqlite_omit_load_extension", "./pkg/...", "./cmd/..."],
              env=desktop_go_env)
        check("桌面 Go 单元测试", DESKTOP,
              ["go", "test", "-count=1", "-tags", "osusergo,sqlite_omit_load_extension", "./pkg/...", "./cmd/..."],
              env=desktop_go_env)
        check("桌面 Vitest", DESKTOP, ["npm", "test", "--", "--run"])
        check("桌面 TypeScript", DESKTOP, ["./node_modules/.bin/tsc", "--noEmit", "--pretty", "false"])
        check("桌面开发构建", DESKTOP, ["npm", "run", "build:dev"])
        check("桌面远程运维面板渲染", DESKTOP, ["node", "scripts/check-remote-ops-panel.mjs"])
        check("桌面跨设备文件面板渲染", DESKTOP, ["node", "scripts/check-cross-device-files.mjs"])
    if "website" in parts:
        check("官网测试", WEBSITE, ["npm", "test"])

    scope = "整套" if parts == set(PARTS) else "只测" + "、".join(PARTS[part] for part in PARTS if part in parts)
    print(f"\nMac mini 本地检查（{scope}）")
    for label, result in results.items():
        print(f"{label}  {result}")
    elapsed = round(time.monotonic() - start)
    print(f"总耗时 {elapsed // 60} 分 {elapsed % 60} 秒")
    return int(any(not result.startswith("通过") for result in results.values()))


def check_android(check, results):
    check("Android 运行时输入", ANDROID,
          [sys.executable, "-m", "unittest", "discover", "-s", "tools", "-p", "test_*.py"])
    # Start even when no user emulator is running. If boot fails, still check both builds and desktop.
    with ExitStack() as stack:
        try:
            stack.enter_context(emulator())
            device = True
        except (OSError, RuntimeError, subprocess.SubprocessError) as error:
            print(error, file=sys.stderr)
            device = False
        results["Android API 35 模拟器"] = "通过" if device else "失败"
        for dist in ("international", "domestic"):
            prefix = f"Android {dist} "
            runtime = check(prefix + "运行时", ANDROID, [
                sys.executable, "tools/prepare-runtime.py", "--distribution", dist,
                "--ndk", SDK / "ndk/28.2.13676358",
            ])
            gradle = ["./gradlew", "--console=plain", "-PtermoveDistribution=" + dist]
            built = check(prefix + "构建", ANDROID, gradle + ["assembleDebug", "assembleDebugAndroidTest"],
                          ready=runtime)
            check(prefix + "单元测试", ANDROID, gradle + ["testDebugUnitTest", "--rerun"], ready=runtime)
            check(prefix + "lint", ANDROID, gradle + ["lintDebug"], ready=runtime)
            for choice in ("allow", "deny"):
                check(prefix + "设备测试 " + choice, ANDROID, gradle + [
                    "-Pandroid.testInstrumentationRunnerArguments.termoveNotifications=" + choice,
                    ":app:connectedDebugAndroidTest", "--rerun",
                ], ready=built and device, env=dict(ENV, ANDROID_SERIAL=SERIAL))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Mac mini 本地检查。不写参数时跑整套，用于发布前。")
    parser.add_argument("parts", nargs="*", metavar="端", help="只测这些端：" + "、".join(PARTS))
    chosen = set(parser.parse_args().parts) or set(PARTS)
    if chosen - set(PARTS):
        parser.error("可选的端：" + "、".join(PARTS))
    # Both distributions share Gradle output paths. Only one run may build them at a time.
    with open(__file__, "rb") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            sys.exit("已有一套本地检查正在运行，请等它结束后再运行。")
        sys.exit(main(chosen))
