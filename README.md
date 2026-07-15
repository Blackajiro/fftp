# FFTP — 0.1.0 alpha

FFTP is a macOS-first SSH and SFTP client focused on speed, clarity, and a small attack surface. It is free software under `GPL-3.0-or-later` and contains no telemetry or account system.

This is an alpha release for testing. It is not security-audited, signed, notarized, or equipped with automatic updates. Use a non-production account and disposable test data; keep an independent backup of anything important.

## What is included

- quick `user@host`, `user@host:port`, and `ssh://…` connections;
- import and recent profiles from `~/.ssh/config`;
- libssh-backed known-host verification, SSH agent, keys, passwords, key passphrases, and keyboard-interactive authentication;
- split SFTP browser and xterm.js terminal;
- listing, navigation, upload, download, new folder, rename, and confirmed deletion;
- Finder drag-in uploads, a three-worker transfer limit, temporary files, and final rename;
- Apple Keychain by default, with an explicitly-confirmed unencrypted local fallback.

Profiles and groups can be exported, but credentials are never included. The local credential fallback is unencrypted application data; use Keychain unless you explicitly accept that trade-off.

## Alpha testing

- macOS 13 or newer is required.
- Build from source with the steps below unless a maintainer has supplied a build directly. Do not treat an unsigned build as a production release.
- Confirm the SSH host fingerprint before connecting. A changed or conflicting key must be investigated, not accepted.
- Report ordinary bugs with reproducible steps, macOS version, and sanitized logs. Never include passwords, private keys, hostnames, terminal output, or customer data.

Security reports follow [SECURITY.md](SECURITY.md).

## Architecture rule

FFTP implements UI and workflow orchestration only. SSH, SFTP, cryptography, fingerprints, OpenSSH config resolution, known-hosts, PTY, terminal emulation, credential storage, dialogs, and persistent storage are delegated to maintained upstream libraries. FFTP Rust forbids `unsafe`; native code remains inside upstream bindings.

## Local development

You need:

- macOS 13 or newer;
- [Xcode Command Line Tools](https://developer.apple.com/xcode/resources/);
- [Homebrew](https://brew.sh/);
- Node.js 22 or newer;
- Rust 1.88 or newer.

Check Node and Rust first:

```sh
node --version
rustc --version
```

Install libssh and enable the pnpm version used by this project:

```sh
brew install libssh
corepack enable
corepack prepare pnpm@11.7.0 --activate
pnpm --version
```

Then, from this repository:

```sh
pnpm install
pnpm tauri dev
```

If `node`, `rustc`, `brew`, or `corepack` is not found, install the corresponding prerequisite above before continuing. You do not need to install pnpm through Homebrew or npm: Corepack supplies the version declared in `package.json`.

## Checks

Run all local checks with:

```sh
pnpm check
```

Run the disposable OpenSSH integration fixture (Docker required) with `pnpm test:integration`.

## Reproducible and CI builds

The simple local setup uses Homebrew's libssh package. CI additionally uses CMake, pkg-config, and OpenSSL to build the approved libssh 0.12.x source archive after verifying its SHA-256 checksum. If the primary libssh host is unreachable, CI falls back to Debian's byte-identical source archive; the same checksum is required.

The lockfiles are committed. Do not enable the `vendored` feature of `libssh-rs`: it contains an old libssh snapshot. To reproduce the pinned native build locally, run `scripts/build-libssh.sh`; this advanced path requires CMake, pkg-config, and OpenSSL.

## Alpha status and release criteria

The current alpha is intended to validate the connection, terminal, file-transfer, and profile-management workflow. Before a production release, FFTP needs signed and notarized distribution, a private security-reporting channel, updater design and review, accessibility and performance validation, adversarial testing, and the OpenSSH Docker integration gate documented in [SECURITY.md](SECURITY.md).
