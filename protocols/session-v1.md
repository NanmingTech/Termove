# SSH session protocol v1

Both clients use the same SSH account on the machine running the task. SSH verifies the host and account; ProxyJump changes reachability only. No credential, session registry or task is synchronized through Termove servers.

## Entry points

The host must run a compatible `wsh` (desktop 0.14.17 or newer). The normal installed path is `~/.termove/bin/wsh`. A desktop SSH connection installs/updates this helper using the existing consent and version checks. On reconnect, the helper moves v1 records and user-owned socket directories before listing sessions. Android can upload the matching session-only helper from the APK to an earlier macOS or Linux installation over the verified SSH connection (arm64/x86_64). Local desktop startup installs the local helper. Development desktops may use `~/.termove-dev/bin/wsh`; configure the remote shell PATH accordingly when testing a development build.

```sh
wsh session --protocol 1 list
wsh session --protocol 1 new --name work --cwd /absolute/project/path
wsh session --protocol 1 attach UUID --takeover --device phone
wsh session --protocol 1 history UUID
wsh session --protocol 1 menu
```

`list` returns a JSON array; `new` returns one object. Fields: `version`, `id` (canonical UUID), `name`, `created` (Unix milliseconds), `claimed`, `running`, `rows`, `cols`, and optional `device`. Neither response includes an authorization secret. `claimed` means the original desktop transport has been permanently fenced. An empty `device` after claim means there is no attached controller.

`attach` and `menu` require a PTY (`ssh -t`). `attach --takeover` explicitly replaces the controller; clients must not retry it automatically after losing control. Ctrl+] followed by d detaches. The menu supports a session number, `n` (create), `h NUMBER` (history), `k NUMBER` (confirm and end), `r` (refresh), and `q` (disconnect). Closing the SSH channel detaches; only explicit end or shell exit terminates the task. The host must remain awake and running.

Android stores connection descriptions and identity file paths privately, invokes OpenSSH with a private generated config, and opens `menu`. It does not parse a native session list in this version. Desktop lists and creates sessions through `SessionList` / `SessionCreate` RPCs, then opens the same CLI attachment in a terminal block. Blocks execute once, never automatically take over on application restart.

## Host ownership

Both clients use the [session host and CLI](sessionhost). The [desktop job manager](../apps/desktop/pkg/jobmanager) also exposes existing PTYs through this protocol. Each job manager independently owns its PTY, terminal emulator and socket. Registry records are stored in `~/.termove/sessions-v1` (0700), each with a random 256-bit secret in a 0600 file. Sockets live in `/tmp/termove-sessions-UID` (0700); socket mode is 0600. The helper verifies ownership, mode and file type, rejects record symlinks, then authenticates locally. No listener is exposed on a TCP port beyond the user's SSH service.

The local socket uses newline-delimited JSON. The first request contains `version`, `auth`, and `op` (`info`, `history`, `attach`, or legacy-only termination). A successful attach replies with `type: attached`, `info`, a fresh `lease` and a complete ANSI screen frame in `data`. Subsequent requests contain the exact lease, monotonically increasing `seq` starting at 1, and `op`: `input` (base64 `data` bytes), `resize` (`rows`, `cols`), `detach`, or `terminate`. Ownership and operations are checked under the same lock. A new controller invalidates the old lease, closes its socket, and permanently denies original-desktop mutations and cleanup. This socket protocol is internal to the host; clients use the SSH CLI entry points above.

The host interprets terminal output and sends complete, coalesced screen frames. Incoming terminal queries are answered by the host after takeover; keyboard/mouse/paste modes are reflected in the viewer. The current alternate screen, colors, cursor and Unicode output survive a handoff. The shell and child processes stay on the original host. History is plain text available through `history` or the menu; the attached viewer uses an alternate screen, rather than accumulating every repaint as local scrollback. Images and proprietary terminal graphics are not replayed by this version.

## Pairing and scoped guests

A public pairing link uses `termove://session/v1?host=HOST&user=USER&port=22`. Optional fields are `id` for a specific session UUID, `platform=windows`, and `jumpHost`, `jumpUser`, `jumpPort` for one SSH jump. Clients validate all fields, preview the destination, and authenticate independently.

The desktop and Android encrypted host archive uses a JSON envelope with `format: termove-hosts-v1` and standard base64 `salt`, `iv`, `data`. Derive the 256-bit key using PBKDF2-HMAC-SHA256, 600,000 iterations, a random 16-byte salt and the NFC passphrase encoded as UTF-8. AES-256-GCM uses a random 12-byte IV and a 16-byte tag appended to the ciphertext. The plaintext is a UTF-8 JSON array of up to 100 selected public host records, each with `name`, `group` and a validated pairing `link`. User keys and existing trust decisions stay on each device.

The authenticated owner can issue a `team` request on a specific session socket. An invitation opens a browser endpoint on that host's IPv4 loopback interface. Remote guests connect using a private SSH tunnel from an independently authorized guest SSH account. The invite ID permits enrollment only. A pending browser must present its session-specific HTTP-only cookie and obtain explicit owner approval against its verification code before receiving the screen. Only the current approved controller may submit a command. Expiry or revocation invalidates guest cookies and stops further reads and inputs. Granting shell input confers the host shell account’s command privileges.

## Limits and lifecycle

- Up to 64 live/recently-ended sessions per host account, with an interprocess registration lock; 8 local socket clients per session.
- Maximum terminal dimensions 320 × 160, recent history 1,000 lines. No unbounded output log is written by the new host protocol.
- Input requests at most 32 KiB; framed responses at most 4 MiB at the client. Output coalesces at most 20 frames/second with a single pending frame; slow writes time out in 5 seconds. PTY input writes time out in 2 seconds so stalled programs cannot indefinitely block ownership changes.
- Finished sessions remain discoverable for 10 minutes, then the host exits and removes its records/socket. A later list cleans stale crashed-host records after a startup grace period. Running tasks have no inactivity expiry.
- Version mismatches fail with an upgrade message. Jobs already running in an older helper remain on their existing protocol and original client; they are not killed or converted. Create new persistent sessions after upgrading to use cross-device takeover.

Accounts on different hosts are independent. Capacity and availability depend on each user’s host. Same-account SSH access carries owner privileges. Use a scoped guest invitation and a separate SSH identity for session-level access.

## Owner source control

Desktop local and SSH routes, the Android runtime and the enrolled device relay use the same Git operations. An owner can send a JSON request to `session git [session-id]` on stdin. With a session ID, the authenticated session socket handles the request in the host process. Omitting `cwd` follows the shell directory. An explicit directory selects a different project on that host.

Enrolled devices POST the request to `/v1/sessions/{id}/git` with their device bearer credential. A write requires an explicit confirmation from the client. A response contains `data` on success or a short localizable `error` code. Preview requests leave the terminal controller and its lease in place. GitHub personal access tokens travel only during authorized operations, over the existing personal connection. Each mobile device stores its token separately for the selected host and can erase it offline.
