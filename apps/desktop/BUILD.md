# Building Termove

These instructions are for setting up dependencies and building Termove from source on macOS, Linux, and Windows.

For development and acceptance, run `python3 scripts/local-checks.py` from the repository root on the Mac mini. See the [local checks](../../README.md#mac-mini-本地检查) for development prerequisites and the [local release guide](RELEASES.md) for packaging, signing and installation checks.

## Prerequisites

### OS-specific dependencies

See [Minimum requirements](README.md#minimum-requirements) to learn whether your OS is supported.

#### macOS

macOS does not have any platform-specific dependencies.

#### Linux

You must have `zip` installed. We also require the [Zig](https://ziglang.org/) compiler for statically linking CGO.

Debian/Ubuntu:

```sh
sudo apt install zip snapd
sudo snap install zig --classic --beta
```

Fedora/RHEL:

```sh
sudo dnf install zip zig
```

Arch:

```sh
sudo pacman -S zip zig
```

##### For packaging

For packaging, the following additional packages are required:

- `fpm` &mdash; If you're on x64 you can skip this. If you're on ARM64, install fpm via [Gem](https://rubygems.org/gems/fpm)
- `rpm` &mdash; If you're not on Fedora, install RPM via your package manager.
- `snapd` &mdash; If your distro doesn't already include it, [install `snapd`](https://snapcraft.io/docs/installing-snapd)
- `lxd` &mdash; [Installation instructions](https://canonical.com/lxd/install)
- `snapcraft` &mdash; Run `sudo snap install snapcraft --classic --channel=8.x/stable`
- `libarchive-tools` &mdash; Install via your package manager
- `binutils` &mdash; Install via your package manager
- `libopenjp2-tools` &mdash; Install via your package manager
- `squashfs-tools` &mdash; Install via your package manager

#### Windows

You will need the [Zig](https://ziglang.org/) compiler for statically linking CGO.

You can find installation instructions for Zig on Windows [here](https://ziglang.org/learn/getting-started/#managers).

Packaging also requires Python 3 for the desktop license archive. On Windows,
ensure `python --version` resolves to an installed interpreter, rather than the
Microsoft Store execution alias. Other platforms use `python3`.

If electron-builder's legacy `winCodeSign-2.6.0` archive fails to extract
`darwin/10.12/lib/libcrypto.dylib` or `libssl.dylib` because symbolic-link
privileges are unavailable, keep Windows security settings unchanged. From this
directory, extract only the Windows files from the already downloaded archive:

```powershell
$toolCache = Join-Path $env:LOCALAPPDATA 'electron-builder/Cache/winCodeSign'
$toolArchive = Get-ChildItem $toolCache -Filter '*.7z' | Where-Object {
    (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash -eq
        'CDAEC7154DDA7CC31F88D886E2489379A0625A737D610B5AE7F62A12F16743A4'
} | Select-Object -First 1
if (-not $toolArchive) { throw 'Expected downloaded winCodeSign 2.6.0 archive was not found' }
& ./node_modules/7zip-bin/win/x64/7za.exe x $toolArchive.FullName `
    "-o$toolCache/winCodeSign-2.6.0" '-xr!darwin' '-xr!linux' -y
if ($LASTEXITCODE -ne 0) { throw 'Windows tool extraction failed' }
```

This prepares the per-user build cache without changing the tool binaries,
enabling Developer Mode, or requiring administrator privileges. Then rerun
`task package`.

### Task

Download and install Task (to run the build commands): https://taskfile.dev/installation/

Task is a modern equivalent to GNU Make. We use it to coordinate our build steps. You can find our full Task configuration in [Taskfile.yml](Taskfile.yml).

### Go

Download and install Go via your package manager or directly from the website: https://go.dev/doc/install

### NodeJS

Make sure you have a NodeJS 22 LTS installed.

See NodeJS's website for platform-specific instructions: https://nodejs.org/en/download

We now use `npm`, so you can just run an `npm install` to install node dependencies.

## Clone the Repo

```sh
git clone git@github.com:wu-zhonghua/termove.git
```

or

```sh
git clone https://github.com/wu-zhonghua/Termove.git
```

## Enter the desktop application

The repository also contains the Android client. Run desktop commands from this directory:

```sh
cd Termove/apps/desktop
```

From the repository root, `task desktop -- <task-name>` forwards to this directory.

## Install code dependencies

The first time you clone the repo, you'll need to run the following to load the dependencies. If you ever have issues building the app, try running this again:

```sh
task init
```

## Build and Run

All the methods below will install Node and Go dependencies when they run the first time. Run them from `apps/desktop`.

### Development server

Run the following command to build the app and run it via Vite's development server (this enables Hot Module Reloading):

```sh
task dev
```

### Standalone

Run the following command to build the app and run it standalone, without the development server. This will not reload on change:

```sh
task start
```

### Packaged

Run the following command to generate a production build and package it. This lets you install the app locally. All artifacts will be placed in `make/`.

```sh
task package
```

If you're on Linux ARM64, run the following:

```sh
USE_SYSTEM_FPM=1 task package
```

## Debugging

### Frontend logs

You can use the regular Chrome DevTools to debug the frontend application. You can open the DevTools using the keyboard shortcut `Cmd+Option+I` on macOS or `Ctrl+Option+I` on Linux and Windows. Logs will be sent to the Console tab in DevTools.

### Backend logs

Backend logs for the development version of Termove can be found at `~/.termove-dev/termoveapp.log`. Both the NodeJS backend from Electron and the main Go backend will log here.
