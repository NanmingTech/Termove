"""Draft, verify and finalize releases in the public distribution repository."""
from contextlib import contextmanager
import hashlib
import json
import re
import subprocess
import uuid
from urllib.request import urlopen

REPO = "NanmingTech/Termove-Releases"
TEST_TAG = re.compile(r"verify-local-[0-9a-f]{32}")


@contextmanager
def publication_lock(bundle):
    # All network mutations are coordinated on the Mac mini.
    import fcntl
    with (bundle / ".publication.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as error:
            raise ValueError("Another local publisher is using this release bundle") from error
        yield


def api(path, method="GET", data=None, pages=False):
    cmd = ["gh", "api", "--hostname", "github.com", "--method", method, f"repos/{REPO}/{path}"]
    if data is not None:
        cmd.extend(["--input", "-"])
    if pages:
        cmd.extend(["--paginate", "--slurp"])
    out = subprocess.check_output(cmd, input=json.dumps(data) if data is not None else None, text=True)
    result = json.loads(out) if out else None
    return [entry for page in result for entry in page] if pages else result


def lookup(tag):
    return next((r for r in api("releases?per_page=100", pages=True) if r["tag_name"] == tag), None)


def check_draft(release, tag, marker):
    if not release["draft"] or release["tag_name"] != tag or marker not in (release["body"] or ""):
        raise ValueError(f"Refusing to modify an unrelated or public release: {tag}")


def exact_ref(tag):
    return any(ref["ref"] == "refs/tags/" + tag for ref in api("git/matching-refs/tags/" + tag))


def clean_rehearsal(bundle):
    state = bundle / ".rehearsal"
    if not state.exists():
        return
    tag = state.read_text().strip()
    if not TEST_TAG.fullmatch(tag):
        raise ValueError("Invalid local rehearsal tag")
    release = lookup(tag)
    if release:
        check_draft(release, tag, f"<!-- {tag} -->")
        api(f"releases/{release['id']}", "DELETE")
    if exact_ref(tag):
        api("git/refs/tags/" + tag, "DELETE")
    if lookup(tag) or exact_ref(tag):
        raise ValueError(f"Cleanup incomplete for {tag}")
    state.unlink()
    print("Cleaned rehearsal draft and checked the test tag", flush=True)


def anonymous_latest():
    with urlopen(f"https://api.github.com/repos/{REPO}/releases/latest", timeout=30) as response:
        release = json.load(response)
    return release["tag_name"], {a["name"]: (a["id"], a["digest"]) for a in release["assets"]}


def deliver(bundle, files, version, commit, formal, notes_dir):
    tag = "v" + version
    if not formal:
        clean_rehearsal(bundle)
        baseline = anonymous_latest()
        tag = "verify-local-" + uuid.uuid4().hex
        if lookup(tag) or exact_ref(tag):
            raise ValueError(f"Test tag already exists: {tag}")
        (bundle / ".rehearsal").write_text(tag)
    expected = {}
    for folder in {p.parent for p in files.values()}:
        expected.update(json.loads((folder / "bundle.json").read_text())["files"])
    inventory = hashlib.sha256(json.dumps(expected, sort_keys=True).encode()).hexdigest()
    marker = f"<!-- local-release {commit} {inventory} -->" if formal else f"<!-- {tag} -->"
    try:
        notes = notes_dir / f"v{version}.md"
        body = notes.read_text(encoding="utf-8") if notes.is_file() else f"Termove {version} by Nanming Tech for macOS, Windows, Linux and Android."
        # These hashes are only known after building the clean source commit.
        body += "\n\n## SHA-256\n\n```text\n"
        body += "".join(f"{digest.removeprefix('sha256:')}  {name}\n" for name, digest in sorted(expected.items()))
        body += "```\n"
        url = f"https://github.com/{REPO}/releases/download/{tag}"
        body += (f"\n\n[Android GPL-3.0 corresponding source]({url}/Termove-Android-source.tar.gz) · "
                 f"[Desktop licenses and NOTICE]({url}/Termove-desktop-notices.zip) · "
                 "[Website and feedback](https://termove.nanmingtech.com/)\n\n"
                 + marker)
        draft = lookup(tag)
        if draft is None:
            print(f"Creating draft {tag}", flush=True)
            draft = api("releases", "POST", {"tag_name": tag, "name": "Termove v" + version, "body": body,
                                             "draft": True, "prerelease": "-" in version})
        check_draft(draft, tag, marker)
        path = f"releases/{draft['id']}"
        uploaded = {a["name"]: a["digest"] for a in draft["assets"]}
        if uploaded.keys() - expected.keys():
            raise ValueError(f"Unexpected attachments on {tag}: {sorted(uploaded.keys() - expected.keys())}")
        for name, file in files.items():
            if uploaded.get(name) == expected[name]:
                continue
            print(f"Uploading {name}", flush=True)
            check_draft(api(path), tag, marker)
            subprocess.run(["gh", "release", "upload", tag, "-R", "github.com/" + REPO, "--clobber", file], check=True)
        draft = api(path)
        check_draft(draft, tag, marker)
        if {a["name"]: a["digest"] for a in draft["assets"]} != expected:
            raise ValueError(f"Draft {tag}: remote filenames or SHA-256 differ")
        print(f"Verified {len(expected)} draft attachments", flush=True)
        if formal:
            api(path, "PATCH", {"draft": False, "body": body, "prerelease": "-" in version,
                                "make_latest": "false" if "-" in version else "true"})
            print(f"Published https://github.com/{REPO}/releases/tag/{tag}")
    finally:
        if not formal:
            clean_rehearsal(bundle)
            if anonymous_latest() != baseline:
                raise ValueError("Public latest release changed during rehearsal")
