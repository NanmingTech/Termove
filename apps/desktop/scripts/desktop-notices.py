"""Collect third-party notices from the dependency versions used by task package."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import zipfile

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument('--output', type=Path, default=root / 'dist/Termove-desktop-notices.zip')
args = parser.parse_args()
args.output.parent.mkdir(parents=True, exist_ok=True)
notice_name = re.compile(r'(?:licen[cs]es?|copying|copyright(?:notice)?|notice)(?:[-.][\w-]+)*(?:\.txt|\.md)?$', re.I)


def notices(archive, directory, prefix):
    for file in sorted(directory.iterdir()):
        if file.is_file() and notice_name.fullmatch(file.name) and file.suffix.lower() not in ('.js', '.ts', '.json'):
            archive.write(file, prefix + '/' + file.name)


def go(*arguments):
    return subprocess.check_output(['go', *arguments], cwd=root, text=True).strip()


with zipfile.ZipFile(args.output, 'w', zipfile.ZIP_DEFLATED) as archive:
    archive.write(root / 'LICENSE', 'Wave-Terminal/LICENSE')
    archive.write(root / 'NOTICE', 'Wave-Terminal/NOTICE')
    electron = root / 'node_modules/electron/dist'
    for name in ['LICENSE', 'LICENSES.chromium.html']:
        archive.write(electron / name, 'Electron/' + name)

    for file in sorted((root / 'build/licenses').glob('*.txt')):
        archive.write(file, 'Fonts/' + file.name)

    index = []
    lock = json.loads((root / 'package-lock.json').read_text())
    for path, package in sorted(lock['packages'].items()):
        if not path.startswith('node_modules/') or package.get('link') or not (root / path).is_dir():
            continue
        index.append(f"{path} {package['version']}  {package.get('license', '')}")
        notices(archive, root / path, 'npm/' + path)

    goroot = Path(go('env', 'GOROOT'))
    go_license = goroot / 'LICENSE'
    if not go_license.exists():  # Homebrew installs the license beside libexec.
        go_license = goroot.parent / 'LICENSE'
    archive.write(go_license, 'Go/LICENSE')
    cache = Path(go('env', 'GOMODCACHE'))
    modules = json.loads(go('mod', 'edit', '-json'))
    replacements = {item['Old']['Path']: item['New'] for item in modules['Replace']}
    for item in modules['Require']:
        module = replacements.get(item['Path'], item)
        if 'Version' not in module:  # Local first-party helper
            continue
        spec = module['Path'] + '@' + module['Version']
        directory = cache / re.sub('[A-Z]', lambda m: '!' + m[0].lower(), spec)
        if not directory.is_dir():
            directory = Path(json.loads(go('mod', 'download', '-json', spec))['Dir'])
        notices(archive, directory, 'Go/' + spec)
        index.append(spec)

    publisher = os.environ.get('RENDERER_VITE_STORE_PUBLISHER', 'Nanming Tech')
    archive.writestr('COMPONENTS.txt', f'Termove desktop by {publisher}\nBased on Wave Terminal by Command Line Inc.\n\n'
                     + '\n'.join(index) + '\n')
