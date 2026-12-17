#!/bin/bash
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"

WATCH_DIR="$DIR/inbox"
if [ -f ".env" ]; then
  ENV_WATCH=$(grep -E '^WATCH_DIR=' .env | head -n 1 | cut -d '=' -f 2- | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//")
  if [ -n "$ENV_WATCH" ]; then
    WATCH_DIR="$ENV_WATCH"
  fi
fi

SELECTED=$(osascript -e 'on run argv' \
  -e 'set defLoc to POSIX file (item 1 of argv)' \
  -e 'try' \
  -e '  set chosen to choose file with prompt "Select one or more Markdown transcripts to convert to PDF" of type {"md", "public.plain-text", "net.daringfireball.markdown"} default location defLoc with multiple selections allowed' \
  -e 'on error number -128' \
  -e '  return ""' \
  -e 'end try' \
  -e 'set outLines to {}' \
  -e 'repeat with f in chosen' \
  -e '  set end of outLines to POSIX path of f' \
  -e 'end repeat' \
  -e 'set AppleScript'\''s text item delimiters to linefeed' \
  -e 'return outLines as text' \
  -e 'end run' "$WATCH_DIR")

if [ -z "$SELECTED" ]; then
  exit 0
fi

FILES=()
while IFS= read -r line; do
  [ -n "$line" ] && FILES+=("$line")
done <<< "$SELECTED"

if [ "${#FILES[@]}" -eq 0 ]; then
  exit 0
fi

if node "$DIR/export_pdf.js" "${FILES[@]}"; then
  osascript -e 'on run argv' \
    -e 'display notification (item 1 of argv) with title "Export Transcript to PDF"' \
    -e 'end run' "Converted ${#FILES[@]} transcript(s) to PDF."
  open "$WATCH_DIR"
else
  osascript -e 'display alert "PDF Export Failed" message "Make sure Google Chrome or Microsoft Edge is installed." as warning'
fi
