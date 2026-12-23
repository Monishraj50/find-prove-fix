Small Android apps for the tests. `bad` contains a planted mistake for nearly every check, `good` contains none.
`shop` is installed on the pretend phone (`../fake-adb.js`).
The finished files (`*.apk`, `*.aab`) are made from these folders with `build.sh`, which needs javac, aapt2, dx or
dalvik-exchange, zipalign, apksigner, clang with lld, and an `android.jar` (path in ANDROID_JAR).
