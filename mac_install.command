#!/bin/bash
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"

echo "=========================================="
echo "  Lecture Transcriber - macOS Setup"
echo "=========================================="
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] Node.js is not installed."
  echo "Please install Node.js LTS from https://nodejs.org/ and run this file again."
  read -n 1 -s -r -p "Press any key to close..."
  exit 1
fi

echo "Installing npm dependencies..."
npm install

if [ ! -f ".env" ]; then
  cp ".env.example" ".env"
  echo "Created .env from .env.example."
fi

chmod +x "$DIR"/mac_*.command

echo ""
echo "Setup complete! Launching dashboard..."
"$DIR/mac_start.command"
