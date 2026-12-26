#!/bin/bash
# Builds haki.apk. Needs: aapt dalvik-exchange zipalign apksigner (Ubuntu packages) and a JDK.
# CLONING=1 builds the private voice cloning test version.
# RES_JAR is an older framework jar (Android 10): aapt cannot read the resource table of newer ones.
# usage: RES_JAR=android-all-10.jar ANDROID_JAR=android-all-15.jar KEYSTORE=haki.keystore KEYPASS=... ./build.sh out.apk
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); out=$(realpath -m "$1"); w=$(mktemp -d); trap 'rm -rf "$w"' EXIT
mkdir -p "$w"/{gen,classes,assets/haki}
cp -r "$here"/../haki/. "$w/assets/haki/"; rm -rf "$w/assets/haki/tests" "$w/assets/haki/sw.js"
if [ "${CLONING:-0}" = 1 ]; then
  cp "$here/AndroidManifest.xml" "$w/"; sed -i "s/cloning: false/cloning: true/" "$w/assets/haki/config.js"; grep -q "cloning: true" "$w/assets/haki/config.js"
else
  sed "/cloning:start/,/cloning:end/d" "$here/AndroidManifest.xml" > "$w/AndroidManifest.xml"; rm "$w/assets/haki/clone.js" "$w/assets/haki/remote.js"
fi
aapt package -f -m -J "$w/gen" -M "$w/AndroidManifest.xml" -S "$here/res" -A "$w/assets" -I "$RES_JAR" -F "$w/a.apk"
javac -nowarn --release 8 -encoding UTF-8 -classpath "$ANDROID_JAR" -d "$w/classes" "$w"/gen/ma/haki/app/R.java "$here"/src/ma/haki/app/*.java
dalvik-exchange --dex --min-sdk-version=26 --output="$w/classes.dex" "$w/classes"
(cd "$w" && aapt add a.apk classes.dex >/dev/null)
zipalign -f 4 "$w/a.apk" "$w/b.apk"
apksigner sign --ks "$KEYSTORE" --ks-pass env:KEYPASS --out "$out" "$w/b.apk"
