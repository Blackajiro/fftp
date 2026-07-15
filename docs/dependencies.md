# Dependency decisions

Every direct runtime dependency must solve a current v1 requirement. Versions are resolved and pinned by `Cargo.lock` and `pnpm-lock.yaml`.

| Dependency | Problem delegated | Alternatives considered | Maintenance/license note |
|---|---|---|---|
| Tauri 2 + official dialog/store plugins | macOS WebView shell, typed IPC, native dialogs, non-secret profile persistence | Electron was heavier; custom AppKit would duplicate system integration | Official active project; MIT/Apache-2.0 |
| `libssh-rs` + official libssh 0.12.x | SSHv2, SFTP, auth, OpenSSH config resolution, fingerprints, known-hosts, PTY | `ssh2-rs` lacks parts of the required workflow; pure application implementation is prohibited | Active bindings and upstream C library; LGPL-2.1 for libssh, MIT for binding; no `vendored` feature |
| OpenSSL through libssh | cryptographic backend | Direct crypto calls are prohibited | Mature upstream; FFTP never calls primitives |
| xterm.js addons | terminal emulation, fit, links | custom terminal rendering is prohibited | Active xterm project; MIT |
| `keyring` | Apple Keychain access | files or a custom Security.framework wrapper are prohibited | Active; MIT/Apache-2.0 |
| `secrecy` + `zeroize` | bounded secret exposure and memory clearing | raw long-lived strings | Widely used Rust crates; MIT/Apache-2.0 |
| `ssh2-config` | enumerate exact aliases for the import screen only | hand-written parser is prohibited | Maintained; MIT. libssh remains authoritative for connection resolution |
| React Aria | accessible interactive controls | custom keyboard/focus behavior | Active Adobe project; Apache-2.0 |
| TanStack Table/Virtual | large directory rendering | bespoke virtualization | Active; MIT. Included for the 10,000-row browser milestone |
| Zod | quick-address validation | hand-written parsing | Active; MIT. React Hook Form is deferred until the advanced profile form exists |
| `url` / browser URL | quick-address parsing | hand-written SSH URL parser | Mature; MIT/Apache-2.0 |
| `base64` | opaque remote path tokens | custom codec | Mature; MIT/Apache-2.0 |
| `tempfile` | atomic local download staging | custom temporary-name logic | Mature; MIT/Apache-2.0 |
| `shell-escape` | quote paths for “open folder in terminal” | manual quoting is prohibited | Small, established crate; MIT/Apache-2.0 |

Finder drag-out uses the direct `drag` crate because files are already local; no Tauri drag plugin is required. Drag-in uses Tauri's built-in WebView event.

`ssh2-config` has a build-only transitive dependency on `git2`. Cargo audit currently reports advisories for that dependency; it is not shipped in the macOS application and is constrained to build time, but it remains an explicit release-review item until upstream publishes a compatible fix.
