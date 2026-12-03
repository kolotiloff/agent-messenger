#!/usr/bin/env bash
set -euo pipefail

[[ $# == 3 && "$1" == /* && "$3" == /* ]] || {
  echo 'Usage: build-vosk-mac.sh ABSOLUTE_WORK_DIRECTORY ARCH ABSOLUTE_APP_PATH' >&2
  exit 1
}
work="$1"
arch="$2"
app="$3"
mkdir -p "$work" "$app/Contents/Frameworks"

# The official macOS wheel provides a universal library. Python is not needed at runtime.
wheel=https://files.pythonhosted.org/packages/44/19/5e8299237bc2005c3d155d3b48adba6fd6484465ad5c970302fc1d37947d/vosk-0.3.44-py3-none-macosx_10_6_universal2.whl
# Pin the upstream C declarations used by the helper. These functions are exported by both wheel slices.
api=https://raw.githubusercontent.com/alphacep/vosk-api/cf2560c9f8a49d3d366b433fdabd78c518231bec
fetch() {
  local url="$1" sha="$2" name="$3"
  if [[ ! -f "$work/$name" ]] || ! (cd "$work" && printf '%s  %s\n' "$sha" "$name" | shasum -a 256 -c --status); then
    curl -fsSL -o "$work/$name" "$url"
    (cd "$work" && printf '%s  %s\n' "$sha" "$name" | shasum -a 256 -c)
  fi
}
fetch "$wheel" 029d0b3d6a5cff874c575b8a5814a4cccfb37608cff52e846c02a8c67a882801 vosk.whl
fetch "$api/src/vosk_api.h" 4c96a346cb233c0dd2f9e84aa0d1e54bad05d738e14545f0f0227a1ee94f4261 vosk_api.h
fetch "$api/COPYING" bb618af833c817ab01c1564bd3ec75ba4b4f9cf30910a4a2168e30a674ee8cc6 Vosk-LICENSE.txt

unzip -p "$work/vosk.whl" vosk/libvosk.dyld > "$work/libvosk-universal.dylib"
library="$app/Contents/Frameworks/libvosk.dylib"
lipo "$work/libvosk-universal.dylib" -thin "$arch" -output "$library"
install_name_tool -id @rpath/libvosk.dylib "$library"
codesign --force --sign - "$library"
cp "$work/Vosk-LICENSE.txt" "$app/Contents/Resources/"
xcrun swiftc -target "$arch-apple-macos15.0" -swift-version 5 -O -parse-as-library \
  -import-objc-header "$work/vosk_api.h" -L "$app/Contents/Frameworks" -lvosk \
  -Xlinker -rpath -Xlinker @executable_path/../Frameworks \
  desktop/macos/VoskTranscriber.swift -o "$app/Contents/MacOS/vosk-transcribe"
codesign --force --sign - "$app/Contents/MacOS/vosk-transcribe"
