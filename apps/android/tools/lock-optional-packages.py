#!/usr/bin/env python3
"""Maintainer-only: pin curated packages from an already downloaded Termux index."""
import argparse
import gzip
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ROOTS = {'nodejs': 'Node.js（含 npm）', 'ffmpeg': '音视频转换', 'openssh': 'SSH / SCP 客户端',
         'zip': '压缩 ZIP', 'unzip': '解压 ZIP', 'python-numpy': 'Python 数组计算'}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('index', type=Path)
    parser.add_argument('--abi', choices=['aarch64', 'x86_64'], required=True)
    args = parser.parse_args()
    entries = {}
    for paragraph in gzip.open(args.index, 'rt').read().split('\n\n'):
        fields = dict(line.split(': ', 1) for line in paragraph.splitlines() if ': ' in line and not line.startswith(' '))
        if 'Package' in fields: entries[fields['Package']] = fields
    bundled = json.loads((ROOT / 'runtime' / ('packages.lock.json' if args.abi == 'aarch64' else 'packages-x86_64.lock.json')).read_text())
    provided = {p['Package']: p['Version'] for p in bundled['packages'] if p['Package'] != 'codex'}
    selected = {}
    def visit(name):
        if name in provided or name in selected: return
        p = entries[name]
        selected[name] = {key: p[key] for key in ('Package', 'Version', 'Filename', 'SHA256', 'Size', 'Installed-Size', 'Homepage') if key in p}
        deps = [dep.split('|')[0].strip().split()[0] for dep in p.get('Depends', '').split(',') if dep.strip()]
        if name == 'nodejs': deps.append('npm')
        selected[name]['dependencies'] = deps
        for dep in deps: visit(dep)
    for name in ROOTS: visit(name)
    result = {'schema': 1, 'architecture': args.abi, 'roots': ROOTS, 'provided': provided,
              'mirrors': ['https://mirrors.tuna.tsinghua.edu.cn/termux/apt/termux-main/',
                          'https://mirrors.ustc.edu.cn/termux/termux-main/'],
              'packages': selected}
    target = ROOT / 'runtime/packages' / f'{args.abi}.json'
    target.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
    print(target, len(selected), sum(int(p['Size']) for p in selected.values()))

if __name__ == '__main__': main()
