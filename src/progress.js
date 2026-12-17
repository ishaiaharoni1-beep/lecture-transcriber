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

export function notifyWindows(title, message, enabled = true) {
  if (!enabled) return;
  if (process.platform === 'darwin') {
    try {
      const safeTitle = String(title).replace(/"/g, '\\"');
      const safeMsg = String(message).replace(/"/g, '\\"').replace(/\n/g, ' ');
      const child = spawn('osascript', ['-e', `display notification "${safeMsg}" with title "${safeTitle}"`], {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
    } catch {
      // Notifications are best-effort only
    }
    return;
  }
  if (process.platform !== 'win32') return;
  try {
    const safeTitle = String(title).replace(/'/g, "''");
    const safeMsg = String(message).replace(/'/g, "''");
    const psScript = [
      'Add-Type -AssemblyName System.Windows.Forms;',
      '$n = New-Object System.Windows.Forms.NotifyIcon;',
      '$n.Icon = [System.Drawing.SystemIcons]::Information;',
      '$n.BalloonTipIcon = [System.Windows.Forms.ToolTipIcon]::Info;',
      `$n.BalloonTipTitle = '${safeTitle}';`,
      `$n.BalloonTipText = '${safeMsg}';`,
      '$n.Visible = $true;',
      '$n.ShowBalloonTip(5000);',
      'Start-Sleep -Seconds 6;',
      '$n.Dispose();',
    ].join(' ');

    const child = spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', psScript], {
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
  } catch {
    // Notifications are best-effort only
  }
}

export class ProgressTracker {
  constructor({ watchDir = null, statsFile = null, logger = null, enableNotifications = true } = {}) {
    this.watchDir = watchDir;
    this.statsFile = statsFile;
    this.logger = logger;
    this.enableNotifications = enableNotifications;
    this.statusFilePath = watchDir ? path.join(watchDir, '_סטטוס_תמלול.txt') : null;

    this.state = 'idle'; // 'idle' | 'processing' | 'error'
    this.currentFile = null;
    this.percent = 0;
    this.stage = 'פנוי וממתין לקבצים חדשים';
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
    this.statusFilePath = newWatchDir ? path.join(newWatchDir, '_סטטוס_תמלול.txt') : null;
    this.updatedAt = new Date().toISOString();
  }

  setIdleDeadline(timestampMs) {
    this.idleDeadline = timestampMs ? new Date(timestampMs).toISOString() : null;
    this.updatedAt = new Date().toISOString();
  }

  markIdleShutdown(idleMinutes) {
    this.state = 'sleeping';
    this.idleDeadline = null;
    this.stage = `כבוי לחיסכון במשאבים (${idleMinutes} דק' ללא קבצים)`;
    this.updatedAt = new Date().toISOString();
    const statusContent = [
      `============================================`,
      `  סטטוס תמלול הרצאות אוטומטי`,
      `============================================`,
      `מצב:           כבוי לחיסכון במשאבים (${idleMinutes} דקות ללא קבצים)`,
      `להפעלה מחדש:   לחץ לחיצה כפולה על "הפעל תמלול" בתיקייה זו`,
      `עודכן לאחרונה: ${new Date().toLocaleString('he-IL')}`,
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
      fs.writeFileSync(
        this.statsFile,
        JSON.stringify({ totalUsage: this.totalUsage, history: this.history.slice(0, 30) }, null, 2),
        'utf8',
      );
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
      process.stdout.write(`\x1b]0;${text}\x07`);
    }
  }

  startFile(fileName, queueFileNames = []) {
    this.state = 'processing';
    this.startedAt = Date.now();
    this.currentFile = fileName;
    this.lastError = null;
    this.currentUsage = createEmptyUsage();
    this.queue = [...queueFileNames];
    this.update({ percent: 0, stage: 'ממתין לסיום שמירת הקובץ...', queue: queueFileNames });
    notifyWindows('התחיל תמלול הרצאה', `מתחיל לעבד את: ${fileName}`, this.enableNotifications);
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
    const line = `${bar} | ${fileLabel} | ${this.stage}${extra} | זמן: ${elapsed}`;

    this.logger?.info(`PROGRESS ${line}`);
    this._setTerminalTitle(`${Math.round(this.percent)}% - ${fileLabel} | Lecture Transcriber`);

    const statusContent = [
      `============================================`,
      `  סטטוס תמלול הרצאות אוטומטי`,
      `============================================`,
      `קובץ נוכחי:    ${fileLabel}`,
      `התקדמות:       ${bar}`,
      `שלב נוכחי:     ${this.stage}${extra}`,
      `זמן שעבר:      ${elapsed}`,
      `ממתינים בתור:  ${this.queue.length}`,
      `טוקנים עד כה:  ${this.currentUsage.totalTokens.toLocaleString('en-US')} (קלט: ${this.currentUsage.totalInputTokens.toLocaleString('en-US')}, פלט: ${this.currentUsage.totalOutputTokens.toLocaleString('en-US')})`,
      `עודכן לאחרונה: ${new Date().toLocaleString('he-IL')}`,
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
    const tokenSummary = `טוקנים: ${finalUsage.totalTokens.toLocaleString('en-US')} (קלט: ${finalUsage.totalInputTokens.toLocaleString('en-US')}, פלט: ${finalUsage.totalOutputTokens.toLocaleString('en-US')} | ~\$${finalUsage.estimatedCostUsd.toFixed(4)} בתשלום)`;
    this.logger?.info(`PROGRESS ${bar} | ${fileName} | הושלם! נשמר ב-"${mdFileName}" | זמן כולל: ${elapsed} | ${tokenSummary}`);
    this._setTerminalTitle(`הושלם: ${fileName} | Lecture Transcriber`);

    const statusContent = [
      `============================================`,
      `  סטטוס תמלול הרצאות אוטומטי`,
      `============================================`,
      `מצב:           פנוי (ממתין לקבצים חדשים)`,
      `אחרון שהושלם:  ${fileName} -> ${mdFileName}`,
      `זמן עיבוד:     ${elapsed}`,
      `שימוש ב-API:   ${tokenSummary}`,
      `סה"כ מצטבר:    ${this.totalUsage.totalTokens.toLocaleString('en-US')} טוקנים (${this.totalUsage.apiRequests} בקשות)`,
      `עודכן לאחרונה: ${new Date().toLocaleString('he-IL')}`,
      `============================================`,
      ``,
    ].join('\n');

    this._writeStatusFile(statusContent);
    notifyWindows('התמלול הושלם!', `נשמר: ${mdFileName}\n${tokenSummary}`, this.enableNotifications);

    this.state = 'idle';
    this.currentFile = null;
    this.percent = 0;
    this.stage = 'פנוי וממתין לקבצים חדשים';
    this.detail = '';
    this.startedAt = null;
    this.currentUsage = createEmptyUsage();
    this.updatedAt = new Date().toISOString();
  }

  failFile(fileName, errorMessage) {
    const elapsed = this.startedAt ? formatElapsed(Date.now() - this.startedAt) : '00:00';
    this._setTerminalTitle(`שגיאה: ${fileName} | Lecture Transcriber`);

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
      `  סטטוס תמלול הרצאות אוטומטי`,
      `============================================`,
      `מצב:           שגיאה בעיבוד (קובץ הווידיאו נשמר ללא מחיקה)`,
      `קובץ:          ${fileName}`,
      `שגיאה:         ${errorMessage}`,
      `זמן שעבר:      ${elapsed}`,
      `עודכן לאחרונה: ${new Date().toLocaleString('he-IL')}`,
      `============================================`,
      ``,
    ].join('\n');

    this._writeStatusFile(statusContent);
    notifyWindows('שגיאה בתמלול', `לא ניתן היה לתמלל את ${fileName}. הווידיאו נשמר.`, this.enableNotifications);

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
