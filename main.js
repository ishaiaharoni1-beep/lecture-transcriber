import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { loadConfig, updateEnvFile, normalizeTranscribeMode } from './src/config.js';
import { Logger } from './src/logger.js';
import { ProgressTracker } from './src/progress.js';
import { DashboardServer } from './src/dashboardServer.js';
import { GeminiTranscriber, fetchAvailableModels } from './src/transcriber.js';
import { LectureWatcher } from './src/watcher.js';
import { checkForUpdates, applyUpdate } from './src/updater.js';

const execFileAsync = promisify(execFile);
const APP_DIR = path.dirname(fileURLToPath(import.meta.url));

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
      const content = `#!/bin/bash\n"${macStart}"\n`;
      fs.writeFileSync(cmdPath, content, { encoding: 'utf8', mode: 0o755 });
      logger?.info(`Launch shortcut ready in watch folder: ${cmdPath}`);
    } catch (err) {
      logger?.warn(`Could not create macOS launch shortcut in watch folder: ${err.message}`);
    }
    return;
  }
  if (process.platform !== 'win32') return;
  try {
    const shortcutPath = path.join(watchDir, 'Start Transcriber.lnk').replace(/'/g, "''");
    const vbsPath = path.join(APP_DIR, 'start_tray.vbs').replace(/'/g, "''");
    const appDirEsc = APP_DIR.replace(/'/g, "''");

    const ps = [
      `$ws = New-Object -ComObject WScript.Shell;`,
      `$s = $ws.CreateShortcut('${shortcutPath}');`,
      `$s.TargetPath = 'wscript.exe';`,
      `$s.Arguments = '"${vbsPath}"';`,
      `$s.WorkingDirectory = '${appDirEsc}';`,
      `$s.IconLocation = 'shell32.dll,168';`,
      `$s.Description = 'Launch Automatic Lecture Transcriber and Dashboard';`,
      `$s.Save();`,
    ].join(' ');

    await execFileAsync('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', ps]);
    logger?.info(`Launch shortcut ready in watch folder: ${path.join(watchDir, 'Start Transcriber.lnk')}`);
  } catch (err) {
    logger?.warn(`Could not create launch shortcut in watch folder: ${err.message}`);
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
  const safeInit = String(initialDir || '').replace(/'/g, "''");
  const ps = [
    'Add-Type -AssemblyName System.Windows.Forms;',
    '$d = New-Object System.Windows.Forms.FolderBrowserDialog;',
    "$d.Description = 'Select watch folder for automatic transcription';",
    safeInit ? `$d.SelectedPath = '${safeInit}';` : '',
    'if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.SelectedPath }',
  ].join(' ');

  const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-STA', '-Command', ps]);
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
  let currentGithubRepo = config.githubRepo;
  let currentGithubToken = config.githubToken;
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
    progress,
    logger,
    onShutdown: shutdown,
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
      const envUpdates = {};
      let rebuildTranscriber = false;

      if (body.clearApiKey) {
        currentApiKey = '';
        envUpdates.GEMINI_API_KEY = '';
        rebuildTranscriber = true;
        logger.info('Cleared GEMINI_API_KEY from .env for safe sharing.');
      } else if (typeof body.geminiApiKey === 'string' && body.geminiApiKey.trim()) {
        currentApiKey = body.geminiApiKey.trim();
        envUpdates.GEMINI_API_KEY = currentApiKey;
        rebuildTranscriber = true;
        logger.info('Updated GEMINI_API_KEY.');
      }

      if (typeof body.transcribeModel === 'string' && body.transcribeModel.trim()) {
        currentTranscribeModel = body.transcribeModel.trim();
        envUpdates.TRANSCRIBE_MODEL = currentTranscribeModel;
        rebuildTranscriber = true;
        logger.info(`Updated TRANSCRIBE_MODEL to ${currentTranscribeModel}.`);
      }

      if (typeof body.summaryModel === 'string' && body.summaryModel.trim()) {
        currentSummaryModel = body.summaryModel.trim();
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

      if (typeof body.githubRepo === 'string') {
        currentGithubRepo = body.githubRepo.trim();
        envUpdates.GITHUB_REPO = currentGithubRepo;
      }

      if (rebuildTranscriber) {
        watcher.transcriber = createTranscriber();
      }

      if (typeof body.idleTimeoutMinutes === 'number' && Number.isFinite(body.idleTimeoutMinutes)) {
        const mins = Math.max(0, Math.round(body.idleTimeoutMinutes));
        envUpdates.IDLE_TIMEOUT_MINUTES = String(mins);
        watcher.setIdleTimeoutMinutes(mins);
        logger.info(`Updated idle auto-shutdown to ${mins} minute(s).`);
      }

      if (typeof body.watchDir === 'string' && body.watchDir.trim()) {
        const newDir = path.resolve(body.watchDir.trim());
        envUpdates.WATCH_DIR = newDir;
        await watcher.changeWatchDir(newDir);
        await ensureLaunchShortcutInWatchDir(newDir, logger);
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
