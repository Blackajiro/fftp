# Security policy

FFTP handles credentials and remote server access. Treat every change to authentication, SSH/SFTP integration, Keychain, IPC, updater, or release packaging as security-sensitive.

## Alpha scope

Version 0.1.0 is an alpha, not a production security release. It is not signed or notarized and has no automatic updater. Test only with accounts, hosts, and data you can safely expose to pre-release software. Do not use it as the sole path to production systems or irreplaceable files.

## Non-reinvention policy

- Never implement SSH/SFTP framing, cryptography, hashing, fingerprints, key parsing, `known_hosts`, terminal emulation, or credential storage in FFTP.
- Never copy or locally fork a dependency. Fixes go upstream.
- `unsafe` is forbidden in FFTP Rust with `#![forbid(unsafe_code)]`.
- If a mature library cannot provide a sensitive feature, defer it.
- Never log command arguments, secrets, keyboard-interactive answers, or terminal contents.

Unknown hosts require explicit fingerprint confirmation. Changed or conflicting host keys are always blocked. Passwords and passphrases use Apple Keychain by default. A user can explicitly choose local storage after a warning; those credentials are isolated from profile export/import and must be treated as unencrypted application data.

## Dependency gate

Every dependency needs a decision in [docs/dependencies.md](docs/dependencies.md), a compatible license, a lockfile entry, active maintenance, and no open high/critical advisory. CI runs npm and Rust audits, Clippy, tests, license/source checks, and SBOM generation. High or critical issues in SSH, SFTP, cryptography, Keychain, Tauri, or updater code block a release.

## Reporting

Do not open a public issue for a suspected vulnerability. Until a dedicated private reporting address is published, do not distribute credentials, private keys, terminal contents, production hostnames, customer data, or exploit details through this repository. If no private maintainer channel is available, defer disclosure rather than publishing sensitive material.

## Production-release gate

An alpha build must not be presented as production-ready until it has signed and notarized distribution, a private vulnerability-reporting channel, reviewed update delivery, and successful integration, adversarial, accessibility, performance, dependency, and OpenSSH Docker checks.
