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

open "$URL"
