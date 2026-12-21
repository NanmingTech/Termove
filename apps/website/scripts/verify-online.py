#!/usr/bin/env python3
"""Compare the public site with a fresh local build (no token)."""
import argparse
import hashlib
import re
from pathlib import Path
import urllib.error
import urllib.request
from urllib.parse import urlsplit

origin = 'https://termove.nanmingtech.com'
root = Path(__file__).resolve().parents[1] / 'dist'

class Redirects(urllib.request.HTTPRedirectHandler):
    # macOS ships Python 3.9, whose default handler does not follow 308 yet.
    http_error_308 = urllib.request.HTTPRedirectHandler.http_error_301

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        parsed = urlsplit(newurl)
        if parsed.scheme != 'https' or parsed.netloc != 'termove.nanmingtech.com':
            raise RuntimeError('Unexpected redirect destination')
        print(f'Redirect {code}: {req.full_url} -> {newurl}')
        # This checker only sends GET, so 308 and 301 both preserve its method.
        return super().redirect_request(req, fp, 301 if code == 308 else code, msg, headers, newurl)

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def check_route(opener, url, status, location=None, allow=None):
    # HEAD exercises the redirect without counting a click or fetching an installer.
    try:
        response = opener.open(urllib.request.Request(url, method='HEAD'), timeout=30)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        if response.status != status or response.headers.get('Location') != location:
            raise RuntimeError(f'Unexpected response to HEAD {url}: {response.status}, {response.headers.get("Location")}')
        if allow and response.headers.get('Allow') != allow:
            raise RuntimeError(f'Unexpected allowed methods for {url}')
    print(f'OK {status} {url}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--new-domain-only', action='store_true',
                        help='Verify the new site before the previous domains are transferred.')
    args = parser.parse_args()
    if not (root / 'international/index.html').is_file():
        raise SystemExit('Run npm run build first.')
    opener = urllib.request.build_opener(Redirects())
    # Pages' managed browser-integrity check rejects Python's generic user agent.
    # Identify our checker explicitly; do not alter Cloudflare security settings.
    opener.addheaders = [('User-Agent', 'TermoveWebsiteVerification/1.0')]
    for path in ['/', '/zh.html']:
        with opener.open('http://termove.nanmingtech.com' + path, timeout=30) as response:
            if response.status != 200 or not response.url.startswith(origin + '/'):
                raise RuntimeError(f'HTTP -> HTTPS failed: {path}')
    print('HTTP -> HTTPS: OK; default TLS certificate verification enabled')

    probe = urllib.request.build_opener(NoRedirect())
    probe.addheaders = opener.addheaders
    if not args.new_domain_only:
        for previous in ('termbay', 'waddle'):
            for path, final in [('/', '/'), ('/zh.html', '/zh'), ('/domestic/index.html', '/domestic/'),
                                ('/domestic/zh.html', '/domestic/zh'), ('/missing', '/missing')]:
                check_route(probe, f'https://{previous}.nanmingtech.com{path}?from=check', 301, origin + final + '?from=check')
    for edition, base in [('international', '/'), ('domestic', '/domestic/')]:
        directory = root / edition
        if not (directory / 'index.html').is_file():
            raise RuntimeError(f'Missing local {edition} build')
        files = sorted(p for p in directory.rglob('*') if p.is_file())
        for file in files:
            relative = file.relative_to(directory).as_posix()
            path = base + {
                'index.html': '', 'zh.html': 'zh',
                'iphone-privacy.html': 'iphone-privacy', 'iphone-privacy-zh.html': 'iphone-privacy-zh',
            }.get(relative, relative)
            if relative == '404.html':
                try:
                    with probe.open(origin + base + 'not-a-termove-page', timeout=30):
                        raise RuntimeError(f'Missing 404 for {base}')
                except urllib.error.HTTPError as error:
                    with error:
                        if error.code != 404 or error.read() != file.read_bytes():
                            raise RuntimeError(f'Incorrect 404 page for {base}')
                print(f'OK 404 {base}not-a-termove-page')
                continue
            with probe.open(origin + path, timeout=30) as response:
                actual = response.read()
                if response.status != 200 or actual != file.read_bytes():
                    raise RuntimeError(f'Content mismatch: {path}')
                expected_types = {'.txt': 'text/plain', '.xml': 'application/xml', '.html': 'text/html', '.png': 'image/png'}
                if file.suffix in expected_types and response.headers.get_content_type() != expected_types[file.suffix]:
                    raise RuntimeError(f'Incorrect content type: {path}')
                if 'noindex' in response.headers.get('X-Robots-Tag', '').lower():
                    raise RuntimeError(f'Production disallows indexing: {path}')
                if file.suffix == '.html' and not response.headers.get('Content-Security-Policy'):
                    raise RuntimeError(f'Missing content security policy: {path}')
                if 'no-transform' not in response.headers.get('Cache-Control', ''):
                    raise RuntimeError(f'Missing anti-injection cache directive: {path}')
            print(f'OK {path} sha256={hashlib.sha256(actual).hexdigest()}')
        for filename, language in [('index.html', 'en'), ('zh.html', 'zh')]:
            html = (directory / filename).read_text()
            action = base + 'feedback/' + language
            if f'<form method="post" action="{action}">' not in html:
                raise RuntimeError(f'Missing feedback form in {edition}/{filename}')
            # A HEAD on the POST-only endpoint cannot send or consume a submission.
            check_route(probe, origin + action, 405, allow='POST')
            check_route(probe, origin + action + '/received', 200)
            prefix = base + 'download/' + language + '/'
            links = re.findall(r'href="' + re.escape(origin) + '(' + re.escape(prefix) + r'[^"]+)"', html)
            if not links:
                raise RuntimeError(f'No download links in {edition}/{filename}')
            for link in links:
                asset = link[len(prefix):]
                if asset == 'v0.4.1/Termove-Android-arm64.apk':
                    asset = 'v0.4.1/Termove-international-debug.apk'
                if asset.startswith('v0.14.17/'):
                    asset = asset.replace('/Termove-', '/TermBay-').replace('/termove-', '/termbay-')
                target = 'https://github.com/NanmingTech/Termove-Releases/releases/download/' + asset
                check_route(probe, origin + link, 302, target)
        check_route(probe, origin + base + 'download/unknown', 404)
        print(f'All {len(files)} files match the {edition} build.')

if __name__ == '__main__':
    try:
        main()
    except (urllib.error.URLError, OSError, RuntimeError) as error:
        raise SystemExit(f'Online verification failed: {error}') from None
