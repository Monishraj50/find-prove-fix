#!/bin/sh
# Makes reader.dex, the small program that reads the screen of the phone. Usage: ANDROID_JAR=/path/android.jar sh build.sh
set -e
cd "$(dirname "$0")"; work=$(mktemp -d); dex=$(command -v dx || command -v dalvik-exchange)
javac -nowarn --release 8 -cp "$ANDROID_JAR" -d "$work" Reader.java
"$dex" --dex --min-sdk-version=24 --output="$PWD/reader.dex" "$work"
rm -r "$work"; ls -l reader.dex
