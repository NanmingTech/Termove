#!/usr/bin/env python3
"""Manually publish the Termove site after explicit user approval."""
import argparse
import os
from pathlib import Path
import shutil
import stat
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]


def stage_site(work):
    staged = work / 'site'
    shutil.copytree(root / 'dist/international', staged)
    shutil.copytree(root / 'dist/domestic', staged / 'domestic')
    for name in ('robots.txt', 'llms.txt', 'sitemap.xml', 'share.png', '404.html'):
        if not (staged / name).is_file():
            raise RuntimeError(f'Missing discovery asset: {name}')
    shutil.copyfile(root / 'cloudflare/_headers', staged / '_headers')
    # Wrangler bundles the entry and its imports. Only site/ is uploaded as assets.
    (work / 'cloudflare').mkdir()
    for name in ['_worker.js', 'client-source.js', 'visit.js', 'usage.js', 'feedback.js', 'lark.js', 'delivery-error.js']:
        shutil.copyfile(root / 'cloudflare' / name, work / 'cloudflare' / name)
    (work / 'src').mkdir()
    for name in ['downloads.mjs', 'feedback.mjs', 'not-found.mjs']:
        shutil.copyfile(root / 'src' / name, work / 'src' / name)
    (staged / '_worker.js').write_text("export { default } from '../cloudflare/_worker.js';\n")
    shutil.copyfile(root / 'cloudflare/wrangler.toml', work / 'wrangler.toml')
    return staged


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--approved', action='store_true', help='User approved this deployment')
    parser.add_argument('--wrangler', type=Path, required=True, help='Path to wrangler/bin/wrangler.js (4.171.0)')
    args = parser.parse_args()
    if not args.approved:
        parser.error('Obtain user approval for this update, then pass --approved.')

    wrangler = args.wrangler.resolve(strict=True)
    # Tests/build/tool checks run before reading the credential.
    env = {k: v for k, v in os.environ.items()
           if not k.startswith(('CLOUDFLARE_', 'CF_', 'WRANGLER_', 'FEEDBACK_'))}
    env.update(WRANGLER_WRITE_LOGS='false', WRANGLER_SEND_METRICS='false',
               WRANGLER_LOG_SANITIZE='true', CI='true')
    with tempfile.TemporaryDirectory(prefix='termove-deploy-') as work:
        version = subprocess.check_output(['node', str(wrangler), '--version'], cwd=work, env=env, text=True).strip()
        if version != '4.171.0':
            raise SystemExit('Expected Wrangler 4.171.0; review any tool upgrade before deploying.')
        subprocess.run(['npm', 'test'], cwd=root, env=env, check=True)
        subprocess.run(['npm', 'run', 'build'], cwd=root, env=env, check=True)
        subprocess.run(['npm', 'run', 'build:domestic'], cwd=root, env=env, check=True)
        staged = stage_site(Path(work))
        credential = Path.home() / '.config/nanming/cloudflare-sites-token'
        if stat.S_IMODE(credential.stat().st_mode) & 0o077:
            raise SystemExit('Credential must be readable only by its owner.')
        token = ''.join(credential.read_text().split())
        if not token:
            raise SystemExit('Credential is empty.')
        # Never export to the calling shell, pass on the command line, or write it.
        env.update(CLOUDFLARE_API_TOKEN=token,
                   CLOUDFLARE_ACCOUNT_ID='126e8e133e04628deed789147c9243a4')
        result = subprocess.run([
            'node', str(wrangler), 'pages', 'deploy', str(staged),
            '--project-name=termove-website', '--branch=main',
        ], cwd=work, env=env, capture_output=True, text=True)
        # Defense in depth: redact even if the deployment tool unexpectedly echoes it.
        print((result.stdout + result.stderr).replace(token, '[REDACTED]'), end='')
        env.pop('CLOUDFLARE_API_TOKEN')
        del token
        raise SystemExit(result.returncode)


if __name__ == '__main__':
    main()
