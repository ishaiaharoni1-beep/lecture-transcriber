import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

export const SUPPORTED_VIDEO_EXTENSIONS = new Set([
  '.mp4',
  '.mkv',
  '.mov',
  '.avi',
  '.webm',
  '.m4v',
]);

export const SUPPORTED_AUDIO_EXTENSIONS = new Set([
  '.mp3',
  '.wav',
  '.m4a',
  '.aac',
  '.ogg',
  '.flac',
  '.opus',
  '.wma',
]);

export const SUPPORTED_MEDIA_EXTENSIONS = new Set([
  ...SUPPORTED_VIDEO_EXTENSIONS,
  ...SUPPORTED_AUDIO_EXTENSIONS,
]);

export const IGNORED_TEMP_EXTENSIONS = new Set([
  '.tmp',
  '.part',
  '.crdownload',
  '.download',
  '.partial',
]);

export const VALID_TRANSCRIBE_MODES = new Set([
  'smart',
  'diarize_verbatim',
  'diarize_smart',
  'verbatim',
]);

function parseCsvList(value) {
  if (!value) return [];
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function normalizeTranscribeMode(raw) {
  const val = String(raw || 'smart').trim().toLowerCase();
  if (val === 'verbatim') return 'diarize_verbatim';
  return VALID_TRANSCRIBE_MODES.has(val) ? val : 'smart';
}

export function loadConfig(envPath = undefined) {
  const resolvedEnvPath = path.resolve(envPath || './.env');
  dotenv.config({ path: resolvedEnvPath, override: true });

  const watchDir = path.resolve(process.env.WATCH_DIR || './inbox');
  const rawOutputDir = (process.env.OUTPUT_DIR || '').trim();
  const outputDir = rawOutputDir ? path.resolve(rawOutputDir) : null;

  const chunkMinutes = Math.max(1, Number.parseInt(process.env.CHUNK_MINUTES || '10', 10) || 10);
  const stabilitySeconds = Math.max(1, Number.parseInt(process.env.STABILITY_SECONDS || '8', 10) || 8);
  const idleTimeoutMinutes = Math.max(0, Number.parseInt(process.env.IDLE_TIMEOUT_MINUTES ?? '60', 10));
  const watchRecursive = String(process.env.WATCH_RECURSIVE || 'true').toLowerCase() === 'true';

  const transcribeModel = (process.env.TRANSCRIBE_MODEL || 'gemini-transcribe-1').trim();
  const summaryModel = (process.env.SUMMARY_MODEL || process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim();
  const transcribeMode = normalizeTranscribeMode(process.env.TRANSCRIBE_MODE || 'smart');
  const languageCodes = parseCsvList(process.env.LANGUAGE_CODES || 'he-IL,en-US');
  const customVocabulary = parseCsvList(process.env.CUSTOM_VOCABULARY || '');
  const dashboardPort = Math.max(1024, Number.parseInt(process.env.DASHBOARD_PORT || '4789', 10) || 4789);
  const enableNotifications = String(process.env.ENABLE_NOTIFICATIONS || 'true').toLowerCase() !== 'false';
  const githubRepo = (process.env.GITHUB_REPO || '').trim();
  const githubToken = (process.env.GITHUB_TOKEN || '').trim();

  return {
    envPath: resolvedEnvPath,
    geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
    transcribeModel,
    transcribeMode,
    languageCodes,
    customVocabulary,
    summaryModel,
    watchDir,
    outputDir,
    chunkMinutes,
    stabilitySeconds,
    idleTimeoutMinutes: Number.isFinite(idleTimeoutMinutes) ? idleTimeoutMinutes : 60,
    watchRecursive,
    dashboardPort,
    enableNotifications,
    githubRepo,
    githubToken,
    logFile: path.resolve(process.env.LOG_FILE || './watcher.log'),
    statsFile: path.resolve(process.env.STATS_FILE || './usage_stats.json'),
  };
}

export function updateEnvFile(envPath, updates) {
  const target = path.resolve(envPath || './.env');
  let lines = [];
  if (fs.existsSync(target)) {
    lines = fs.readFileSync(target, 'utf8').split(/\r?\n/);
  }

  const remaining = new Map(Object.entries(updates));
  const updatedLines = lines.map((line) => {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=/);
    if (match && remaining.has(match[1])) {
      const key = match[1];
      const val = remaining.get(key);
      remaining.delete(key);
      return `${key}=${val ?? ''}`;
    }
    return line;
  });

  for (const [key, val] of remaining.entries()) {
    updatedLines.push(`${key}=${val ?? ''}`);
  }

  fs.writeFileSync(target, updatedLines.join('\n'), 'utf8');
}

export function isSupportedMediaFile(filePath) {
  const base = path.basename(filePath);
  if (!base || base.startsWith('.') || base.startsWith('~$')) {
    return false;
  }
  const ext = path.extname(base).toLowerCase();
  if (IGNORED_TEMP_EXTENSIONS.has(ext)) {
    return false;
  }
  return SUPPORTED_MEDIA_EXTENSIONS.has(ext);
}

export const isSupportedVideoFile = isSupportedMediaFile;
