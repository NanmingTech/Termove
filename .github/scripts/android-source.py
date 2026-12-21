"""Archive the tagged Android build inputs alongside the ARM64 release APK."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import zipfile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('ref')
parser.add_argument('output', type=Path)
parser.add_argument('apk', type=Path)
args = parser.parse_args()
commit = subprocess.check_output(['git', 'rev-parse', '--verify', args.ref + '^{commit}'], text=True).strip()


def tagged(path):
    return subprocess.check_output(['git', 'show', f'{commit}:{path}'])


android = 'apps/android/'
paths = [android + path for path in (
    'LICENSE', 'README.md', 'app/build.gradle.kts', 'app/src', 'build.gradle.kts', 'settings.gradle.kts',
    'gradlew', 'gradlew.bat', 'gradle', 'gradle.properties', 'third-party', 'runtime', 'tools/prepare-runtime.py',
)]
has_helper = b'protocols/sessionhost' in tagged(android + 'tools/prepare-runtime.py')
gradle = tagged(android + 'app/build.gradle.kts')
for shared in ('protocols/git-ui', 'protocols/files-ui'):
    if shared.encode() in gradle:
        paths.append(shared)
if has_helper:
    paths.extend(['protocols/sessionhost', 'LICENSE', 'NOTICE'])

locked = json.loads(tagged(android + 'runtime/packages.lock.json'))
sources = json.loads(tagged(android + 'runtime/sources.json'))
apk = args.apk
with zipfile.ZipFile(apk) as archive:
    manifest = json.loads(archive.read('assets/runtime/manifest.json'))
    if manifest['distribution'] != 'international' or manifest['abi'] != 'arm64-v8a':
        raise ValueError(f'Unexpected distribution or ABI in {apk.name}')
    if json.loads(archive.read('assets/runtime/packages.lock.json'))['packages'] != locked['packages']:
        raise ValueError(f'{apk.name} has different build inputs from {args.ref}')
    codex = 'lib/arm64-v8a/libtermove_codex.so'
    if apk.name != 'Termove-Android-arm64.apk' or codex not in archive.namelist() or not archive.getinfo(codex).file_size:
        raise ValueError(f'Expected the public ARM64 APK with Codex, got {apk.name}')

guide = f"""# Termove Android corresponding source

Release {args.ref}, source commit {commit}. The ARM64 release APK built from this version is

- {apk.name}  SHA-256 {hashlib.sha256(apk.read_bytes()).hexdigest()}

## Build

Install JDK 17, Python 3.9+, Android SDK platform 36, build-tools 36.0.0 and NDK
28.2.13676358. Set JAVA_HOME and ANDROID_HOME. Start at the extracted archive root.
In apps/android, build the default configuration with Codex:

```sh
python3 tools/prepare-runtime.py --distribution international --ndk "$ANDROID_HOME/ndk/28.2.13676358"
./gradlew assembleRelease -PtermoveDistribution=international -PtermoveAbi=arm64-v8a -PtermovePublication=true
```

The result is app/build/outputs/apk/release/app-release.apk.
Gradle downloads its declared dependencies on the first build. Your local
signature can differ from the distributed APK.
"""
if has_helper:
    guide += """
Install Go as specified in protocols/sessionhost/go.mod, then run
(cd protocols/sessionhost && go mod download) before preparing the runtime.
go.mod and go.sum identify the public modules and replacement forks for the
bundled helper. go mod download -json gives their local source directories.
"""
guide += """
## Sources of bundled components

apps/android contains the GPL-3.0-only application, the vendored terminal
components, the Gradle wrapper and the build and adaptation scripts. See
apps/android/third-party/termux/PROVENANCE.md for the terminal's upstream revision.
The .deb files are the exact binary build inputs. Their source recipes below
identify the upstream archives, checksums, patches and Termux build flags.
Use each linked recipe's build.sh (TERMUX_PKG_SRCURL and TERMUX_PKG_SHA256)
and accompanying patches at that revision. For split packages use the parent
recipe. Local modifications to the resulting files are in tools/prepare-runtime.py
and runtime/ under apps/android. See runtime/PROVENANCE.md and runtime/sources.json
for the Python, pip and Codex archive URLs and checksums. Java/Kotlin dependency
versions are declared in the Gradle build. AndroidX sources are published with
their Maven artifacts at https://maven.google.com/.

| Bundled package | ARM64 package version | Source recipe |
|---|---|---|
"""
for pkg in locked['packages']:
    name = pkg['Package']
    guide += f"| {name} | {pkg['Version']} | {sources['recipes'][name]} |\n"

args.output.parent.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory() as tmp:
    readme = Path(tmp) / 'BUILD-AND-SOURCES.md'
    readme.write_text(guide)
    subprocess.run(['git', 'archive', '--format=tar.gz', '--prefix=Termove-Android/',
                    '--add-file=' + str(readme), '-o', str(args.output), commit, *paths], check=True)
