#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-"$HOME/Library/Android/sdk"}}
api=${ANDROID_PLATFORM:-android-35}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/classes" "$root/android/libs"
javac --release 8 -classpath "$sdk/platforms/$api/android.jar" -encoding UTF-8 \
    -d "$tmp/classes" "$root/android/java/cc/zsakvo/haiku/HaikuPlaybackService.java"
jar cf "$tmp/haiku-media.jar" -C "$tmp/classes" .
mv "$tmp/haiku-media.jar" "$root/android/libs/haiku-media.jar"
