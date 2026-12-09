# Terminal component provenance

Source: https://github.com/termux/termux-app

Pinned commit: `8629e632fcb95da272221be327db653fb24befe9`.

Imported paths: `terminal-emulator/src` and `terminal-view/src`, including upstream tests. The Gradle wrapper launcher and JAR also originate from this checkout; the distribution is pinned separately.

Upstream repository licensing is described in `UPSTREAM-LICENSE.md`: GPL-3.0-only with Apache-2.0 portions. This Android distribution retains those notices and includes GPL-3.0-only and Apache-2.0 license texts. It does not change the desktop application's Apache-2.0 license. Termove-authored Android code is provided under GPL-3.0-only.

Local integration changes:

- Independent Gradle Kotlin build definitions, SDK 36, min SDK 26, NDK 28.2.
- Minimal library manifests without deprecated package attributes.
- User-initiated selection copies directly to the clipboard, independently of the disabled OSC 52 callback; selection paste is routed through the host's preview dialog.
- No Termux application, bootstrap, package manager or termux-shared code is included.
- Before reporting a child exit, wait up to one second for the PTY reader to drain
  final output. This fixes a waitpid/reader race that dropped fast-exit Bash output;
  the bound prevents background descendants retaining the PTY from hanging cleanup.

- Forward private OSC 777 shell notifications through optional callbacks. Termove
  validates each session nonce and uses prompt epochs to invalidate command drafts.
- Expose `tcgetpgrp` through JNI so Termove can reject AI command submission while a
  foreground program, rather than the original interactive Bash, owns the PTY.

Version 0.3.0 separately packages selected Android-native CLI programs built by
the Termux package project. Their binary transformations, dependencies and licenses
are recorded in [runtime provenance](../../runtime/PROVENANCE.md). This does not
add a dependency on the Termux application or change the vendored terminal source.

Keep this document updated when modifying upstream source.

- Read the live `/proc/<pid>/cwd` symlink with `Os.readlink`; Java canonical-path
  caching must not report an old shell directory after `cd`.

- The Termove rename updates branding in the local OSC comments and clipboard label. The existing Termux license headers, JNI API and upstream attribution are retained.
