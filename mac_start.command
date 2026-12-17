#!/bin/bash
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"

PORT=4789
if [ -f ".env" ]; then
  ENV_PORT=$(grep -E '^DASHBOARD_PORT=' .env | head -n 1 | cut -d '=' -f 2 | tr -d '[:space:]')
  if [ -n "$ENV_PORT" ]; then
    PORT="$ENV_PORT"
  fi
fi

URL="http://127.0.0.1:$PORT"

# Start background server only if not already running
if ! curl -sf "$URL/api/status" >/dev/null 2>&1; then
  nohup node "$DIR/main.js" >/dev/null 2>&1 &
  for i in $(seq 1 20); do
    if curl -sf "$URL/api/status" >/dev/null 2>&1; then
      break
    fi
    sleep 0.3
  done
fi

PROFILE_DIR="$HOME/Library/Application Support/LectureTranscriber/AppProfile"
APP_BROWSER=""
for candidate in \
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" \
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"; do
  if [ -x "$candidate" ]; then
    APP_BROWSER="$candidate"
    break
  fi
done

if [ -n "$APP_BROWSER" ]; then
  mkdir -p "$PROFILE_DIR"
  touch "$PROFILE_DIR/First Run"
  nohup "$APP_BROWSER" \
    --app="$URL" \
    --window-size=1100,780 \
    --no-first-run \
    --no-default-browser-check \
    --user-data-dir="$PROFILE_DIR" >/dev/null 2>&1 &
else
  open "$URL"
fi
