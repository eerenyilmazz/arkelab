#!/bin/sh
# Builds Tailscale's TailscaleKit (libtailscale) for iOS devices and the simulator into the arkelab-tailnet
# module, which embeds it so the app reaches the desktop without the Tailscale app. Needs Xcode and Go.
set -eu
COMMIT=d1dc45d
HERE="$(cd "$(dirname "$0")/.." && pwd)"
WORK="${TMPDIR:-/tmp}/arkelab-libtailscale"
OUT="$HERE/modules/arkelab-tailnet/ios/TailscaleKit.xcframework"
if [ ! -d "$WORK/.git" ]; then git clone -q https://github.com/tailscale/libtailscale.git "$WORK"; fi
git -C "$WORK" fetch -q origin
git -C "$WORK" checkout -q "$COMMIT"
make -C "$WORK/swift" ios-fat
rm -rf "$OUT"
cp -R "$WORK/swift/build/Build/Products/Release-iphonefat/TailscaleKit.xcframework" "$OUT"
echo "TailscaleKit: $OUT"
