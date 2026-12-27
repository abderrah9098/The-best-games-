#!/bin/bash
# Builds haki.apk. Needs: aapt dalvik-exchange zipalign apksigner (Ubuntu packages) and a JDK.
# CLONING=1 builds the version with the "your voice" feature.
# ORT_DIR has ONNX Runtime 1.23.2 (newer Android builds add telemetry): jni/ from onnxruntime-android.aar and
# classes/ from the desktop onnxruntime.jar, whose Java 8 classes dalvik-exchange can read.
# RES_JAR is an older framework jar (Android 10): aapt cannot read the resource table of newer ones.
# usage: RES_JAR=android-all-10.jar ANDROID_JAR=android-all-15.jar KEYSTORE=haki.keystore KEYPASS=... ./build.sh out.apk
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); out=$(realpath -m "$1"); w=$(mktemp -d); trap 'rm -rf "$w"' EXIT
mkdir -p "$w"/{gen,classes,assets/haki}
cp -r "$here"/../haki/. "$w/assets/haki/"; rm -rf "$w/assets/haki/tests" "$w/assets/haki/sw.js"
if [ "${CLONING:-0}" = 1 ]; then
  cp "$here/AndroidManifest.xml" "$w/"; sed -i "s/cloning: false/cloning: true/" "$w/assets/haki/config.js"; grep -q "cloning: true" "$w/assets/haki/config.js"
else
  sed "/cloning:start/,/cloning:end/d" "$here/AndroidManifest.xml" > "$w/AndroidManifest.xml"; rm -r "$w/assets/haki/clone.js" "$w/assets/haki/voice.js" "$w/assets/haki/lib/voice"
fi
aapt package -f -m -J "$w/gen" -M "$w/AndroidManifest.xml" -S "$here/res" -A "$w/assets" -I "$RES_JAR" -F "$w/a.apk"
mkdir "$w/src"; cp "$here"/src/ma/haki/app/*.java "$w/src/"
if [ "${CLONING:-0}" = 1 ]; then cp -r "$ORT_DIR/classes/." "$w/classes/"; else
  # Without the feature there is no native library, so the class is a stand-in.
  echo 'package ma.haki.app; final class Native { interface Files { byte[] read(String n) throws java.io.IOException; } Native(Files f) {} String convert(String p) { return ""; } }' > "$w/src/Native.java"
fi
javac -nowarn --release 8 -encoding UTF-8 -classpath "$ANDROID_JAR:${ORT_DIR:-}/classes" -d "$w/classes" "$w"/gen/ma/haki/app/R.java "$w"/src/*.java
dalvik-exchange --dex --min-sdk-version=26 --output="$w/classes.dex" "$w/classes"
(cd "$w" && aapt add a.apk classes.dex >/dev/null)
if [ "${CLONING:-0}" = 1 ]; then
  mkdir "$w/lib"; cp -r "$ORT_DIR/jni/arm64-v8a" "$ORT_DIR/jni/armeabi-v7a" "$w/lib/"
  (cd "$w" && aapt add a.apk lib/*/*.so >/dev/null)
fi
zipalign -f 4 "$w/a.apk" "$w/b.apk"
apksigner sign --ks "$KEYSTORE" --ks-pass env:KEYPASS --out "$out" "$w/b.apk"
