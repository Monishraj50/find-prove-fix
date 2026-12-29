#!/bin/sh
# Builds the test apps as APK and App Bundle. Usage: ANDROID_JAR=/path/android.jar sh build.sh
set -e
cd "$(dirname "$0")"; here=$PWD; work=$(mktemp -d); dex=$(command -v dx || command -v dalvik-exchange)
for name in bad good shop shop-bad; do
  w=$work/$name; mkdir -p "$w/classes" "$w/lib/arm64-v8a" "$w/aab/base/manifest" "$w/aab/base/dex"
  app=$name; if [ $name = shop-bad ]; then app=$w/app; cp -r shop "$app"; cp -r shop-bad/. "$app"; fi # the same app with a few other files
  aapt2 compile --dir "$app/res" -o "$w/res.zip"
  assets=""; [ ! -d "$app/assets" ] || assets="-A $app/assets"
  aapt2 link -o "$w/raw.apk" -I "$ANDROID_JAR" --manifest "$app/AndroidManifest.xml" --java "$w/gen" $assets "$w/res.zip"
  javac -nowarn --release 8 -cp "$ANDROID_JAR" -d "$w/classes" $(find "$app/src" "$w/gen" -name '*.java') 2>/dev/null
  "$dex" --dex --min-sdk-version=26 --output="$w/classes.dex" "$w/classes" 2>/dev/null
  if [ $name = bad ]; then page=4096 flags="-g -Wl,-z,execstack -Wl,-z,norelro"; else page=16384 flags="-fstack-protector-all -Wl,-s -Wl,-z,relro -Wl,-z,now"; fi
  [ ! -d "$app/native" ] || clang -target aarch64-linux-gnu -shared -fPIC -nostdlib -fuse-ld=lld -O1 $flags -Wl,-z,max-page-size=$page -Wl,--unresolved-symbols=ignore-all -o "$w/lib/arm64-v8a/libcount.so" "$app/native/count.c"
  aapt2 convert --output-format proto -o "$w/proto.apk" "$w/raw.apk"
  (cd "$w" && zip -q raw.apk classes.dex && { [ ! -f lib/arm64-v8a/libcount.so ] || zip -q raw.apk lib/arm64-v8a/libcount.so; })
  if [ $name = bad ]; then cp "$w/raw.apk" "$w/aligned.apk"; who="CN=Android Debug,O=Android,C=US" size=1024 days=3000; else zipalign -f 4 "$w/raw.apk" "$w/aligned.apk"; who="CN=Good Demo" size=3072 days=12000; fi
  keytool -genkeypair -keystore "$w/k.jks" -storepass android -alias a -keyalg RSA -keysize $size -validity $days -dname "$who" 2>/dev/null
  apksigner sign --ks "$w/k.jks" --ks-pass pass:android --min-sdk-version 26 --out "$here/$name.apk" "$w/aligned.apk" 2>/dev/null
  case $name in shop*) continue;; esac
  # An App Bundle keeps the same parts in other places, with the manifest and resources in protobuf form.
  (cd "$w/aab" && unzip -q ../proto.apk && mv AndroidManifest.xml base/manifest/ && mv resources.pb res base/ && { [ ! -d assets ] || mv assets base/; } && cp ../classes.dex base/dex/ && cp -r ../lib base/ && printf '\n\a\022\0051.17.0' > BundleConfig.pb && rm -f "$here/$name.aab" && zip -q -r "$here/$name.aab" BundleConfig.pb base)
done
rm -r "$work"; ls -l "$here"/*.apk "$here"/*.aab
