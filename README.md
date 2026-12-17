# Automatic Lecture Transcriber (Windows & macOS)

A lightweight, standalone Node.js background service that watches a folder for **video and audio recordings**, automatically extracts audio, transcribes them with **Google Gemini Transcribe 1** (including optional **speaker diarization**), generates a structured **Markdown summary + full transcript**, and safely moves processed recordings to the OS **Trash / Recycle Bin**.

## Features
- **Video & Audio Support:** `.mp4`, `.m4v`, `.mov`, `.mkv`, `.avi`, `.webm`, `.mp3`, `.wav`, `.m4a`, `.aac`, `.ogg`, `.flac`, `.opus`, `.wma`.
- **Fast Pure-JS MP4→AAC Extraction:** Splits `.mp4`/`.m4v`/`.mov`/`.m4a` into 10-minute `.aac` chunks in ~2 seconds without requiring a manual `ffmpeg` install (bundled `ffmpeg-static` fallback for other formats).
- **3 Transcription & Speaker Diarization Modes:**
  - `diarize_smart` *(Recommended)*: Speaker diarization + timestamps + light cleanup.
  - `diarize_verbatim`: Word-for-word speaker diarization with timestamps.
  - `smart`: Clean formatted prose without speaker diarization.
- **Structured Markdown Output & 1-Click PDF Export:** Saves `<filename> - Transcript.md` atomically with an executive summary, key topics, definitions/theorems, and full transcript. Use **`export_pdf.vbs`** (Windows), **`mac_export_pdf.command`** (macOS), or the **`Export Transcript to PDF`** shortcut in your watch folder to convert one or more `.md` transcripts into clean, print-ready PDFs (with automatic Hebrew RTL / English LTR layout).
- **Safe Trash Handling:** Original recordings are moved to Trash / Recycle Bin *only* after the `.md` file is written and verified. On any error, the original file is preserved.
- **Standalone Desktop Control Panel & System Tray:** Opens in its own dedicated App Window with the application icon (no browser tabs or black CMD windows). Features a clean Dark/Light studio interface (auto Hebrew RTL / English LTR), live progress bar with **estimated time remaining (ETA)**, **Pause / Resume / Cancel** job controls (cancelling safely preserves your original recording), queue view, exact API token counters, settings panel (API key, live model discovery, folder picker), and **1-click GitHub updates**.
- **Resource-Friendly Idle Auto-Shutdown:** Automatically shuts down after 60 minutes with no new files (configurable). Creates one-click **`Start Transcriber`** and **`Export Transcript to PDF`** shortcuts inside your watch folder.

---

## Quick Start

### Prerequisites
- [Node.js LTS](https://nodejs.org/) (v20+)
- A free [Google AI Studio Gemini API Key](https://aistudio.google.com/apikey)

### Windows
1. Download or clone this repository and double-click **`install.bat`**.
2. Double-click **`settings.vbs`** to paste your Gemini API key, pick your watch folder, and choose your preferred models/diarization mode.
3. Double-click **`start_transcriber.vbs`** — a blue waveform icon appears in the Windows System Tray and the Control Panel opens in its own standalone App Window (`http://127.0.0.1:4789`).
4. *(Optional)* Double-click **`export_pdf.vbs`** (or **`Export Transcript to PDF`** inside your watch folder) anytime to convert transcripts to PDF.
5. *(Optional)* Run **`install_autostart.bat`** to start silently on Windows boot.

### macOS
1. Right-click **`mac_install.command`** → **Open** (first time only).
2. In the Control Panel window that opens (`http://127.0.0.1:4789`), open the **Settings** tab, paste your Gemini API key, click **Browse...** to select your watch folder, and click **Save & Apply**.
3. Use **`mac_start.command`** (or **`Start Transcriber.command`** in your watch folder) to launch anytime, **`mac_export_pdf.command`** (or **`Export Transcript to PDF.command`**) to export PDFs, or **`mac_autostart.command`** to start on login.

---

## Updating
Click **Updates** in the top bar of the Control Panel (`http://127.0.0.1:4789`) or **Check for Updates** in the System Tray menu. Updates download directly from GitHub while strictly preserving your `.env` file and `usage_stats.json`.

## Running Tests
```bash
npm test
```
