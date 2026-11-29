#!/usr/bin/env bash
set -euo pipefail

[[ $# == 3 && "$1" == /* && "$3" == /* ]] || { echo 'Usage: prepare-speech-mac.sh CACHE ARCH EXECUTABLE_DIRECTORY' >&2; exit 1; }
cache="$1"
version=1.13.0
case "$2" in
  arm64) arch=arm64; checksum=ca44fc35df96d4f5bf527a62dc48d6282ba059441d68a1d0f6c7705611012bf5 ;;
  x86_64) arch=x64; checksum=1da91ee96d0cbe38f1dbc85f4dfd336cf41eaf1918f57c139a3f818674906e20 ;;
  *) echo 'Unsupported macOS speech architecture' >&2; exit 1 ;;
esac
release="sherpa-onnx-v$version-osx-$arch-static"
archive="$cache/sherpa-v$version-$arch.tar.bz2"
mkdir -p "$cache"
if [[ ! -f "$archive" ]]; then
  curl --fail --silent --show-error --location --proto '=https' --retry 2 \
    "https://github.com/k2-fsa/sherpa-onnx/releases/download/v$version/$release.tar.bz2" -o "$archive.part"
  mv "$archive.part" "$archive"
fi
[[ "$(shasum -a 256 "$archive" | cut -d ' ' -f 1)" == "$checksum" ]] || { echo 'Speech runtime checksum mismatch' >&2; exit 1; }
tar -xjf "$archive" -C "$3" --strip-components 2 "$release/bin/sherpa-onnx-offline-tts"
