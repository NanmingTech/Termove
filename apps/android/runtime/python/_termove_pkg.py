"""Termove curated Android package manager. GPL-3.0-only.

Downloads are pinned by the APK catalog. Package scripts are never executed.
A complete generation is validated before atomically replacing the active link.
"""
import argparse
import concurrent.futures
import errno
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import ssl
import sys
import tarfile
import tempfile
import urllib.error
import urllib.request
import uuid

OLD_PREFIX = b'/data/data/com.termux/files/usr'
ALIASES = {'node': 'nodejs', 'npm': 'nodejs', 'ssh': 'openssh', 'scp': 'openssh', 'numpy': 'python-numpy'}
SERVER_COMMANDS = {'sshd', 'ssh-agent', 'sftp-server'}


def closure(roots, catalog):
    found = set()
    def visit(name):
        if name in catalog['provided'] or name in found: return
        if name not in catalog['packages']: raise ValueError(f'此版本不支持依赖 {name}，请更新 Termove。')
        found.add(name)
        for dep in catalog['packages'][name]['dependencies']: visit(dep)
    for name in roots: visit(name)
    return sorted(found)


def payload(deb):
    with deb.open('rb') as source:
        if source.read(8) != b'!<arch>\n': raise ValueError('软件包格式无效')
        while header := source.read(60):
            if len(header) != 60: break
            size = int(header[48:58])
            name = header[:16].decode().strip().rstrip('/')
            data = source.read(size)
            if len(data) != size: raise ValueError('软件包下载不完整')
            if name.startswith('data.tar'): return data
            if size % 2: source.read(1)
    raise ValueError('软件包缺少内容')


def relative_path(name):
    name = name.removeprefix('./')
    prefix = OLD_PREFIX.decode().lstrip('/') + '/'
    if not name.startswith(prefix): return None
    path = PurePosixPath(name[len(prefix):])
    if path.is_absolute() or '..' in path.parts: raise ValueError('软件包含不安全路径')
    return path


def extract(deb, destination, prefix, libraries, platform_libs=None):
    if len(prefix.encode()) != len(OLD_PREFIX): raise ValueError('此应用 ID 不支持包路径重定位')
    links = []
    total = 0
    with tarfile.open(fileobj=io.BytesIO(payload(deb))) as archive:
        for member in archive:
            relative = relative_path(member.name)
            if relative is None or str(relative) == '.': continue
            # Termux's platform forwarders lack the NDK libraries' versioned
            # symbols. Prefer the real Android library when the device has it.
            if platform_libs and relative.parent == PurePosixPath('lib') and (platform_libs / relative.name).is_file():
                continue
            if relative.parts[0] in ('include',) or relative.suffix == '.a': continue
            if relative.parts[0] == 'bin' and relative.name in SERVER_COMMANDS: continue
            target = destination / relative
            if not target.resolve().is_relative_to(destination.resolve()): raise ValueError('软件包路径越界')
            if member.isdir(): target.mkdir(parents=True, exist_ok=True); continue
            if member.issym() or member.islnk(): links.append((relative, member.linkname, member.islnk())); continue
            if not member.isfile(): raise ValueError('不支持的软件包文件类型')
            total += member.size
            if total > 768 * 1024 * 1024: raise ValueError('软件包解压过大')
            data = archive.extractfile(member).read()
            data = data.replace(OLD_PREFIX, prefix.encode())
            if data.startswith(b'\x7fELF'):
                for old, new in libraries.items():
                    if len(old) == len(new): data = data.replace(old.encode() + b'\0', new.encode() + b'\0')
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
            target.chmod(0o755 if member.mode & 0o111 else 0o644)
    for relative, value, hard in links:
        target = destination / relative
        if value.startswith(OLD_PREFIX.decode() + '/'):
            value = os.path.relpath(destination / value[len(OLD_PREFIX) + 1:], target.parent)
        elif hard:
            linked = relative_path(value)
            if linked is None: raise ValueError('软件包硬链接越界')
            value = os.path.relpath(destination / linked, target.parent)
        elif value.startswith('/'): raise ValueError('软件包绝对链接越界')
        if not (target.parent / value).resolve().is_relative_to(destination.resolve()): raise ValueError('软件包链接越界')
        target.parent.mkdir(parents=True, exist_ok=True)
        if target.is_symlink() or target.exists(): target.unlink()
        target.symlink_to(value)


class Manager:
    def __init__(self):
        self.data = Path(os.environ['TERMOVE_RUNTIME_DATA'])
        self.root = Path(os.environ['TERMOVE_PACKAGES'])
        self.prefix = Path(os.environ['TERMOVE_PACKAGE_PREFIX'])
        self.native = Path(os.environ['TERMOVE_NATIVE'])
        self.catalog = json.loads((self.data / 'package-catalog.json').read_text())
        self.manifest = json.loads((self.data / '.manifest').read_text())
        if self.prefix.parent.resolve() != self.root.parent.parent.resolve():
            raise ValueError('下载软件包目前只支持 Android 用户 0；自带工具仍可使用。')
        self.root.mkdir(parents=True, exist_ok=True)
        self.cache = self.root / 'downloads'
        self.cache.mkdir(exist_ok=True)

    def state(self):
        path = self.prefix / '.termove-packages.json'
        return json.loads(path.read_text()) if path.exists() else {'roots': [], 'packages': {}}

    def download(self, name):
        package = self.catalog['packages'][name]
        target = self.cache / (package['SHA256'] + '.deb')
        if target.exists() and hashlib.sha256(target.read_bytes()).hexdigest() == package['SHA256']: return target
        errors = []
        for mirror in self.catalog['mirrors']:
            partial = target.with_suffix('.partial')
            try:
                print(f'下载 {name} {package["Version"]}（{int(package["Size"]) / 1048576:.1f} MB）…', flush=True)
                request = urllib.request.Request(mirror + package['Filename'], headers={'User-Agent': 'Termove/0.8'})
                digest = hashlib.sha256()
                done = 0
                checkpoint = 0
                with urllib.request.urlopen(request, timeout=30, context=ssl.create_default_context()) as response, partial.open('wb') as output:
                    while block := response.read(256 * 1024):
                        done += len(block)
                        if done > int(package['Size']): raise ValueError('下载大小不符')
                        output.write(block); digest.update(block)
                        percent = done * 100 // int(package["Size"])
                        if percent >= checkpoint + 20:
                            checkpoint = percent
                            print(f"{name}: {percent}% ({done // 1024} KiB)", flush=True)
                if done != int(package['Size']) or digest.hexdigest() != package['SHA256']: raise ValueError('校验失败，请重试或更新 Termove')
                partial.replace(target)
                print(f'已下载 {name}（100%）', flush=True)
                return target
            except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
                partial.unlink(missing_ok=True)
                if isinstance(exc, OSError) and exc.errno == errno.ENOSPC: raise
                errors.append(str(exc))
        raise ValueError(f'{name} 下载失败：国内镜像网络不可用或固定版本已下架。请检查网络、重试或更新 Termove。' + '; '.join(errors))

    def publish(self, roots):
        names = closure(roots, self.catalog)
        needed = sum(int(self.catalog['packages'][name]['Installed-Size']) * 1024 + int(self.catalog['packages'][name]['Size']) for name in names)
        if shutil.disk_usage(self.root).free < needed + 32 * 1024 * 1024: raise OSError(errno.ENOSPC, '空间不足')
        print(f'准备 {len(names)} 个包（含依赖），原环境在安装完成前仍可使用。', flush=True)
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            downloaded = dict(zip(names, pool.map(self.download, names)))
        stage = Path(tempfile.mkdtemp(prefix='generation-', dir=self.root))
        try:
            for name in names:
                print(f'安装 {name}…', flush=True)
                extract(downloaded[name], stage, str(self.prefix), self.manifest['libraryNames'],
                        Path('/system/lib64') if name == 'libandroid-stub' else None)
            # Relocated scripts can find built-ins without replacing APK binaries.
            (stage / 'bin').mkdir(exist_ok=True)
            for name, library in self.manifest['commands'].items():
                target = stage / 'bin' / name
                if target.exists() or target.is_symlink(): target.unlink()
                target.symlink_to(self.native / library)
            (stage / 'bin/sh').symlink_to(self.native / self.manifest['commands']['bash'])
            # OpenSSH's upstream default uses a Termux-only absolute path.
            ssh_config = stage / 'etc/ssh/ssh_config'
            if ssh_config.exists():
                ssh_config.write_text(ssh_config.read_text().replace('/data/data/com.termux/files/home', os.environ['HOME']))
            state = {'roots': sorted(roots), 'packages': {name: self.catalog['packages'][name]['Version'] for name in names}}
            (stage / '.termove-packages.json').write_text(json.dumps(state, ensure_ascii=False, indent=2))
            link = self.prefix.with_name(self.prefix.name + '-next')
            link.unlink(missing_ok=True); link.symlink_to(stage)
            link.replace(self.prefix)
        except BaseException:
            shutil.rmtree(stage); raise
        for old in self.root.glob('generation-*'):
            if old != stage: shutil.rmtree(old)
        print('完成。已装的软件可在任意终端直接使用。', flush=True)

    def reset(self):
        # Metadata is optional for messaging; damaged state must never block reset.
        generations = list(self.root.glob('generation-*'))
        try:
            had_packages = bool(self.state()['packages'])
        except (ValueError, KeyError, TypeError, OSError):
            had_packages = bool(generations)
        self.prefix.unlink(missing_ok=True)
        self.prefix.with_name(self.prefix.name + '-next').unlink(missing_ok=True)
        for generation in generations:
            shutil.rmtree(generation)
        shutil.rmtree(self.cache)
        print('完成。已清掉下载的软件包和缓存。' if had_packages else
              '完成。没有已安装的下载软件包；已清理软件包缓存和残留安装目录。', flush=True)
        print('已保留：用户文件、pip 库、npm 项目、登录、设置和自带工具（Bash、Git、curl、ripgrep、Python；国际版还含 Codex）。', flush=True)


def main(argv=None):
    parser = argparse.ArgumentParser(prog='pkg', description='Termove 软件包：国内镜像下载，不影响自带工具。')
    parser.add_argument('action', nargs='?', default='help', choices=['help', 'search', 'install', 'uninstall', 'remove', 'list', 'update', 'upgrade', 'reset'])
    parser.add_argument('names', nargs='*')
    parser.add_argument('-y', '--yes', action='store_true', help='确认全部清掉')
    args = parser.parse_args(argv)
    if args.action == 'help':
        print('搜索：pkg search 关键词\n安装：pkg install nodejs ffmpeg ssh zip unzip numpy\n卸载：pkg uninstall nodejs\n更新：pkg update（更新到当前 Termove 目录中固定的版本）\n列表：pkg list\n全部清掉：pkg reset --yes（清下载的软件包和缓存；保留用户文件、pip 库、npm 项目、登录、设置和自带工具）')
        return 0
    try:
        manager = Manager()
        with (manager.root / '.lock').open('w') as lock:
            try: fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError: raise ValueError('另一个终端正在安装软件包，请等待完成后重试。')
            state = {'roots': [], 'packages': {}} if args.action == 'reset' else manager.state()
            if args.action == 'search':
                query = ' '.join(args.names).lower()
                matches = [(name, label) for name, label in manager.catalog['roots'].items() if query in (name + label + ' '.join(k for k,v in ALIASES.items() if v == name)).lower()]
                for name, label in matches: print(f'{name} {manager.catalog["packages"][name]["Version"]} — {label}')
                if not matches: print('没有找到软件包。本版支持 nodejs、ffmpeg、ssh、zip、unzip、numpy；其他工具尚未适配。')
            elif args.action == 'list':
                if not state['packages']: print('尚未安装软件包。试试 pkg search 或 pkg install nodejs。')
                for name, version in state['packages'].items(): print(f'{name} {version}' + (' [手动安装]' if name in state['roots'] else ' [依赖]'))
            else:
                names = {ALIASES.get(name, name) for name in args.names}
                if args.action in ('install', 'remove', 'uninstall') and not names: raise ValueError('请指定软件包，例如 pkg install nodejs。')
                for name in names:
                    if name not in manager.catalog['roots']: raise ValueError(f'软件包不存在或尚未适配：{name}。请用 pkg search 查看支持列表；自带工具由 App 更新。')
                roots = set(state['roots'])
                if args.action == 'install': roots |= names
                elif args.action in ('remove', 'uninstall'): roots -= names
                elif args.action == 'reset':
                    if not args.yes: raise ValueError('全部清掉会移除下载的软件包和缓存。确认请运行 pkg reset --yes；用户文件、pip 库、npm 项目、登录、设置和自带工具会保留。')
                    manager.reset()
                    return 0
                elif args.action in ('update', 'upgrade'):
                    print('按当前 Termove 的已验证目录更新；新目录随 App 更新，避免滚动源破坏兼容性。')
                wanted = {name: manager.catalog['packages'][name]['Version'] for name in closure(roots, manager.catalog)}
                if set(state['roots']) == roots and state['packages'] == wanted:
                    print('软件包已是当前版本，无需重新安装。')
                    return 0
                manager.publish(roots)
        return 0
    except (OSError, ValueError, tarfile.TarError, KeyError) as exc:
        if isinstance(exc, OSError) and exc.errno == errno.ENOSPC: print('安装失败：存储空间不足，请清理空间后重试。原环境未改变。', file=sys.stderr)
        else: print(f'操作未完成：{exc}', file=sys.stderr)
        return 1

if __name__ == '__main__': sys.exit(main())
