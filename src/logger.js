import fs from 'node:fs';
import path from 'node:path';

const MAX_LOG_BYTES = 5 * 1024 * 1024; // 5 MB

export function redactSecrets(input) {
  let text = String(input ?? '');
  text = text.replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED_API_KEY]');
  text = text.replace(/\bAQ\.[0-9A-Za-z._-]{20,}\b/g, '[REDACTED_API_KEY]');
  text = text.replace(/\bgh[pousr]_[0-9A-Za-z_]{20,}\b/g, '[REDACTED_GH_TOKEN]');
  text = text.replace(/\bgithub_pat_[0-9A-Za-z_]{20,}\b/g, '[REDACTED_GH_TOKEN]');
  text = text.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi, '$1[REDACTED]');
  text = text.replace(/(x-goog-api-key["'\s:=]+)[^\s"',;}\]]+/gi, '$1[REDACTED]');
  return text;
}

export class Logger {
  constructor(logFilePath = null, onLog = null) {
    this.logFilePath = logFilePath;
    this.onLog = onLog;
    if (this.logFilePath) {
      fs.mkdirSync(path.dirname(this.logFilePath), { recursive: true });
    }
  }

  setOnLog(fn) {
    this.onLog = fn;
  }

  _rotateIfNeeded() {
    if (!this.logFilePath) return;
    try {
      if (fs.existsSync(this.logFilePath) && fs.statSync(this.logFilePath).size >= MAX_LOG_BYTES) {
        fs.renameSync(this.logFilePath, `${this.logFilePath}.1`);
      }
    } catch {
      // Ignore rotation failure
    }
  }

  _write(level, message) {
    const timestamp = new Date().toISOString();
    const safeMsg = redactSecrets(message);
    const line = `[${timestamp}] [${level}] ${safeMsg}`;
    if (level === 'ERROR') {
      console.error(line);
    } else {
      console.log(line);
    }
    if (this.onLog) {
      try {
        this.onLog(line);
      } catch {
        // Ignore hook errors
      }
    }
    if (this.logFilePath) {
      try {
        this._rotateIfNeeded();
        fs.appendFileSync(this.logFilePath, `${line}\n`, 'utf8');
      } catch {
        // Ignore file logging errors so watcher keeps running
      }
    }
  }

  info(message) {
    this._write('INFO', message);
  }

  warn(message) {
    this._write('WARN', message);
  }

  error(message, err = null) {
    const detail = err ? ` | ${err.stack || err.message || String(err)}` : '';
    this._write('ERROR', `${message}${detail}`);
  }
}
