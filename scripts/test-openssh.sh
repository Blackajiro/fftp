#!/bin/sh
set -eu

name=fftp-openssh-test
cleanup() { docker rm -f "$name" >/dev/null 2>&1 || true; }
trap cleanup EXIT INT TERM

docker build -t "$name" tests/openssh
docker run -d --rm --name "$name" -p 2222:22 "$name" >/dev/null
FFTP_OPENSSH_TEST=1 cargo test --manifest-path src-tauri/Cargo.toml libssh_spike -- --ignored --nocapture
