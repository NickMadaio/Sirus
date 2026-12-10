#!/usr/bin/env bash
# Builds the helper in release mode and wraps it as "SIRUS Helper.app" in helpers/mac/build/.
#
#   SIRUS_SIGN_IDENTITY   codesign identity (default "-" = ad-hoc). Use a Developer ID Application
#                         identity for distribution so macOS keeps the permission grants across rebuilds.
#   SIRUS_HELPER_VERSION  version string (default 0.1.0)
#   SIRUS_BUNDLE_ID       bundle identifier (default app.sirus.helper); keep it stable once users grant access
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
identity="${SIRUS_SIGN_IDENTITY:--}"
version="${SIRUS_HELPER_VERSION:-0.1.0}"
bundle_id="${SIRUS_BUNDLE_ID:-app.sirus.helper}"
app="$root/build/SIRUS Helper.app"

cd "$root"
swift build -c release
bin="$(swift build -c release --show-bin-path)/sirus-helper"
[ -x "$bin" ] || { echo "binary not found: $bin" >&2; exit 1; }

rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp "$bin" "$app/Contents/MacOS/sirus-helper"

cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key><string>$bundle_id</string>
  <key>CFBundleName</key><string>SIRUS Helper</string>
  <key>CFBundleDisplayName</key><string>SIRUS Helper</string>
  <key>CFBundleExecutable</key><string>sirus-helper</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>$version</string>
  <key>CFBundleShortVersionString</key><string>$version</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>LSUIElement</key><true/>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAccessibilityUsageDescription</key>
  <string>SIRUS Helper reads and operates other apps' controls on your behalf, only when you ask SIRUS to use your computer.</string>
  <key>NSScreenCaptureUsageDescription</key>
  <string>SIRUS Helper looks at your screen so SIRUS can see what you are working on, only when you ask it to.</string>
  <key>NSAppleEventsUsageDescription</key>
  <string>SIRUS Helper opens apps and links for you when you ask SIRUS to.</string>
</dict>
</plist>
PLIST

args=(--force --sign "$identity" --identifier "$bundle_id" --options runtime)
if [ "$identity" != "-" ]; then args+=(--timestamp); fi
if [ "$identity" = "-" ]; then
  echo "note: signing ad hoc. macOS will not honour an earlier Accessibility / Screen Recording grant for this rebuild;" >&2
  echo "      set SIRUS_SIGN_IDENTITY to a stable code-signing identity to keep grants across builds." >&2
fi
codesign "${args[@]}" "$app"
codesign --verify --strict "$app"
echo "Built: $app"
codesign -dv "$app" 2>&1 | grep -E "Identifier|Signature|TeamIdentifier|flags" || true
