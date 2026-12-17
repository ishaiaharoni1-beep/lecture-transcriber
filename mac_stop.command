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

TOKEN=""
if [ -f ".session_token" ]; then
  TOKEN=$(tr -d '[:space:]' < .session_token)
fi

curl -sf -X POST -H "X-LT-Token: $TOKEN" "http://127.0.0.1:$PORT/api/shutdown" >/dev/null 2>&1 || true
echo "Lecture Transcriber stopped."
