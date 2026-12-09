# Termove embedded runtime

## 2026-11-29: package lifecycle follow-up

- Updated Termove's `_termove_pip.py` adapter for the same pinned pip 26.3-1:
  guidance inspects NumPy's module and distribution metadata in the optional
  package prefix, and identifies pkg-managed NumPy as already importable.
  Missing NumPy still directs users to `pkg install numpy`; pure-wheel policy
  remains in force. pip uninstall/replacement cannot delete pkg-owned libraries.
- `_termove_pkg.py` now resets through a dedicated offline removal path, without
  publishing an empty install generation. It removes package generations and
  download caches even with damaged metadata, with explicit removal/preservation
  and empty-state messages. User data and APK-managed tools are untouched.
- The shared runtime environment enables Bash's `checkhash` option for PTYs and
  child shells so removed package commands are looked up again instead of using
  stale cached executable paths.
- No upstream archive, version, catalog, download source, license notice or
  vendored Termux terminal component was changed.

## 2026-11-29: bundled Python (0.7.0)

Both distributions add the original Termux Android/Bionic **Python 3.14.10** and
**python-pip 26.3-1** archives plus gdbm, libandroid-posix-semaphore, libbz2,
libcrypt, libffi, liblzma, libsqlite, ncurses-ui-libs and zstd. ARM64 and x86_64
locks retain the previous entries unchanged and add 11 selections per ABI.
There are now 60 distinct original archives, 230,934,068 bytes total (31 selected
per international ABI, 30 domestic; CA certificates and pip are architecture-independent).
New inputs add 14,385,636 bytes. Preparation remains offline and hash-checked.

The new source recipes and patches are pinned separately to termux-packages
`cf9876725d706c9ca64b9b8d07c472d5c85bb605` in `sources.json`; existing tools keep
their previous recipe commit. Python and pip source archive URLs and SHA-256 are
also recorded. Python 3.14 is maintained through October 2030 according to the
[Python version status](https://devguide.python.org/versions/). This does not
replace the corresponding-source obligations when publishing binaries.

Local adaptations, fully expressed in `tools/prepare-runtime.py` and
`runtime/python/`:

- The interpreter and every stdlib native extension are installer-owned APK
  `lib*.so` files. Private `lib/python3.14/lib-dynload` symlinks retain CPython's
  original import filenames. SONAME/NEEDED equal-length replacements are applied
  to these modules too. Repeated Termux RUNPATH components relocate to `$ORIGIN`.
  SQLite's no-SONAME library is packaged under the `libsqlite3.so` link name that
  CPython needs; its unused Tcl binding is omitted. The script checks native
  dependency closure for each ABI, allowing only Android public system libraries.
- Python source/data and pip are stored in a deterministic zip and extracted
  through staging. Asset hashes invalidate stale installations. User packages in
  `HOME/.local/lib/python3.14/site-packages` are separate from managed stdlib and
  survive runtime replacement. `PYTHONHOME`, `PYTHONUSERBASE`, UTF-8, Readline REPL
  and the shared CA environment are set for shell, scripts and Codex processes.
- `pip-launcher.c` is Termove-authored GPL-3.0-only code, built with the same NDK
  and 16-KiB page alignment as the supervisor. It starts the adjacent interpreter
  as `-m pip`; no downloaded executable or app-writable script is executed.
- pip's `__main__.py` is overlaid by our small entry point. `_termove_pip.py`
  adapts the pinned pip API: only `none-any` wheel tags, binary-only resolution,
  explicit rejection of linked source/editable requirements before build hooks,
  user-site installs, bounded network timeouts/retries, and protection of managed
  distributions against uninstall. Bundled pip is updated through the APK.
  These are compatibility constraints, not a sandbox for Python code.
- The upstream certifi absolute CA symlink is replaced with the identical pinned
  CA bytes inside pip. urllib, requests and pip keep TLS verification enabled.
  No insecure SSL bypass or package source is configured.
- Upstream tests, bytecode, headers, ensurepip, idlelib and tkinter are omitted;
  no native third-party compilation toolchain, venv bootstrap or GUI is promised.
  Python, pip and dependency notices from both `share/doc` and `share/licenses`
  are copied to APK assets; original archives remain unchanged. Python retains
  PSF-2.0 and bundled component notices, pip MIT, and libraries their own notices
  (including GNU gdbm GPL-3.0). No vendored terminal source was changed.


## 2026-11-22: bundled agents stage 1 (0.6.0)

International builds restore the original, hash-pinned Codex 0.170.0 and helper
from the two original `.deb` archives now retained as source-controlled build
inputs alongside the 37 terminal archives. No package bytes or locks changed.
The helper-name rewrite, equal-length ELF edits and NDK-built supervisor below
apply again. Existing upstream notices and source recipe attribution are retained.
No vendored Termux terminal component source was modified.

`--distribution international` (default) selects all packages; `domestic` selects
terminal packages before verification/extraction/license copying. Each produces a
separate `runtime/generated/<distribution>/{jniLibs,assets}` tree with a tagged
manifest. Gradle uses `-PtermoveDistribution=domestic` to switch and rejects a
mismatched ABI/distribution or agent binaries in a domestic payload. Domestic
builds omit Codex, its helper and supervisor and all Codex-specific UI entry points.

The restored runtime uses the old private `home/.codex` for shared CLI/app-server
auth. International first launch creates that directory; domestic preparation
never creates or deletes it. Only obsolete Termove-owned executable symlinks are
removed when changing distributions. User files and auth are retained.

The shell integration adds an exported `codex` function for bare interactive
launches, with private per-terminal request/reply files carrying cwd and interface
choice. Flags retain normal CLI behavior; explicit `--termove-chat` and
`--termove-terminal` override preferences. No external service or executable is
downloaded at runtime. App-server conversations have independent supervisors;
command suggestions use an ephemeral thread without execution environments/tools.

The 0.5.0 section below records the previous implementation, not the current
international distribution.

## 2026-11-22: AI terminal stage 1 (0.5.0)

The current APK selects Bash, Git, ripgrep, curl, HTTPS transport, certificates,
terminfo and shared-library dependencies from the same pinned upstream inputs.
`terminal_packages()` excludes the Codex package **before verification/extraction
and license copying**. Codex, code-mode helper and Termove's process supervisor
are no longer packaged or invoked. The generated package lock lists only selected
packages; the original locks, archives and source records stay unchanged as
historical provenance. This preserves the previous offline-build work.

ELF SONAME/NEEDED and RUNPATH adaptations below still apply to terminal binaries.
The Codex helper-name rewrite and supervisor compilation have been removed from
the preparation script. `CODEX_HOME` is no longer injected into terminal sessions.
On upgrade only symlinks to Termove's former Codex/helper libraries are removed;
user home, custom `.termoverc`, imported files and old `.codex` data are retained.
The generated manifest version is `terminal-0.5.0`. Gradle rejects stale generated
Codex/helper/supervisor binaries. No vendored terminal-component source was changed.

The following record describes the original 0.3/0.4 runtime and its attribution;
Codex-specific transformations/licensing are historical, not current APK contents.

Termove 0.3.0 embeds Android-native programs in its APK. It does not install, start,
or communicate with the Termux application. The programs run as Termove's own UID,
with the same private home directory as the terminal.

## Binary sources and reproducibility

The public Termux package repository supplies Android/Bionic builds of Codex
0.170.0, its code-mode helper, Bash, Git, ripgrep, curl and their shared libraries.
This reuse retains the upstream licenses; it is not a claim that Termove authored
these programs. Exact package versions, URLs and SHA-256 values are recorded in
`packages.lock.json` (ARM64) and `packages-x86_64.lock.json` (CI emulator).

`sources.json` links to source recipes and patches pinned to termux-packages commit
`15e04b447d07a1f82bd824797490cebc88837850`, plus the Codex source archive and hash.
The curl executable is a subpackage of libcurl. libc++ is the Android NDK r30
runtime supplied by that package; our small supervisor is built with NDK 28.2.
The recipes identify upstream source archives, checksums, configuration and patches.

Run `python3 tools/prepare-runtime.py --ndk <NDK 28.2 directory>` from the Android
root before Gradle. Since 2026-11-21, the script reads original packages from
`third-party/runtime-packages`, verifies all inputs against the unchanged locks,
extracts regular files into ignored cache without executing package scripts, and
generates ignored `runtime/generated/{jniLibs,assets}`. No network or prior cache
is needed for this step. `--offline` is retained as a compatibility flag. The 39
original upstream dependency archives (216,548,432 bytes, both ABIs) were recovered
from the existing download cache, each matching its already-recorded SHA-256.
They are now versioned build inputs, not generated Termove outputs. No versions,
original URLs, checksums, binary transformations or package bytes changed. This
avoids relying on upstream retaining old packages in its rolling repository.
See the [snapshot record](../third-party/runtime-packages/README.md).
For the x86_64 CI emulator use `--abi x86_64`, then Gradle `-PtermoveAbi=x86_64`.
Each preparation produces one ABI; ARM64 is the default distributed debug build.

## Local adaptations

- ELF executables are packaged as `libtermove_*.so` and extracted by Android's
  package installer into `nativeLibraryDir`. App-writable directories contain
  command symlinks and data, never copied executable payloads. targetSdk stays 35.
- Versioned ELF SONAME/NEEDED strings such as `libssl.so.3` become equal-length
  APK-compatible names such as `libssl_3.so`. All selected native files receive
  the same replacements, including references in ELF version tables.
- The exact Termux library RUNPATH becomes `$ORIGIN` with NUL padding. Runtime
  `LD_LIBRARY_PATH` also points to Termove's installed native library directory.
- Codex's fixed 20-byte helper name `codex-code-mode-host` becomes the equal-length
  `libtermove_helper.so`, so it finds the packaged helper beside its own binary.
  No Rust string offsets or code lengths change. Other embedded upstream strings
  may still mention Termux; this is not a source rebuild for a different prefix.
- Environment variables relocate HOME, CODEX_HOME, PATH, certificates, Git
  exec/template directories and terminfo to Termove. Git's native HTTPS transport
  is included. Unselected scripted Git porcelain and an SSH client are not bundled.
- `supervisor.c` is Termove-authored GPL-3.0-only code. It creates a process group
  for app-server, forwards termination and acts as a Linux child subreaper. On
  shutdown it kills/reaps adopted descendants, including shells that created a
  separate session; original-group termination alone did not stop those commands
  in the stage-1 real-model interruption test. This scans only parent IDs in
  `/proc/*/stat` and signals this supervisor's own direct/adopted children.
  It does not elevate privileges. The panel uses private stdio pipes, not TCP.

The package preparation logic is the complete binary transformation recipe. Both
ARM64 and x86_64 generated ELF dependency closures were checked locally; all
non-system NEEDED entries resolve to packaged libraries. Only ARM64 was run on
a device in this session.
Generated Termove binaries, extracted caches, credentials and device outputs are
not committed. Only the original, hash-verified third-party dependency archives
are vendored alongside their existing source and license records.
Keep the source recipes and exact corresponding upstream sources available when
distributing binaries under their respective copyleft licenses. A public release
must also supply the corresponding-source distribution, not just this debug APK.

## Licensing

- Termove integration/supervisor and Bash/readline: GPL-3.0 (Termove: GPL-3.0-only).
- Git: GPL-2.0; libiconv libraries: LGPL-2.1 (upstream package also includes GPL parts).
- Codex: upstream Apache-2.0/MIT notices; ripgrep: MIT/Unlicense.
- OpenSSL: Apache-2.0; LLVM libc++: upstream LLVM/NCSA notices and exceptions.
- CA certificate bundle: MPL-2.0. Remaining libraries retain their package notices.

Additional complete texts are in `licenses/`. The preparation script also copies
the licenses/copyright notices supplied by each selected package into APK assets.
Terminal rendering code has its own [provenance](../third-party/termux/PROVENANCE.md).

## Limits

This is a bounded bundled toolchain, not the whole Termux package ecosystem.
Native programs cannot simply be downloaded into app-writable home and executed
on targetSdk 35. Run text scripts via `bash script.sh` / `sh script.sh`. Additional
native tools require packaging and validation. Model inference still needs a
network connection. Android's per-app UID boundary remains; reliable isolation
between an agent and other files inside that same UID is not established.


## Optional package environment (0.8.0, 2026-11-29)

- Added Termove-authored GPL-3.0-only `package-exec.c` and `_termove_pkg.py`. No Termux terminal component source was changed by this feature. The execution adapter interposes libc exec/spawn and `/proc/self/exe` lookup to route app-private ELF via Android linker64 and interpret shebang scripts. It is compatibility code, not a sandbox.
- Optional packages are downloaded at user request, not bundled into the APK. `runtime/packages/{aarch64,x86_64}.json` records exact upstream versions, SHA-256, compressed/unpacked sizes, dependencies and homepages. Catalogs originate from the Termux main indexes fetched on 2026-11-29 over TUNA HTTPS. Maintainers regenerate with `tools/lock-optional-packages.py INDEX.gz --abi ARCH`, review the catalog and rerun device tests before delivery.
- Primary source: `https://mirrors.tuna.tsinghua.edu.cn/termux/apt/termux-main/`; fallback: `https://mirrors.ustc.edu.cn/termux/termux-main/`. Both mirror upstream Termux packages (`https://github.com/termux/termux-packages`). npm’s default registry is `https://registry.npmmirror.com`; npm's own package metadata/integrity verification is retained.
- Curated roots: Node.js 26.14.0 + npm 12.2.3, ffmpeg 9.1-2, OpenSSH 10.6p2, zip 3.0-7, unzip 6.0-11, NumPy 2.5.5; 99 optional packages including dependencies per ABI. Bundled dependencies remain APK-owned. Package copyright/license files under `share` remain in the installed generation. Original third-party license obligations continue to apply; publishing redistributed binaries requires corresponding sources where required.
- Local adaptation at install time: equal-length `/data/data/com.termux/files/usr` → `/data/data/dev.termove.mobile/p` relocation, the same versioned-library name map as the bundled runtime, safe relative symlinks, upstream Shell path mapping, built-in interpreter links refreshed after APK replacement, and SSH home config relocation. Headers/static archives and sshd/ssh-agent/sftp-server entrypoints are omitted; maintainer scripts are not run. No automatic service startup. NumPy loads into bundled Python 3.14 via PYTHONPATH.
- APK includes only the catalog, adapter and Python manager. No SDK paths, downloaded package archives, test keys, server output or credentials are source inputs.

### Cross-device SSH prerequisite fix (2026-12-06)

The pinned `resolv-conf 1.3` per-architecture archives were removed upstream and caused first-time `pkg install ssh` to fail with HTTP 404. Only that catalog entry was updated in both ABIs to architecture-independent `resolv-conf 1.3-1`, from the [official Termux main index](https://packages.termux.dev/apt/termux-main/dists/stable/main/binary-aarch64/Packages.gz). The 1,012-byte archive was downloaded over HTTPS and checked against index SHA-256 `0305ab0dfde3fdc5adafb673f4b920d20f4532a19cbfa9981429e2428601e974`. Existing hash/size validation and domestic mirrors remain enabled. No downloaded archive or Termux terminal source change is included.

On 2026-12-06, a clean install encountered mirror 404s. Both catalogs were regenerated with `tools/lock-optional-packages.py` from the official Termux main Packages.gz indexes. Pins changed for nodejs, ffmpeg, game-music-emu, libbluray, glslang, vulkan-loader-generic and libopenblas. Archives continue to be verified by size and SHA-256. The installer omits platform forwarders from libandroid-stub when the real library exists in /system/lib64; loading the forwarder instead broke Android’s versioned binder dependency in ffmpeg on API 35.

The APK bundles the session-only helper for macOS and Linux, built from [the shared session host](../../../protocols/sessionhost) for arm64 and amd64 with CGO disabled. Dependency versions and hashes are in its Go module. The Go runtime and linked libraries’ notices are included in `licenses/Session-helper-licenses.txt`.
