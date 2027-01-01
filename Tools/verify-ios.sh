#!/bin/sh
# Compile only. No signing, device install, account changes or network dependencies.
set -eu
cd "$(dirname "$0")/.."
if [ "$(uname -s)" != Darwin ] || ! command -v xcodebuild >/dev/null 2>&1; then
  echo "Native build pending. Use a Mac with Xcode and an iOS 17+ simulator SDK." >&2
  exit 2
fi
derived="$(mktemp -d "${TMPDIR:-/tmp}/UltraArm-build.XXXXXX")"
printf 'Isolated build output at %s\n' "$derived"
xcodebuild -version
xcodebuild -project UltraArm.xcodeproj -scheme UltraArm -configuration Debug \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath "$derived" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO build
app="$derived/Build/Products/Debug-iphonesimulator/UltraArm.app"
test -x "$app/UltraArm"
for script in core nutrition; do
  cmp "Shared/$script.js" "$app/$script.js"
done
echo 'Simulator executable built and bundled scripts verified. Run the walkthrough in Xcode next.'
