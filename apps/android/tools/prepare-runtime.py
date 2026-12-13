#!/usr/bin/env python3
"""Build Termove's APK runtime from vendored, hash-pinned Android packages.

No device/Termux installation is read. Bundled ELF files are APK-owned; the
optional package adapter and pinned catalog support app-private downloads.
"""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'runtime/generated'
CACHE = ROOT / 'runtime/cache'
PACKAGES = ROOT / 'third-party/runtime-packages'
PREFIX = 'data/data/com.termux/files/usr/'


def unpack(deb, destination):
    data = deb.read_bytes()
    assert data[:8] == b'!<arch>\n'
    pos = 8
    while pos + 60 <= len(data):
        header = data[pos:pos + 60]
        size = int(header[48:58]); name = header[:16].decode().strip().rstrip('/')
        pos += 60
        if name.startswith('data.tar'):
            with tarfile.open(fileobj=io.BytesIO(data[pos:pos + size])) as archive:
                # Extract regular files only; never materialize package absolute symlinks.
                for member in archive:
                    path = member.name.removeprefix('./')
                    if not member.isfile() or not path.startswith(PREFIX):
                        continue
                    relative = Path(path[len(PREFIX):])
                    if '..' in relative.parts:
                        raise ValueError('Unsafe package path')
                    dest = destination / relative
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_bytes(archive.extractfile(member).read())
            return
        pos += size + size % 2
    raise ValueError('Missing Debian package payload')


def verified_packages(lock, directory=PACKAGES):
    packages = []
    for package in lock['packages']:
        # Escape Debian epoch separators so a source checkout also works on Windows.
        deb = directory / Path(package['Filename']).name.replace(':', '%3A')
        if not deb.is_file():
            raise FileNotFoundError(f'Missing vendored runtime dependency: {deb}. Restore it from the checkout.')
        if hashlib.sha256(deb.read_bytes()).hexdigest() != package['SHA256']:
            raise ValueError(f'Package hash mismatch: {deb}. Restore the locked dependency from the checkout.')
        packages.append((package, deb))
    return packages


def terminal_packages(lock):
    """Keep the historical lock intact while selecting only terminal packages."""
    return {**lock, "packages": [p for p in lock["packages"] if p["Package"] != "codex"]}


def python_asset(archive, source, target):
    # Stable timestamps/modes make unchanged inputs produce the same asset hash.
    entry = zipfile.ZipInfo(target, date_time=(1980, 1, 1, 0, 0, 0))
    entry.compress_type = zipfile.ZIP_DEFLATED
    entry.external_attr = 0o100644 << 16
    archive.writestr(entry, source.read_bytes())


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--ndk', default=os.environ.get('ANDROID_NDK_HOME'))
    parser.add_argument('--offline', action='store_true',
                        help='Compatibility flag: runtime preparation is always offline')
    parser.add_argument('--abi', choices=['arm64-v8a', 'x86_64'], default='arm64-v8a')
    parser.add_argument('--distribution', choices=['international', 'domestic'], default='international')
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    lockfile = ROOT / 'runtime' / ('packages.lock.json' if args.abi == 'arm64-v8a' else 'packages-x86_64.lock.json')
    lock = json.loads(lockfile.read_text())
    if args.distribution == "domestic": lock = terminal_packages(lock)
    if args.output is None: args.output = OUT / args.distribution
    if not args.ndk:
        parser.error('Set ANDROID_NDK_HOME or --ndk to Android NDK 28.2.13676358')
    readelf = next(Path(args.ndk).glob('toolchains/llvm/prebuilt/*/bin/llvm-readelf'))
    # Verify every input before changing generated output. Never fall back to the
    # rolling repository or an old local download, even if a vendored file is bad.
    packages = verified_packages(lock)
    CACHE.mkdir(parents=True, exist_ok=True)
    # Remove only this tool's known generated children, never an arbitrary output root.
    for child in ['jniLibs', 'assets']:
        if (args.output / child).exists(): shutil.rmtree(args.output / child)
    native = args.output / 'jniLibs' / lock['abi']
    assets = args.output / 'assets/runtime'
    native.mkdir(parents=True); assets.mkdir(parents=True)
    roots = {}
    for package, deb in packages:
        root = CACHE / 'unpack' / package['Package']
        if root.exists(): shutil.rmtree(root)
        unpack(deb, root); roots[package['Package']] = root
        for docs in (root / 'share/doc', root / 'share/licenses'):
            if not docs.exists(): continue
            for path in docs.rglob('*'):
                if path.is_file() and any(s in path.name.lower() for s in ['copyright', 'license', 'notice', 'copying']):
                    dest = assets / 'licenses' / package['Package'] / path.relative_to(docs)
                    dest.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(path, dest)
    binaries = {
        'bash': ('bash', 'bin/bash'), 'git': ('git', 'bin/git'),
        'rg': ('ripgrep', 'bin/rg'), 'curl': ('curl', 'bin/curl'),
        'python3': ('python', 'bin/python3.14'),
    }
    if args.distribution == "international":
        binaries.update({"codex": ("codex", "bin/codex"), "codex-code-mode-host": ("codex", "bin/codex-code-mode-host")})
    files = []
    command_map = {}
    for name, (package, path) in binaries.items():
        filename = 'libtermove_helper.so' if name == 'codex-code-mode-host' else 'libtermove_' + name + '.so'
        command_map[name] = filename
        files.append((roots[package] / path, filename))
    command_map['python'] = command_map['python3']
    command_map['python3.14'] = command_map['python3']
    command_map['pkg'] = command_map['termove-pkg'] = 'libtermove_pkg.so'
    command_map['pip'] = command_map['pip3'] = 'libtermove_pip.so'
    # Keep bundled extension payloads APK-owned; preserve their Python import
    # names with links into installer-managed jniLibs.
    python_links = {}
    for module in sorted((roots['python'] / 'lib/python3.14/lib-dynload').glob('*.so')):
        mapped = 'libtermove_py_' + module.name.split('.')[0] + '.so'
        files.append((module, mapped))
        python_links['lib/python3.14/lib-dynload/' + module.name] = mapped
    # Native Git HTTPS transport helper; scripted Git porcelain is not bundled.
    for name in ['git-remote-http', 'git-remote-https']:
        command_map[name] = 'libtermove_git_remote_http.so'
    files.append((roots['git'] / 'libexec/git-core/git-remote-http', 'libtermove_git_remote_http.so'))
    rename = {}
    for root in roots.values():
        for lib in sorted((root / 'lib').glob('*.so*')):
            # SQLite upstream ships the unversioned name as a symlink and no
            # SONAME; the other .so is its unneeded Tcl binding.
            if root == roots['libsqlite'] and not lib.name.startswith('libsqlite3.so.'):
                continue
            dynamic = subprocess.check_output([str(readelf), '-d', str(lib)], text=True)
            soname = re.search(r'\(SONAME\).*?\[(.*?)\]', dynamic)
            name = soname.group(1) if soname else ('libsqlite3.so' if root == roots['libsqlite'] else lib.name)
            mapped = re.sub(r'\.so\.(.+)$', r'_\1.so', name)
            assert len(mapped) == len(name)
            if mapped != name: rename[name.encode()] = mapped.encode()
            files.append((lib, mapped))
    for source, name in files:
        data = source.read_bytes()
        if data[:4] != b'\x7fELF': raise ValueError('Expected ELF: ' + str(source))
        # Equal-length replacements preserve ELF/Rust string offsets. Record all edits.
        for old, new in rename.items(): data = data.replace(old + b'\0', new + b'\0')
        data = re.sub(rb'/data/data/com\.termux/files/usr/lib(?::/data/data/com\.termux/files/usr/lib)*\x00',
                      lambda match: b'$ORIGIN' + b'\0' * (len(match[0]) - 7), data)
        if name == 'libtermove_codex.so':
            old = b'codex-code-mode-host'; new = b'libtermove_helper.so'
            assert len(old) == len(new) and old in data
            data = data.replace(old, new)
        dest = native / name
        dest.write_bytes(data); dest.chmod(0o755)
    clang = readelf.parent / ('aarch64-linux-android26-clang' if args.abi == 'arm64-v8a' else 'x86_64-linux-android26-clang')
    subprocess.run([str(clang), '-O2', '-Wall', '-Wextra', '-Werror', '-fPIE', '-pie',
                    '-Wl,-z,max-page-size=16384', str(ROOT / 'runtime/pip-launcher.c'),
                    '-o', str(native / 'libtermove_pip.so')], check=True)
    subprocess.run([str(clang), '-O2', '-Wall', '-Wextra', '-Werror', '-fPIE', '-pie',
                    '-DTERMOVE_MODULE="_termove_pkg"', '-Wl,-z,max-page-size=16384',
                    str(ROOT / 'runtime/pip-launcher.c'), '-o', str(native / 'libtermove_pkg.so')], check=True)
    subprocess.run([str(clang), '-O2', '-Wall', '-Wextra', '-Werror', '-fPIC', '-shared',
                    '-Wl,-z,max-page-size=16384', str(ROOT / 'runtime/package-exec.c'), '-ldl',
                    '-o', str(native / 'libtermove_package_exec.so')], check=True)
    shutil.copyfile(ROOT / 'runtime/packages' / (lock['architecture'] + '.json'), assets / 'package-catalog.json')
    if args.distribution == 'international':
        subprocess.run([str(clang), '-O2', '-Wall', '-Wextra', '-Werror', '-fPIE', '-pie',
                        '-Wl,-z,max-page-size=16384', str(ROOT / 'runtime/supervisor.c'),
                        '-o', str(native / 'libtermove_supervisor.so')], check=True)
    shutil.copyfile(roots['ca-certificates'] / 'etc/tls/cert.pem', assets / 'cert.pem')
    # One archive keeps thousands of small stdlib files out of the asset manifest.
    # No .pyc from a host Python, native payloads, headers, or upstream test suites.
    with zipfile.ZipFile(assets / 'python.zip', 'w', zipfile.ZIP_DEFLATED) as archive:
        for pkg in ('python', 'python-pip'):
            for source in sorted((roots[pkg] / 'lib/python3.14').rglob('*')):
                relative = source.relative_to(roots[pkg])
                if not source.is_file() or source.suffix in ('.so', '.pyc', '.a') or any(
                        part in ('__pycache__', 'test', 'tests', 'ensurepip', 'idlelib', 'tkinter') for part in relative.parts):
                    continue
                if str(relative) == 'lib/python3.14/site-packages/pip/__main__.py':
                    python_asset(archive, ROOT / 'runtime/python/pip-main.py', str(relative))
                else:
                    python_asset(archive, source, str(relative))
        python_asset(archive, ROOT / 'runtime/python/_termove_pip.py', 'lib/python3.14/site-packages/_termove_pip.py')
        python_asset(archive, ROOT / 'runtime/python/_termove_pkg.py', 'lib/python3.14/site-packages/_termove_pkg.py')
        # Upstream certifi uses an absolute Termux symlink, intentionally skipped
        # by unpack(). Materialize the same pinned CA data at its portable path.
        python_asset(archive, roots['ca-certificates'] / 'etc/tls/cert.pem',
                     'lib/python3.14/site-packages/pip/_vendor/certifi/cacert.pem')
    for pkg, path, target in [('git', 'share/git-core/templates', 'git-template'), ('ncurses', 'share/terminfo', 'terminfo')]:
        source = roots[pkg] / path
        if source.exists(): shutil.copytree(source, assets / target)
    extra_licenses = ROOT / 'runtime/licenses'
    if extra_licenses.exists(): shutil.copytree(extra_licenses, assets / 'licenses/upstream', dirs_exist_ok=True)
    # Catch missing dependencies at build time rather than on a user's phone.
    system_libraries = {'libc.so', 'libm.so', 'libdl.so', 'liblog.so', 'libandroid.so'}
    for lib in native.glob('*.so'):
        dynamic = subprocess.check_output([str(readelf), '-d', str(lib)], text=True)
        for needed in re.findall(r'\(NEEDED\).*?\[(.*?)\]', dynamic):
            if needed not in system_libraries and not (native / needed).is_file():
                raise ValueError(f'Unbundled native dependency: {lib.name} needs {needed}')
    (assets / 'packages.lock.json').write_text(json.dumps(lock, indent=2) + '\n')
    subprocess.run(['go', 'build', '-mod=readonly', '-trimpath', '-buildvcs=false',
                    '-ldflags=-s -w', '-o', str(native / 'libtermove_gitwork.so'), './cmd/termove-git'],
                   cwd=ROOT.parents[1] / 'protocols/sessionhost', check=True,
                   env={**os.environ, 'CC': str(clang), 'GOOS': 'android', 'CGO_ENABLED': '1',
                        'GOARCH': 'arm64' if args.abi == 'arm64-v8a' else 'amd64'})
    # The phone sends only the matching executable over the user's SSH connection.
    helpers = assets / 'session-helpers'
    helpers.mkdir()
    for system in ('linux', 'darwin'):
        for arch in ('amd64', 'arm64'):
            subprocess.run(['go', 'build', '-mod=readonly', '-trimpath', '-buildvcs=false',
                            '-ldflags=-s -w', '-o', str(helpers / f'{system}-{arch}'),
                            './cmd/termove-session'], cwd=ROOT.parents[1] / 'protocols/sessionhost',
                           env={**os.environ, 'GOOS': system, 'GOARCH': arch, 'CGO_ENABLED': '0'}, check=True)
    manifest = {'version': '0.8.0-' + args.distribution, 'distribution': args.distribution, 'abi': lock['abi'], 'commands': command_map,
                'libraryNames': {old.decode(): new.decode() for old, new in rename.items()},
                'pythonVersion': '3.14', 'pythonLinks': python_links,
                'assetHashes': {str(p.relative_to(assets)): hashlib.sha256(p.read_bytes()).hexdigest()
                                for p in sorted(assets.rglob('*')) if p.is_file()},
                'files': sorted(str(p.relative_to(assets)) for p in assets.rglob('*') if p.is_file())}
    (assets / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    print(f'Prepared {len(files)} native executables/libraries for {lock["abi"]}')


if __name__ == '__main__': main()
