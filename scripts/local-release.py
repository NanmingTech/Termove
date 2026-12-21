"""Build platform bundles locally, verify them together and deliver a GitHub Release."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import time

from release_github import deliver, clean_rehearsal, publication_lock

ROOT = Path(__file__).resolve().parents[1]
DESKTOP = ROOT / "apps/desktop"
ANDROID = ROOT / "apps/android"
PLATFORMS = ("mac", "windows", "linux", "android")
ANDROID_APK = "Termove-Android-arm64.apk"
# Public signing certificate from both original v0.14.17 APKs.
ANDROID_CERT = "4de420490f49cd660a52fe7373c918d0b4ac0fe7dea21c9628d8ef30b1f2e27f"


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, encoding="utf-8").strip()


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as src:
        for chunk in iter(lambda: src.read(1024 * 1024), b""):
            h.update(chunk)
    return "sha256:" + h.hexdigest()


def filenames(target, version):
    channel = version.partition("-")[2].split(".")[0] or "latest"
    channels = {"latest": ["latest", "beta", "alpha"], "beta": ["beta", "alpha"]}.get(channel, [channel])
    if target == "android":
        return [ANDROID_APK, "Termove-Android-source.tar.gz"]
    suffix = {"mac": "-mac", "linux": "-linux", "windows": ""}[target]
    names = [c + suffix + ".yml" for c in channels]
    if target == "mac":
        names += [f"Termove-darwin-{arch}-{version}.{ext}" for arch in ("arm64", "x64")
                  for ext in ("dmg", "zip", "dmg.blockmap", "zip.blockmap")]
        names += ["Termove-desktop-notices.zip"]
    elif target == "windows":
        names += [f"Termove-win32-x64-{version}.{ext}" for ext in ("msi", "zip", "exe", "exe.blockmap")]
    else:
        names += [f"termove-linux-{arch}-{version}.{ext}" for arch, ext in
                  [("x64", "zip"), ("x64", "pacman"), ("amd64", "deb"), ("x86_64", "AppImage"), ("x86_64", "rpm")]]
        names += [f"termove_{version}_amd64.snap"]
    return names


def android(directory, env, commit, version):
    sdk = Path(env["ANDROID_HOME"])
    keystore = Path.home() / ".android/debug.keystore"
    if not keystore.is_file():
        raise ValueError("Install the existing distribution keystore in the Mac user's .android directory")
    dirty = git("status", "--porcelain", "--untracked-files=all", "--", "apps/android",
                "protocols/sessionhost", "protocols/git-ui", "protocols/files-ui", ":(exclude)**/*.md")
    if dirty:
        raise ValueError("Android source inputs differ from the source archive commit:\n" + dirty)
    subprocess.run([sys.executable, "tools/prepare-runtime.py", "--distribution", "international",
                    "--ndk", sdk / "ndk/28.2.13676358"], cwd=ANDROID, env=env, check=True)
    subprocess.run(["./gradlew", "assembleRelease", "-PtermoveDistribution=international", "-PtermoveAbi=arm64-v8a",
                    "-PtermovePublication=true"],
                   cwd=ANDROID, env=env, check=True)
    apk = directory / ANDROID_APK
    shutil.copyfile(ANDROID / "app/build/outputs/apk/release/app-release.apk", apk)
    cert = subprocess.check_output([sdk / "build-tools/36.0.0/apksigner", "verify", "--print-certs", apk],
                                   env=env, text=True)
    if re.findall(r"^Signer #\d+ certificate SHA-256 digest: (\w+)$", cert, re.M) != [ANDROID_CERT]:
        raise ValueError("Android signing certificate differs from the released APK")
    package = subprocess.check_output([sdk / "build-tools/36.0.0/aapt2", "dump", "badging", apk],
                                      env=env, text=True)
    if re.findall(r"^package: .*\bversionName='([^']+)'", package, re.M) != [version]:
        raise ValueError(f"Android APK version does not match release {version}")
    if re.search(r"^application-debuggable\b", package, re.M):
        raise ValueError("Android release APK must not be debuggable")
    manifest_tree = subprocess.check_output(
        [sdk / "build-tools/36.0.0/aapt2", "dump", "xmltree", apk, "--file", "AndroidManifest.xml"],
        env=env, text=True,
    )
    if "PreviewActivity" in manifest_tree:
        raise ValueError("Android release APK must not export Compose PreviewActivity")
    subprocess.run([sys.executable, ROOT / ".github/scripts/android-source.py", commit,
                    directory / "Termove-Android-source.tar.gz", apk], cwd=ROOT, check=True)


def build(target, bundle, version, commit):
    host = {"Darwin": "mac", "Linux": "linux", "Windows": "windows"}[platform.system()]
    if host != ("mac" if target == "android" else target):
        raise ValueError(f"Run the {target} build on its assigned operating system")
    if target in ("windows", "linux") and platform.machine().lower() not in ("amd64", "x86_64"):
        raise ValueError(f"{target} requires an x86_64 environment")
    if (bundle / target).exists():
        raise ValueError(f"{bundle / target} already exists. Choose a fresh --out directory for a new build.")
    env = os.environ.copy()
    env.setdefault("NODE_OPTIONS", "--max-old-space-size=8192")
    if host == "mac":
        brew = Path(subprocess.check_output(["brew", "--prefix"], text=True).strip())
        env["PATH"] = str(brew / "opt/node@22/bin") + os.pathsep + env["PATH"]
        env.setdefault("ANDROID_HOME", str(brew / "share/android-commandlinetools"))
        env.setdefault("JAVA_HOME", str(brew / "opt/openjdk@17/libexec/openjdk.jdk/Contents/Home"))
    if target == "linux":
        env.update(USE_SYSTEM_FPM="true", SNAPCRAFT_BUILD_ENVIRONMENT="host")
    clean = not git("status", "--porcelain", "--untracked-files=all")
    bundle.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=bundle) as tmp:
        directory = Path(tmp) / target
        directory.mkdir()
        if target == "android":
            android(directory, env, commit, version)
        else:
            if env.get("TERMOVE_UPDATE_URL") or env.get("TERMOVE_UPDATE_GITHUB_REPOSITORY"):
                raise ValueError("Unset custom updater destinations for release packaging")
            cmd = ["task", "package"]
            if target == "mac":
                signing = ("CSC_LINK", "CSC_KEY_PASSWORD", "APPLE_ID", "APPLE_APP_SPECIFIC_PASSWORD", "APPLE_TEAM_ID")
                if any(env.get(k) for k in signing):
                    if not all(env.get(k) for k in signing):
                        raise ValueError("Incomplete Developer ID signing or notarization configuration")
                    cmd += ["--", "-c.forceCodeSigning=true", "-c.mac.type=distribution",
                            "-c.mac.hardenedRuntime=true", "-c.dmg.sign=true"]
                else:
                    env["CSC_IDENTITY_AUTO_DISCOVERY"] = "false"
                    cmd += ["--", "-c.mac.identity=-"]
            if target == "windows" and any(env.get(k) for k in ("SM_HOST", "SM_API_KEY", "SM_CLIENT_CERT_FILE",
                                                                  "SM_CODE_SIGNING_CERT_SHA1_HASH")):
                if not env.get("SM_CODE_SIGNING_CERT_SHA1_HASH"):
                    raise ValueError("Windows signing is configured without a signing certificate selector")
                cmd += ["--", "-c.forceCodeSigning=true"]
            if target == "mac" and env.get("CSC_LINK"):
                from release_macos import signed_package
                signed_package(cmd, DESKTOP, env, version)
            else:
                subprocess.run(cmd, cwd=DESKTOP, env=env, check=True)
            for name in filenames(target, version):
                source = DESKTOP / ("dist" if name == "Termove-desktop-notices.zip" else "make") / name
                shutil.copyfile(source, directory / name)
        files = {}
        for name in filenames(target, version):
            if not (directory / name).stat().st_size:
                raise ValueError(f"Empty build output: {name}")
            files[name] = digest(directory / name)
        if commit != git("rev-parse", "HEAD"):
            raise ValueError("Source commit changed during build")
        manifest = dict(version=version, commit=commit, clean=clean and not git("status", "--porcelain"), files=files)
        (directory / "bundle.json").write_text(json.dumps(manifest, indent=2) + "\n")
        directory.rename(bundle / target)
    print(f"Built {bundle / target}", flush=True)


def verify(bundle, version, commit, formal):
    files = {}
    for target in PLATFORMS:
        folder = bundle / target
        manifest = json.loads((folder / "bundle.json").read_text())
        if manifest["version"] != version or manifest["commit"] != commit or formal and not manifest["clean"]:
            raise ValueError(f"{target}: source version, commit or release build provenance mismatch")
        names = set(filenames(target, version))
        if names != manifest["files"].keys() or {p.name for p in folder.iterdir()} != names | {"bundle.json"}:
            raise ValueError(f"{target}: incomplete or unexpected files")
        for name in sorted(names):
            path = folder / name
            if not path.is_file() or path.is_symlink() or not path.stat().st_size or digest(path) != manifest["files"][name]:
                raise ValueError(f"{target}: size or SHA-256 mismatch for {name}")
            files[name] = path
        if target != "android":
            subprocess.run(["node", ROOT / "scripts/verify-update.cjs", version, target,
                            *[files[n] for n in sorted(names) if n.endswith(".yml")]], check=True)
    print(f"Verified {len(files)} local assets for {version} @ {commit}", flush=True)
    return files


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["build", "verify", "rehearse", "clean-rehearsal", "publish"])
    parser.add_argument("target", nargs="?", choices=PLATFORMS)
    parser.add_argument("--commit", help="Use previously built bundles for verify, rehearse or clean-rehearsal")
    parser.add_argument("--out", type=Path, default=ROOT / "artifacts/local-release")
    args = parser.parse_args()
    if bool(args.target) != (args.action == "build"):
        parser.error("Only build takes a platform argument")
    if args.commit and args.action not in ("verify", "rehearse", "clean-rehearsal"):
        parser.error("--commit selects completed builds for verification or rehearsal only")
    if args.commit and not re.fullmatch(r"[a-fA-F0-9]{7,40}", args.commit):
        parser.error("--commit must be a hexadecimal source commit")
    commit = git("rev-parse", "--verify", (args.commit or "HEAD") + "^{commit}")
    version = json.loads(git("show", commit + ":apps/desktop/package.json"))["version"]
    if args.action in ("build", "publish") and json.loads((DESKTOP / "package.json").read_text(encoding="utf-8"))["version"] != version:
        raise ValueError("Commit the release version before building")
    if not re.fullmatch(r"\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?", version):
        raise ValueError("Invalid package version")
    bundle = args.out.resolve() / version / commit
    if args.action == "build":
        build(args.target, bundle, version, commit)
    elif args.action == "clean-rehearsal":
        with publication_lock(bundle):
            clean_rehearsal(bundle)
    else:
        formal = args.action == "publish"
        if formal and git("status", "--porcelain"):
            raise ValueError("Formal publishing requires a clean release commit")
        files = verify(bundle, version, commit, formal)
        if args.action != "verify":
            with publication_lock(bundle):
                deliver(bundle, files, version, commit, formal, ROOT / "docs/releases")


if __name__ == "__main__":
    started = time.monotonic()
    try:
        main()
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
    finally:
        print(f"Elapsed {time.monotonic() - started:.0f}s", flush=True)
