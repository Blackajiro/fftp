#!/bin/sh
set -eu

version=0.12.0
sha256=1a6af424d8327e5eedef4e5fe7f5b924226dd617ac9f3de80f217d82a36a7121
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
prefix=${FFTP_NATIVE_PREFIX:-"$root/.native/libssh"}
archive="$root/.native/libssh-$version.tar.xz"
source="$root/.native/libssh-$version"

mkdir -p "$root/.native"
if [ ! -f "$archive" ]; then
  temporary_archive="$archive.tmp"
  download() {
    curl --fail --location --proto '=https' --tlsv1.2 \
      --connect-timeout 20 --max-time 60 --retry 2 --retry-all-errors --retry-delay 2 \
      "$1" --output "$temporary_archive"
  }
  if ! download "https://www.libssh.org/files/0.12/libssh-$version.tar.xz"; then
    rm -f "$temporary_archive"
    download "https://deb.debian.org/debian/pool/main/libs/libssh/libssh_${version}.orig.tar.xz"
  fi
  mv "$temporary_archive" "$archive"
fi
printf '%s  %s\n' "$sha256" "$archive" | shasum -a 256 -c -

if [ ! -d "$source" ]; then
  tar -xf "$archive" -C "$root/.native"
fi

cmake -S "$source" -B "$source/build-fftp" \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_INSTALL_PREFIX="$prefix" \
  -DBUILD_SHARED_LIBS=OFF \
  -DWITH_EXAMPLES=OFF \
  -DUNIT_TESTING=OFF \
  -DWITH_GCRYPT=OFF \
  -DWITH_MBEDTLS=OFF \
  -DWITH_GSSAPI=OFF \
  -DWITH_ZLIB=OFF
cmake --build "$source/build-fftp" --parallel
cmake --install "$source/build-fftp"
printf 'libssh %s installed in %s\n' "$version" "$prefix"
