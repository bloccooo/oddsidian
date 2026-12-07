#!/bin/sh
# Builds "Odd Sketch Camera.app", the Mac helper of Scan paper: a script-only app that sends the
# camera picture to Odd Sketch with ffmpeg. Obsidian for Mac has no camera permission; an app of
# its own gets one. Needs ffmpeg (brew install ffmpeg).
# Usage: sh build.sh [folder]   (default: ~/Applications)
set -eu

app="${1:-$HOME/Applications}/Odd Sketch Camera.app"
mkdir -p "$app/Contents/MacOS"

cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key><string>studio.blocco.odd-sketch-camera</string>
  <key>CFBundleName</key><string>Odd Sketch Camera</string>
  <key>CFBundleExecutable</key><string>run</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>2</string>
  <!-- No Dock icon. -->
  <key>LSUIElement</key><true/>
  <!-- Without this, a script app on Apple Silicon may ask to install Rosetta. -->
  <key>LSArchitecturePriority</key><array><string>arm64</string><string>x86_64</string></array>
  <!-- Lets an iPhone be picked as the camera. -->
  <key>NSCameraUseContinuityCameraDeviceType</key><true/>
  <key>NSCameraUsageDescription</key><string>Odd Sketch uses the camera to scan your paper.</string>
</dict>
</plist>
PLIST

cat > "$app/Contents/MacOS/run" <<'RUN'
#!/bin/sh
# run <pipe> <log.txt> [camera name]
pipe="$1"
log="$2"
camera="${3:-default}"
exec >"$log" 2>&1

# Apps opened this way don't get the Terminal's PATH.
for ffmpeg in /opt/homebrew/bin/ffmpeg /usr/local/bin/ffmpeg ""; do
  [ -x "$ffmpeg" ] && break
done
[ -n "$ffmpeg" ] || { echo "ffmpeg not found"; exit 1; }

"$ffmpeg" -hide_banner -nostdin -nostats -f avfoundation -framerate 30 -pixel_format nv12 -i "$camera" \
  -vf fps=15 -q:v 3 -f mjpeg -flush_packets 1 -y "$pipe" &
pid=$!
# Odd Sketch removes the pipe when it's done with the camera.
while kill -0 "$pid" 2>/dev/null && [ -p "$pipe" ]; do sleep 0.5; done
kill "$pid" 2>/dev/null && sleep 1 && kill -9 "$pid" 2>/dev/null
wait "$pid"
echo "ffmpeg exit code: $?"
RUN

chmod +x "$app/Contents/MacOS/run"
codesign --force --sign - "$app"
echo "Built: $app"
command -v ffmpeg >/dev/null || echo "Now install ffmpeg: brew install ffmpeg"
