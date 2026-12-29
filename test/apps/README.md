Small Android apps for the tests. `bad` contains a planted mistake for nearly every check, `good` contains none.
`shop` is a small app with real screens for the tests on a phone or emulator. `shop-bad` is the same app with planted mistakes.
`freeze.txt` is what a real phone writes down when an app freezes (shortened; the place of the first freeze was changed).
The password of `shop` is `secret1`. `shop-bad` accepts every password.
The finished files (`*.apk`, `*.aab`) are made from these folders with `build.sh`, which needs javac, aapt2, dx or
dalvik-exchange, zipalign, apksigner, clang with lld, and an `android.jar` (path in ANDROID_JAR).
