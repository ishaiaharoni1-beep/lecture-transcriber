import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  loadConfig,
  updateEnvFile,
  normalizeTranscribeMode,
  normalizeModelId,
  isDangerousWatchDir,
  isValidModelId,
} from './src/config.js';
import { Logger } from './src/logger.js';
import { ProgressTracker } from './src/progress.js';
import { DashboardServer } from './src/dashboardServer.js';
import { getAppIconIco } from './src/appIconPng.js';
import { GeminiTranscriber, fetchAvailableModels } from './src/transcriber.js';
import { LectureWatcher } from './src/watcher.js';
import { checkForUpdates, applyUpdate } from './src/updater.js';

const execFileAsync = promisify(execFile);
const APP_DIR = path.dirname(fileURLToPath(import.meta.url));
const SESSION_TOKEN_FILE = path.join(APP_DIR, '.session_token');

function getAppVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(APP_DIR, 'package.json'), 'utf8'));
    if (pkg && typeof pkg.version === 'string' && pkg.version.trim()) {
      return pkg.version.trim();
    }
  } catch {
    // Fallback below
  }
  return '1.5.0';
}

function launchPdfExporter(logger) {
  try {
    if (process.platform === 'win32') {
      const child = spawn('wscript.exe', [path.join(APP_DIR, 'export_pdf.vbs')], {
        cwd: APP_DIR,
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
      child.unref();
      return { launched: true };
    }
    if (process.platform === 'darwin') {
      const child = spawn('open', [path.join(APP_DIR, 'mac_export_pdf.command')], {
        cwd: APP_DIR,
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
      return { launched: true };
    }
    return { launched: false, message: 'Interactive PDF picker is only available on Windows and macOS.' };
  } catch (err) {
    logger?.warn(`Could not launch PDF exporter: ${err.message}`);
    return { launched: false, message: err.message };
  }
}

function maskApiKey(key) {
  if (!key || key === 'your_gemini_api_key_here') return '';
  if (key.length <= 10) return '****';
  return `${key.slice(0, 6)}...${key.slice(-4)}`;
}

async function ensureLaunchShortcutInWatchDir(watchDir, logger) {
  if (!watchDir) return;
  if (process.platform === 'darwin') {
    try {
      const cmdPath = path.join(watchDir, 'Start Transcriber.command');
      const macStart = path.join(APP_DIR, 'mac_start.command');
      const safeStart = macStart.replace(/'/g, "'\\''");
      fs.writeFileSync(cmdPath, `#!/bin/bash\n'${safeStart}'\n`, { encoding: 'utf8', mode: 0o755 });

      const pdfCmdPath = path.join(watchDir, 'Export Transcript to PDF.command');
      const macPdf = path.join(APP_DIR, 'mac_export_pdf.command');
      const safePdf = macPdf.replace(/'/g, "'\\''");
      fs.writeFileSync(pdfCmdPath, `#!/bin/bash\n'${safePdf}'\n`, { encoding: 'utf8', mode: 0o755 });

      logger?.info(`Watch-folder shortcuts ready: ${cmdPath}, ${pdfCmdPath}`);
    } catch (err) {
      logger?.warn(`Could not create macOS shortcuts in watch folder: ${err.message}`);
    }
    return;
  }
  if (process.platform !== 'win32') return;
  try {
    const appIconPath = path.join(APP_DIR, 'app.ico');
    try {
      fs.writeFileSync(appIconPath, getAppIconIco());
    } catch {
      // Non-fatal; fallback to shell32 icon below
    }

    const shortcutPath = path.join(watchDir, 'Start Transcriber.lnk');
    const vbsPath = path.join(APP_DIR, 'start_tray.vbs');
    const pdfShortcutPath = path.join(watchDir, 'Export Transcript to PDF.lnk');
    const pdfVbsPath = path.join(APP_DIR, 'export_pdf.vbs');

    // Static script reads paths from environment variables — immune to quote/Unicode injection
    const ps = [
      '$ws = New-Object -ComObject WScript.Shell;',
      '$s = $ws.CreateShortcut($env:LT_SHORTCUT_PATH);',
      "$s.TargetPath = 'wscript.exe';",
      '$s.Arguments = \'"\' + $env:LT_VBS_PATH + \'"\';',
      '$s.WorkingDirectory = $env:LT_APP_DIR;',
      'if ($env:LT_APP_ICON -and (Test-Path $env:LT_APP_ICON)) { $s.IconLocation = "$($env:LT_APP_ICON),0" } else { $s.IconLocation = \'shell32.dll,168\' };',
      "$s.Description = 'Launch Automatic Lecture Transcriber and Dashboard';",
      '$s.Save();',
      '$p = $ws.CreateShortcut($env:LT_PDF_SHORTCUT_PATH);',
      "$p.TargetPath = 'wscript.exe';",
      '$p.Arguments = \'"\' + $env:LT_PDF_VBS_PATH + \'"\';',
      '$p.WorkingDirectory = $env:LT_APP_DIR;',
      "$p.IconLocation = 'shell32.dll,70';",
      "$p.Description = 'Convert Markdown lecture transcripts to clean PDF';",
      '$p.Save();',
    ].join(' ');

    await execFileAsync('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', ps], {
      env: {
        ...process.env,
        LT_SHORTCUT_PATH: shortcutPath,
        LT_VBS_PATH: vbsPath,
        LT_PDF_SHORTCUT_PATH: pdfShortcutPath,
        LT_PDF_VBS_PATH: pdfVbsPath,
        LT_APP_DIR: APP_DIR,
        LT_APP_ICON: appIconPath,
      },
    });
    logger?.info(`Watch-folder shortcuts ready: ${shortcutPath}, ${pdfShortcutPath}`);
  } catch (err) {
    logger?.warn(`Could not create shortcuts in watch folder: ${err.message}`);
  }
}

async function browseWindowsFolder(initialDir) {
  if (process.platform === 'darwin') {
    try {
      const { stdout } = await execFileAsync('osascript', [
        '-e',
        'POSIX path of (choose folder with prompt "Select watch folder for automatic transcription")',
      ]);
      return stdout.trim() || null;
    } catch {
      return null;
    }
  }
  if (process.platform !== 'win32') return null;
  const ps = [
    'Add-Type -AssemblyName System.Windows.Forms;',
    '$d = New-Object System.Windows.Forms.FolderBrowserDialog;',
    "$d.Description = 'Select watch folder for automatic transcription';",
    'if ($env:LT_INIT_DIR -and (Test-Path $env:LT_INIT_DIR)) { $d.SelectedPath = $env:LT_INIT_DIR }',
    'if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.SelectedPath }',
  ].join(' ');

  const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-STA', '-Command', ps], {
    env: {
      ...process.env,
      LT_INIT_DIR: String(initialDir || ''),
    },
  });
  return stdout.trim() || null;
}

async function main() {
  const config = loadConfig();
  const logger = new Logger(config.logFile);

  const progress = new ProgressTracker({
    watchDir: config.watchDir,
    statsFile: config.statsFile,
    logger,
    enableNotifications: config.enableNotifications,
  });
  logger.setOnLog((line) => progress.recordLog(line));

  let currentApiKey = config.geminiApiKey;
  let currentTranscribeModel = config.transcribeModel;
  let currentSummaryModel = config.summaryModel;
  let currentTranscribeMode = config.transcribeMode;
  const currentGithubRepo = config.githubRepo;
  const currentGithubToken = config.githubToken;
  const hasValidKey = Boolean(currentApiKey && currentApiKey !== 'your_gemini_api_key_here');

  if (!hasValidKey) {
    logger.warn('GEMINI_API_KEY is not configured yet. Open Settings in the dashboard or run settings.vbs to paste your key.');
  }

  logger.info(`Transcription model: ${currentTranscribeModel} (mode: ${currentTranscribeMode})`);
  logger.info(`Summary model:       ${currentSummaryModel}`);
  logger.info(`Idle auto-shutdown:  ${config.idleTimeoutMinutes > 0 ? `${config.idleTimeoutMinutes} minute(s)` : 'disabled'}`);

  const createTranscriber = () => new GeminiTranscriber({
    apiKey: currentApiKey || 'MISSING_API_KEY',
    transcribeModel: currentTranscribeModel,
    summaryModel: currentSummaryModel,
    transcribeMode: currentTranscribeMode,
    languageCodes: config.languageCodes,
    customVocabulary: config.customVocabulary,
    logger,
  });

  let dashboard = null;
  let watcher = null;
  let shuttingDown = false;

  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`Received ${signal}. Shutting down gracefully...`);
    if (watcher) await watcher.stop();
    if (dashboard) await dashboard.stop();
    process.exit(0);
  };

  watcher = new LectureWatcher({
    watchDir: config.watchDir,
    outputDir: config.outputDir,
    watchRecursive: config.watchRecursive,
    chunkMinutes: config.chunkMinutes,
    stabilitySeconds: config.stabilitySeconds,
    idleTimeoutMinutes: config.idleTimeoutMinutes,
    onIdleShutdown: shutdown,
    enableNotifications: config.enableNotifications,
    transcriber: createTranscriber(),
    logger,
    progress,
  });

  dashboard = new DashboardServer({
    port: config.dashboardPort,
    appVersion: getAppVersion(),
    progress,
    logger,
    sessionTokenFile: SESSION_TOKEN_FILE,
    onShutdown: shutdown,
    onPauseJob: () => watcher.pause(),
    onResumeJob: () => watcher.resume(),
    onCancelJob: () => watcher.cancelCurrentJob(),
    onExportPdf: () => launchPdfExporter(logger),
    getSettings: () => ({
      watchDir: watcher.watchDir,
      idleTimeoutMinutes: watcher.idleTimeoutMinutes,
      transcribeModel: currentTranscribeModel,
      summaryModel: currentSummaryModel,
      transcribeMode: currentTranscribeMode,
      githubRepo: currentGithubRepo,
      hasApiKey: Boolean(currentApiKey && currentApiKey !== 'your_gemini_api_key_here'),
      maskedApiKey: maskApiKey(currentApiKey),
    }),
    onSaveSettings: async (body) => {
      if (!body || typeof body !== 'object') {
        throw Object.assign(new Error('Invalid settings payload.'), { statusCode: 400 });
      }
      const envUpdates = {};
      let rebuildTranscriber = false;

      if (body.clearApiKey) {
        currentApiKey = '';
        envUpdates.GEMINI_API_KEY = '';
        rebuildTranscriber = true;
        logger.info('Cleared GEMINI_API_KEY from .env for safe sharing.');
      } else if (typeof body.geminiApiKey === 'string' && body.geminiApiKey.trim()) {
        const cleanedKey = body.geminiApiKey.replace(/[\r\n\0]/g, '').trim();
        currentApiKey = cleanedKey;
        envUpdates.GEMINI_API_KEY = currentApiKey;
        rebuildTranscriber = true;
        logger.info('Updated GEMINI_API_KEY.');
      }

      if (typeof body.transcribeModel === 'string' && body.transcribeModel.trim()) {
        const m = normalizeModelId(body.transcribeModel, '');
        if (!isValidModelId(m)) {
          throw Object.assign(new Error('Invalid transcription model ID.'), { statusCode: 400 });
        }
        currentTranscribeModel = m;
        envUpdates.TRANSCRIBE_MODEL = currentTranscribeModel;
        rebuildTranscriber = true;
        logger.info(`Updated TRANSCRIBE_MODEL to ${currentTranscribeModel}.`);
      }

      if (typeof body.summaryModel === 'string' && body.summaryModel.trim()) {
        const m = normalizeModelId(body.summaryModel, '');
        if (!isValidModelId(m)) {
          throw Object.assign(new Error('Invalid summary model ID.'), { statusCode: 400 });
        }
        currentSummaryModel = m;
        envUpdates.SUMMARY_MODEL = currentSummaryModel;
        rebuildTranscriber = true;
        logger.info(`Updated SUMMARY_MODEL to ${currentSummaryModel}.`);
      }

      if (typeof body.transcribeMode === 'string' && body.transcribeMode.trim()) {
        currentTranscribeMode = normalizeTranscribeMode(body.transcribeMode);
        envUpdates.TRANSCRIBE_MODE = currentTranscribeMode;
        rebuildTranscriber = true;
        logger.info(`Updated TRANSCRIBE_MODE to ${currentTranscribeMode}.`);
      }

      if (typeof body.watchDir === 'string' && body.watchDir.trim()) {
        const rawDir = body.watchDir.replace(/[\r\n\0]/g, '').trim();
        const newDir = path.resolve(rawDir);
        if (isDangerousWatchDir(newDir)) {
          throw Object.assign(
            new Error('Refusing to watch a drive root, system, or top-level home folder. Choose a dedicated subfolder.'),
            { statusCode: 400 },
          );
        }
        envUpdates.WATCH_DIR = newDir;
        await watcher.changeWatchDir(newDir);
        await ensureLaunchShortcutInWatchDir(newDir, logger);
      }

      if (rebuildTranscriber) {
        watcher.transcriber = createTranscriber();
      }

      if (typeof body.idleTimeoutMinutes === 'number' && Number.isFinite(body.idleTimeoutMinutes)) {
        const mins = Math.max(0, Math.min(1440, Math.round(body.idleTimeoutMinutes)));
        envUpdates.IDLE_TIMEOUT_MINUTES = String(mins);
        watcher.setIdleTimeoutMinutes(mins);
        logger.info(`Updated idle auto-shutdown to ${mins} minute(s).`);
      }

      if (Object.keys(envUpdates).length > 0) {
        updateEnvFile(config.envPath, envUpdates);
      }
    },
    onBrowseFolder: () => browseWindowsFolder(watcher.watchDir),
    onListModels: () => fetchAvailableModels(currentApiKey),
    onCheckUpdate: () => checkForUpdates({
      appDir: APP_DIR,
      githubRepo: currentGithubRepo,
      githubToken: currentGithubToken,
    }),
    onApplyUpdate: () => applyUpdate({
      appDir: APP_DIR,
      githubRepo: currentGithubRepo,
      githubToken: currentGithubToken,
      logger,
    }),
  });

  try {
    await dashboard.start();
  } catch (err) {
    logger.warn(`Dashboard server could not start on port ${config.dashboardPort}: ${err.message}`);
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  await watcher.start();
  await ensureLaunchShortcutInWatchDir(watcher.watchDir, logger);
}

main().catch((err) => {
  console.error('Fatal error starting lecture transcriber:', err);
  process.exit(1);
});
