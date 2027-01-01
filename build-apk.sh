#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
SDK="${ANDROID_HOME:-/opt/android-sdk}"
BUILD_TOOLS="$SDK/build-tools/35.0.0"
ANDROID_JAR="$SDK/platforms/android-35/android.jar"

APP_DIR="$PROJECT_DIR/android-app"
BUILD_DIR="$APP_DIR/build"
OUT_DIR="$PROJECT_DIR/dist-apk"
KEYSTORE="${KEYSTORE_PATH:-$APP_DIR/local-debug.jks}"
KEY_ALIAS="${KEY_ALIAS:-snowtrail}"
KEY_PASS="${KEYSTORE_PASS:-android}"

echo "==> 1/7 Building web app (Vite)..."
cd "$PROJECT_DIR"
npm run build

echo "==> 2/7 Generating Android launcher icons..."
node "$APP_DIR/generate-icons.mjs" "$APP_DIR/res"

echo "==> 3/7 Staging web assets..."
rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR/compiled_res" "$BUILD_DIR/gen" "$BUILD_DIR/classes" "$BUILD_DIR/dex" "$BUILD_DIR/assets/web" "$OUT_DIR"
cp -a "$PROJECT_DIR/dist/." "$BUILD_DIR/assets/web/"

echo "==> 4/7 Compiling & linking Android resources (aapt2)..."
"$BUILD_TOOLS/aapt2" compile --dir "$APP_DIR/res" -o "$BUILD_DIR/compiled_res.zip"
"$BUILD_TOOLS/aapt2" link \
  -o "$BUILD_DIR/unsigned.apk" \
  -I "$ANDROID_JAR" \
  --manifest "$APP_DIR/AndroidManifest.xml" \
  --java "$BUILD_DIR/gen" \
  -A "$BUILD_DIR/assets" \
  -0 glb -0 hdr -0 fbx -0 jpg -0 jpeg -0 png -0 webp \
  "$BUILD_DIR/compiled_res.zip"

echo "==> 5/7 Compiling Java & converting to DEX (javac + d8)..."
find "$BUILD_DIR/gen" "$APP_DIR/src" -name '*.java' > "$BUILD_DIR/sources.txt"
javac -source 11 -target 11 -Xlint:-options -cp "$ANDROID_JAR" -d "$BUILD_DIR/classes" @"$BUILD_DIR/sources.txt"
mapfile -t CLASS_FILES < <(find "$BUILD_DIR/classes" -name '*.class')
"$BUILD_TOOLS/d8" --lib "$ANDROID_JAR" --min-api 24 --output "$BUILD_DIR/dex" "${CLASS_FILES[@]}"

echo "==> 6/7 Adding classes.dex and aligning APK (zipalign)..."
python3 -c "import sys, zipfile; z=zipfile.ZipFile(sys.argv[1],'a',zipfile.ZIP_DEFLATED); z.write(sys.argv[2],'classes.dex'); z.close()" "$BUILD_DIR/unsigned.apk" "$BUILD_DIR/dex/classes.dex"
"$BUILD_TOOLS/zipalign" -f -p 4 "$BUILD_DIR/unsigned.apk" "$BUILD_DIR/aligned.apk"

echo "==> 7/7 Signing APK (apksigner v1+v2+v3)..."
if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -v \
    -keystore "$KEYSTORE" \
    -alias "$KEY_ALIAS" \
    -keyalg RSA \
    -keysize 2048 \
    -validity 10000 \
    -storepass "$KEY_PASS" \
    -keypass "$KEY_PASS" \
    -dname "CN=Snow Trail Off-Road, OU=Game, O=Azamgarh, L=Azamgarh, ST=UP, C=IN" >/dev/null 2>&1
fi

FINAL_APK="$OUT_DIR/SnowTrailOffRoad.apk"
"$BUILD_TOOLS/apksigner" sign \
  --ks "$KEYSTORE" \
  --ks-key-alias "$KEY_ALIAS" \
  --ks-pass "pass:$KEY_PASS" \
  --key-pass "pass:$KEY_PASS" \
  --v1-signing-enabled true \
  --v2-signing-enabled true \
  --v3-signing-enabled true \
  --out "$FINAL_APK" \
  "$BUILD_DIR/aligned.apk"

"$BUILD_TOOLS/apksigner" verify --verbose "$FINAL_APK"
ls -lh "$FINAL_APK"
echo "==> Done! APK saved at: $FINAL_APK"
