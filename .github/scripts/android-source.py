"""Archive the tagged Android build inputs alongside the two ARM64 release APKs."""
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
parser.add_argument('apks', nargs=2, type=Path)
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
rows = []
editions = set()
for apk in args.apks:
    with zipfile.ZipFile(apk) as archive:
        manifest = json.loads(archive.read('assets/runtime/manifest.json'))
        edition = manifest['distribution']
        expected = [p for p in locked['packages'] if edition == 'international' or p['Package'] != 'codex']
        if json.loads(archive.read('assets/runtime/packages.lock.json'))['packages'] != expected:
            raise ValueError(f'{apk.name} has different build inputs from {args.ref}')
        if manifest['abi'] != 'arm64-v8a' or not apk.name.endswith(f'-{edition}-debug.apk'):
            raise ValueError(f'Unexpected edition or ABI in {apk.name}')
        editions.add(edition)
        rows.append(f'- {apk.name}  SHA-256 {hashlib.sha256(apk.read_bytes()).hexdigest()}')
if editions != {'domestic', 'international'}:
    raise ValueError('Both Android editions are required')

guide = f"""# Termove Android corresponding source

Release {args.ref}, source commit {commit}. The ARM64 APKs built from this version are

{chr(10).join(rows)}

## Build

Install JDK 17, Python 3.9+, Android SDK platform 36, build-tools 36.0.0 and NDK
28.2.13676358. Set JAVA_HOME and ANDROID_HOME. Start at the extracted archive root.
Follow both build commands in apps/android/README.md under Build, copying the
international app/build/outputs/apk/debug/app-debug.apk before building domestic.
Gradle downloads its declared dependencies on the first build. Your local debug
signature can differ from the distributed APK.
"""
if has_helper:
    guide += """
Install Go as specified in protocols/sessionhost/go.mod, then run
(cd protocols/sessionhost && go mod download) before preparing either runtime.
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
