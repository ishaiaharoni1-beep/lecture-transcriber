#!/bin/bash
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
NODE_BIN="$(command -v node)"
PLIST="$HOME/Library/LaunchAgents/com.lecture.transcriber.plist"

xml_escape() {
  printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' -e 's/"/\&quot;/g' -e "s/'/\&apos;/g"
}

NODE_BIN_XML="$(xml_escape "$NODE_BIN")"
DIR_XML="$(xml_escape "$DIR")"
MAIN_XML="$(xml_escape "$DIR/main.js")"

mkdir -p "$HOME/Library/LaunchAgents"

cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.lecture.transcriber</string>
  <key>ProgramArguments</key>
  <array>
    <string>$NODE_BIN_XML</string>
    <string>$MAIN_XML</string>
  </array>
  <key>WorkingDirectory</key>
  <string>$DIR_XML</string>
  <key>RunAtLoad</key>
  <true/>
</dict>
</plist>
EOF

launchctl unload "$PLIST" 2>/dev/null || true
launchctl load "$PLIST"

echo "macOS autostart installed! ($PLIST)"
echo "The service will start silently on login and auto-sleep after 60 minutes of inactivity."
read -n 1 -s -r -p "Press any key to close..."
