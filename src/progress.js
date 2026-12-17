import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createEmptyUsage, addUsage } from './transcriber.js';

export function renderProgressBar(percent, width = 24) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const filled = Math.round((clamped / 100) * width);
  const empty = width - filled;
  return `[${'█'.repeat(filled)}${'░'.repeat(empty)}] ${String(clamped).padStart(3, ' ')}%`;
}

export function formatElapsed(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function notifyDesktop(title, message, enabled = true) {
  if (!enabled) return;
  const cleanTitle = String(title ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim();
  const cleanMsg = String(message ?? '').replace(/\r?\n/g, ' ').replace(/[\x00-\x1f\x7f]/g, ' ').trim();

  if (process.platform === 'darwin') {
    try {
      const child = spawn(
        'osascript',
        [
          '-e', 'on run argv',
          '-e', 'display notification (item 2 of argv) with title (item 1 of argv)',
          '-e', 'end run',
          cleanTitle,
          cleanMsg,
        ],
        { detached: true, stdio: 'ignore' },
      );
      child.unref();
    } catch {
      // Best-effort notifications
    }
    return;
  }
  if (process.platform !== 'win32') return;
  try {
    // Static script reads values exclusively from environment variables — immune to quote/Unicode injection
    const psScript = [
      'Add-Type -AssemblyName System.Windows.Forms;',
      '$n = New-Object System.Windows.Forms.NotifyIcon;',
      '$n.Icon = [System.Drawing.SystemIcons]::Information;',
      '$n.BalloonTipIcon = [System.Windows.Forms.ToolTipIcon]::Info;',
      '$n.BalloonTipTitle = $env:LT_NOTIFY_TITLE;',
      '$n.BalloonTipText = $env:LT_NOTIFY_MSG;',
      '$n.Visible = $true;',
      '$n.ShowBalloonTip(5000);',
      'Start-Sleep -Seconds 6;',
      '$n.Dispose();',
    ].join(' ');

    const child = spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', psScript], {
      detached: true,
      stdio: 'ignore',
      env: {
        ...process.env,
        LT_NOTIFY_TITLE: cleanTitle,
        LT_NOTIFY_MSG: cleanMsg,
      },
    });
    child.unref();
  } catch {
    // Best-effort notifications
  }
}

export const notifyWindows = notifyDesktop;

export class ProgressTracker {
  constructor({ watchDir = null, statsFile = null, logger = null, enableNotifications = true } = {}) {
    this.watchDir = watchDir;
    this.statsFile = statsFile;
    this.logger = logger;
    this.enableNotifications = enableNotifications;
    this.statusFilePath = watchDir ? path.join(watchDir, '_transcription_status.txt') : null;

    this.state = 'idle'; // 'idle' | 'processing' | 'error' | 'sleeping'
    this.currentFile = null;
    this.percent = 0;
    this.stage = 'Idle – waiting for new recordings';
    this.detail = '';
    this.startedAt = null;
    this.queue = [];
    this.currentUsage = createEmptyUsage();
    this.totalUsage = createEmptyUsage();
    this.history = [];
    this.recentLogs = [];
    this.lastError = null;
    this.idleDeadline = null;
    this.updatedAt = new Date().toISOString();

    this._loadStats();
  }

  setWatchDir(newWatchDir) {
    this.watchDir = newWatchDir;
    this.statusFilePath = newWatchDir ? path.join(newWatchDir, '_transcription_status.txt') : null;
    this.updatedAt = new Date().toISOString();
  }

  setIdleDeadline(timestampMs) {
    this.idleDeadline = timestampMs ? new Date(timestampMs).toISOString() : null;
    this.updatedAt = new Date().toISOString();
  }

  markIdleShutdown(idleMinutes) {
    this.state = 'sleeping';
    this.idleDeadline = null;
    this.stage = `Stopped to save resources (${idleMinutes} min idle)`;
    this.updatedAt = new Date().toISOString();
    const statusContent = [
      `============================================`,
      `  Automatic Lecture Transcriber Status`,
      `============================================`,
      `Status:       Stopped (${idleMinutes} minutes without new files)`,
      `To resume:    Double-click "Start Transcriber" in this folder`,
      `Last updated: ${new Date().toISOString()}`,
      `============================================`,
      ``,
    ].join('\n');
    this._writeStatusFile(statusContent);
  }

  _loadStats() {
    if (!this.statsFile || !fs.existsSync(this.statsFile)) return;
    try {
      const data = JSON.parse(fs.readFileSync(this.statsFile, 'utf8'));
      if (data.totalUsage) {
        this.totalUsage = { ...createEmptyUsage(), ...data.totalUsage };
      }
      if (Array.isArray(data.history)) {
        this.history = data.history.slice(0, 30);
      }
    } catch {
      // Ignore corrupt stats file
    }
  }

  _saveStats() {
    if (!this.statsFile) return;
    try {
      fs.mkdirSync(path.dirname(this.statsFile), { recursive: true });
      const tmpPath = `${this.statsFile}.tmp`;
      fs.writeFileSync(
        tmpPath,
        JSON.stringify({ totalUsage: this.totalUsage, history: this.history.slice(0, 30) }, null, 2),
        'utf8',
      );
      fs.renameSync(tmpPath, this.statsFile);
    } catch {
      // Ignore stats save errors
    }
  }

  recordLog(line) {
    this.recentLogs.push(line);
    if (this.recentLogs.length > 100) {
      this.recentLogs.shift();
    }
  }

  setQueue(queueFileNames) {
    this.queue = [...queueFileNames];
    this.updatedAt = new Date().toISOString();
  }

  _writeStatusFile(content) {
    if (!this.statusFilePath) return;
    try {
      fs.mkdirSync(path.dirname(this.statusFilePath), { recursive: true });
      fs.writeFileSync(this.statusFilePath, content, 'utf8');
    } catch {
      // Ignore status file write errors
    }
  }

  _setTerminalTitle(text) {
    if (process.stdout.isTTY) {
      const safe = String(text ?? '').replace(/[\x00-\x1f\x7f]/g, '');
      process.stdout.write(`\x1b]0;${safe}\x07`);
    }
  }

  startFile(fileName, queueFileNames = []) {
    this.state = 'processing';
    this.startedAt = Date.now();
    this.currentFile = fileName;
    this.lastError = null;
    this.currentUsage = createEmptyUsage();
    this.queue = [...queueFileNames];
    this.update({ percent: 0, stage: 'Waiting for file write to finish...', queue: queueFileNames });
    notifyDesktop('Lecture Transcription Started', `Processing: ${fileName}`, this.enableNotifications);
  }

  update({ percent, stage, detail = '', usage = null, queue = null }) {
    if (typeof percent === 'number') this.percent = percent;
    if (stage) this.stage = stage;
    this.detail = detail || '';
    if (usage) this.currentUsage = { ...usage };
    if (Array.isArray(queue)) this.queue = [...queue];
    this.updatedAt = new Date().toISOString();

    const bar = renderProgressBar(this.percent);
    const elapsed = this.startedAt ? formatElapsed(Date.now() - this.startedAt) : '00:00';
    const fileLabel = this.currentFile || '';
    const extra = this.detail ? ` (${this.detail})` : '';
    const line = `${bar} | ${fileLabel} | ${this.stage}${extra} | Elapsed: ${elapsed}`;

    this.logger?.info(`PROGRESS ${line}`);
    this._setTerminalTitle(`${Math.round(this.percent)}% - ${fileLabel} | Lecture Transcriber`);

    const statusContent = [
      `============================================`,
      `  Automatic Lecture Transcriber Status`,
      `============================================`,
      `Current file: ${fileLabel}`,
      `Progress:     ${bar}`,
      `Stage:        ${this.stage}${extra}`,
      `Elapsed:      ${elapsed}`,
      `Queued:       ${this.queue.length}`,
      `Tokens so far: ${this.currentUsage.totalTokens.toLocaleString('en-US')} (in: ${this.currentUsage.totalInputTokens.toLocaleString('en-US')}, out: ${this.currentUsage.totalOutputTokens.toLocaleString('en-US')})`,
      `Last updated: ${new Date().toISOString()}`,
      `============================================`,
      ``,
    ].join('\n');

    this._writeStatusFile(statusContent);
  }

  completeFile(fileName, mdFileName, usage = null) {
    const elapsedMs = this.startedAt ? Date.now() - this.startedAt : 0;
    const elapsed = formatElapsed(elapsedMs);
    const finalUsage = usage ? { ...usage } : { ...this.currentUsage };

    addUsage(this.totalUsage, finalUsage);
    this.history.unshift({
      status: 'completed',
      fileName,
      mdFileName,
      elapsed,
      usage: finalUsage,
      completedAt: new Date().toISOString(),
    });
    if (this.history.length > 30) this.history.pop();
    this._saveStats();

    const bar = renderProgressBar(100);
    const tokenSummary = `Tokens: ${finalUsage.totalTokens.toLocaleString('en-US')} (in: ${finalUsage.totalInputTokens.toLocaleString('en-US')}, out: ${finalUsage.totalOutputTokens.toLocaleString('en-US')} | ~$${finalUsage.estimatedCostUsd.toFixed(4)} paid tier)`;
    this.logger?.info(`PROGRESS ${bar} | ${fileName} | Done! Saved to "${mdFileName}" | Total time: ${elapsed} | ${tokenSummary}`);
    this._setTerminalTitle(`Done: ${fileName} | Lecture Transcriber`);

    const statusContent = [
      `============================================`,
      `  Automatic Lecture Transcriber Status`,
      `============================================`,
      `Status:       Idle (waiting for new recordings)`,
      `Last done:    ${fileName} -> ${mdFileName}`,
      `Elapsed:      ${elapsed}`,
      `API usage:    ${tokenSummary}`,
      `Cumulative:   ${this.totalUsage.totalTokens.toLocaleString('en-US')} tokens (${this.totalUsage.apiRequests} requests)`,
      `Last updated: ${new Date().toISOString()}`,
      `============================================`,
      ``,
    ].join('\n');

    this._writeStatusFile(statusContent);
    notifyDesktop('Transcription Complete!', `Saved: ${mdFileName}\nOriginal moved to Trash.`, this.enableNotifications);

    this.state = 'idle';
    this.currentFile = null;
    this.percent = 0;
    this.stage = 'Idle – waiting for new recordings';
    this.detail = '';
    this.startedAt = null;
    this.currentUsage = createEmptyUsage();
    this.updatedAt = new Date().toISOString();
  }

  failFile(fileName, errorMessage) {
    const elapsed = this.startedAt ? formatElapsed(Date.now() - this.startedAt) : '00:00';
    this._setTerminalTitle(`Error: ${fileName} | Lecture Transcriber`);

    this.history.unshift({
      status: 'failed',
      fileName,
      error: errorMessage,
      elapsed,
      completedAt: new Date().toISOString(),
    });
    if (this.history.length > 30) this.history.pop();
    this._saveStats();

    const statusContent = [
      `============================================`,
      `  Automatic Lecture Transcriber Status`,
      `============================================`,
      `Status:       Error (original recording preserved)`,
      `File:         ${fileName}`,
      `Error:        ${errorMessage}`,
      `Elapsed:      ${elapsed}`,
      `Last updated: ${new Date().toISOString()}`,
      `============================================`,
      ``,
    ].join('\n');

    this._writeStatusFile(statusContent);
    notifyDesktop('Transcription Failed', `Could not process ${fileName}. Original file preserved.`, this.enableNotifications);

    this.state = 'error';
    this.lastError = { fileName, message: errorMessage, at: new Date().toISOString() };
    this.currentFile = null;
    this.startedAt = null;
    this.updatedAt = new Date().toISOString();
  }

  getSnapshot() {
    return {
      state: this.state,
      watchDir: this.watchDir,
      currentFile: this.currentFile,
      percent: this.percent,
      stage: this.stage,
      detail: this.detail,
      elapsed: this.startedAt ? formatElapsed(Date.now() - this.startedAt) : '00:00',
      queue: this.queue,
      currentUsage: this.currentUsage,
      totalUsage: this.totalUsage,
      history: this.history,
      lastError: this.lastError,
      idleDeadline: this.idleDeadline,
      recentLogs: this.recentLogs.slice(-60),
      updatedAt: this.updatedAt,
    };
  }
}
