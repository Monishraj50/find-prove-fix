#!/bin/sh
# Builds the test apps as APK and App Bundle. Usage: ANDROID_JAR=/path/android.jar sh build.sh
set -e
cd "$(dirname "$0")"; here=$PWD; work=$(mktemp -d); dex=$(command -v dx || command -v dalvik-exchange)
for app in bad good shop; do
  w=$work/$app; mkdir -p "$w/classes" "$w/lib/arm64-v8a" "$w/aab/base/manifest" "$w/aab/base/dex"
  javac -nowarn --release 8 -cp "$ANDROID_JAR" -d "$w/classes" $(find "$app/src" -name '*.java') 2>/dev/null
  "$dex" --dex --min-sdk-version=26 --output="$w/classes.dex" "$w/classes" 2>/dev/null
  if [ $app = bad ]; then page=4096 flags="-g -Wl,-z,execstack -Wl,-z,norelro"; else page=16384 flags="-fstack-protector-all -Wl,-s -Wl,-z,relro -Wl,-z,now"; fi
  [ ! -d "$app/native" ] || clang -target aarch64-linux-gnu -shared -fPIC -nostdlib -fuse-ld=lld -O1 $flags -Wl,-z,max-page-size=$page -Wl,--unresolved-symbols=ignore-all -o "$w/lib/arm64-v8a/libcount.so" "$app/native/count.c"
  aapt2 compile --dir "$app/res" -o "$w/res.zip"
  assets=""; [ ! -d "$app/assets" ] || assets="-A $app/assets"
  aapt2 link -o "$w/raw.apk" -I "$ANDROID_JAR" --manifest "$app/AndroidManifest.xml" $assets "$w/res.zip"
  aapt2 convert --output-format proto -o "$w/proto.apk" "$w/raw.apk"
  (cd "$w" && zip -q raw.apk classes.dex && { [ ! -f lib/arm64-v8a/libcount.so ] || zip -q raw.apk lib/arm64-v8a/libcount.so; })
  if [ $app = bad ]; then cp "$w/raw.apk" "$w/aligned.apk"; name="CN=Android Debug,O=Android,C=US" size=1024 days=3000; else zipalign -f 4 "$w/raw.apk" "$w/aligned.apk"; name="CN=Good Demo" size=3072 days=12000; fi
  keytool -genkeypair -keystore "$w/k.jks" -storepass android -alias a -keyalg RSA -keysize $size -validity $days -dname "$name" 2>/dev/null
  apksigner sign --ks "$w/k.jks" --ks-pass pass:android --min-sdk-version 26 --out "$here/$app.apk" "$w/aligned.apk" 2>/dev/null
  [ $app != shop ] || continue
  # An App Bundle keeps the same parts in other places, with the manifest and resources in protobuf form.
  (cd "$w/aab" && unzip -q ../proto.apk && mv AndroidManifest.xml base/manifest/ && mv resources.pb res base/ && { [ ! -d assets ] || mv assets base/; } && cp ../classes.dex base/dex/ && cp -r ../lib base/ && printf '\n\a\022\0051.17.0' > BundleConfig.pb && rm -f "$here/$app.aab" && zip -q -r "$here/$app.aab" BundleConfig.pb base)
done
rm -r "$work"; ls -l "$here"/*.apk "$here"/*.aab
