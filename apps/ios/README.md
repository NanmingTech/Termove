# Termove for iPhone and iPad

This client connects to a persistent session on a Mac, Windows or Linux host through the host owner's Termove relay. The app requires iOS or iPadOS 16 or later.

## Build on macOS

From `apps/ios`, run the following commands. Then open `Termove.xcodeproj` in Xcode and select an iPhone or iPad simulator.

```sh
npm ci
npm run prepare:assets
open Termove.xcodeproj
```

The terminal loads bundled xterm.js assets. The app uses Apple's Keychain for an optional, device-only credential. You can also connect for one visit.

## Connect

1. On the persistent host, create a session in the desktop Sessions view or run `wsh session new --name Work`.
2. Run `wsh session relay enroll "My iPhone"` on the host. The command prints a device credential once. Grant this credential only to a trusted device you own.
3. Start the relay on your private network with the host's TLS certificate and matching private key. For example, run `wsh session relay serve --listen 10.0.0.8:9443 --cert host-chain.pem --key host-key.pem`. Use a host name that matches the certificate. Alternatively, keep the default loopback listener and forward HTTPS and WebSocket upgrade requests through your own TLS reverse proxy.
4. Enter the HTTPS origin and credential in the app and tap **Connect**. Tap a session to preview its screen. Tap **Take control** and confirm to transfer control. The **Disconnect** button returns to the preview and leaves the process running on the host.
5. Revoke a device with `wsh session relay devices` followed by `wsh session relay revoke DEVICE_ID`. Refreshing the list or typing after revocation requires a valid credential.

A `termove://session/v1` pairing link selects the matching session on a separately authenticated relay. The link carries the SSH host and session ID. You enter the relay address separately. Connection failures appear in the form and terminal so you can distinguish rejected credentials, an offline service, and a lost terminal connection.

A `termove://relay/v1` link can fill in the HTTPS relay address and an optional session ID. Confirm the address before entering the credential issued by that host.

Give each host a name on the connection screen. **Change host** returns to the saved hosts list. The app associates each Keychain item with the relay's scheme, host and port. Choose **Delete saved credential…** to remove the selected host's item while offline. The host owner can revoke a device separately.

On iPad, rotate to landscape to browse the session list beside its preview. After confirming takeover, use the text-size menu to change the font or tap the pencil to prepare text to send. Multiline paste opens the composer so you can review line breaks. Backgrounding the app releases the terminal connection. On your return, review the current controller before reconnecting.

## First release

**Files** shows directories, plain text (including Markdown source) and supported images. **Git** shows working tree and staged differences for the session folder. Both views are read-only. Terminal commands, including AI CLI input, still run with the host account’s privileges.

Tap **Privacy policy** on the sessions screen to read either language offline. Swipe left on a saved host to remove its name, address and credential. For connection problems, expand **Setup and troubleshooting** on the pairing screen.

### Privacy details for this build

- Data collection by the developer or partners through the app: none. Tracking: none. The app includes no telemetry or advertising SDK. It only contacts the relay the user selects. The website and AI services run by the host have separate data flows.
- The app uses private UserDefaults for host settings and terminal font size (`CA92.1` in `PrivacyInfo.xcprivacy`). The optional credential uses `kSecAttrAccessibleWhenUnlockedThisDeviceOnly`. Local network access is for private relays. No Photos or camera permission is required.
- The app and site read [one bilingual policy](../../docs/iphone-privacy.json). Build the website to serve `/iphone-privacy` and `/iphone-privacy-zh`. The app needs no network connection to display either text.

### Unsigned archive

After preparing the terminal assets, run the following in `apps/ios` with an unused output path.

```sh
xcodebuild -project Termove.xcodeproj -scheme Termove -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$ARCHIVE_PATH" \
  CODE_SIGNING_ALLOWED=NO archive
```

The Release target uses team `5D4ACA78H5` and bundle ID `dev.termove.ios`. Check the team with `xcodebuild -project Termove.xcodeproj -scheme Termove -configuration Release -destination 'generic/platform=iOS' -showBuildSettings`. An unsigned archive has no signing identity or signed team metadata. Signing and distribution validation are separate steps.

## Local simulator acceptance

Build the command-line host from `protocols/sessionhost` with `go build -o /tmp/termove-sim-helper ./cmd/termove-session`. From `apps/ios`, run these commands with a disposable, booted simulator UUID. Use the same steps with an iPad simulator to check the tablet layout.

```sh
xcodebuild -project Termove.xcodeproj -scheme Termove \
  -destination "platform=iOS Simulator,id=$SIMULATOR_ID" \
  -derivedDataPath /tmp/termove-ios-build build-for-testing
python3 Tests/run-simulator.py --helper /tmp/termove-sim-helper \
  --xctestrun /tmp/termove-ios-build/Build/Products/Termove_*.xctestrun \
  --simulator "$SIMULATOR_ID"
```

The script starts a private loopback relay, a temporary device credential and a real terminal host. It checks the guide and bilingual policy, login, file preview, staged and unstaged Git differences, confirmed takeover, input, disconnect, manual reconnection and credential deletion, then stops the fixture processes.

Pass `--language en` or `--language zh-Hans` to exercise the same flow in English or Simplified Chinese. Each run checks the chosen language and verifies the output of a command executed on the host.
