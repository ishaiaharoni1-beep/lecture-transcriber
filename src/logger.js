import fs from 'node:fs';
import path from 'node:path';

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

  _write(level, message) {
    const timestamp = new Date().toISOString();
    const line = `[${timestamp}] [${level}] ${message}`;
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
