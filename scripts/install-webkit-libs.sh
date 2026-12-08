#!/usr/bin/env bash
# WebKit needs two libraries that Ubuntu 22.04 does not install by default.
# This extracts them without root into the Playwright browser bundle.
set -euo pipefail
root="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}"
webkit="$(find "$root" -maxdepth 1 -type d -name 'webkit-*' | sort | tail -n 1)"
[ -n "$webkit" ] || { echo "Install Playwright WebKit first: npx playwright install webkit" >&2; exit 1; }
cache="${XDG_CACHE_HOME:-$HOME/.cache}/eat-webkit-libs"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$cache/debs" "$cache/sysroot"
cd "$cache/debs"
for pkg in libavif13 libgav1-0 libyuv0 libgstreamer-plugins-bad1.0-0; do
  apt-get download "$pkg" >/dev/null
done
for deb in ./*.deb; do dpkg-deb -x "$deb" "$cache/sysroot"; done
for dir in "$webkit"/minibrowser-wpe/lib "$webkit"/minibrowser-gtk/lib; do
  [ -d "$dir" ] || continue
  for lib in libgstcodecparsers-1.0.so.0 libavif.so.13 libgav1.so.0 libyuv.so.0; do
    ln -sf "$cache/sysroot/usr/lib/x86_64-linux-gnu/$lib" "$dir/$lib"
  done
done
echo "WebKit runtime libraries linked into $webkit"
