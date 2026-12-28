#!/bin/bash
# Android uygulamasını derler: KameraOlcu.apk (Gradle gerekmez).
# Ubuntu/Debian: apt install aapt apksigner zipalign dalvik-exchange libandroid-23-java openjdk-17-jdk-headless
# DENEME=1: yalnız test için, hata ayıklamaya açık derleme.
# İmza: IMZA_DOSYASI ve IMZA_SIFRESI. Güncellemelerin telefona kurulabilmesi için hep aynı imza kullanılmalıdır.
set -euo pipefail
cd "$(dirname "$0")"
JAR=${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}
JAVAC=${JAVAC:-$(ls /usr/lib/jvm/java-17-openjdk-*/bin/javac 2>/dev/null | head -1 || true)}; JAVAC=${JAVAC:-javac}
: "${IMZA_DOSYASI:?imza dosyası (keystore) yolu gerekli}" "${IMZA_SIFRESI:?imza şifresi gerekli}"
rm -rf cikti && mkdir -p cikti/sinif cikti/taslak cikti/assets/web
for d in mobile js lib; do cp -r "../web/$d" cikti/assets/web/; done
rm -f cikti/assets/web/mobile/*.apk cikti/assets/web/mobile/katil.html
"$JAVAC" -encoding UTF-8 -source 8 -target 8 -Xlint:-options -cp "$JAR" -d cikti/taslak $(find taslak -name "*.java")
"$JAVAC" -encoding UTF-8 -source 8 -target 8 -Xlint:-options -Xlint:-deprecation -cp "$JAR:cikti/taslak" -d cikti/sinif src/com/vss/kameraolcu/*.java
# dx lambda ifadelerini çeviremez, uygulama telefonda kapanır: kalmışsa derleme durur
if grep -rnE -- '->|::' src; then echo 'Java kodunda lambda kullanılamaz' >&2; exit 1; fi
dalvik-exchange --dex --min-sdk-version=26 --output=cikti/classes.dex cikti/sinif
aapt package ${DENEME:+--debug-mode} -f -M AndroidManifest.xml -S res -A cikti/assets -I "$JAR" -F cikti/ham.apk
(cd cikti && aapt add ham.apk classes.dex >/dev/null)
zipalign -f -p 4 cikti/ham.apk cikti/hizali.apk
apksigner sign --ks "$IMZA_DOSYASI" --ks-pass env:IMZA_SIFRESI --out cikti/KameraOlcu.apk cikti/hizali.apk
apksigner verify --verbose cikti/KameraOlcu.apk | head -5
[ -n "${DENEME:-}" ] || cp cikti/KameraOlcu.apk ../web/mobile/KameraOlcu.apk
ls -la cikti/KameraOlcu.apk
