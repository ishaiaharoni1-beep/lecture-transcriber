import fs from 'node:fs';
import os from 'node:os';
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

export function sanitizeEnvValue(value) {
  return String(value ?? '').replace(/[\r\n\0]/g, '').trim();
}

export function isValidModelId(modelId) {
  return typeof modelId === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(modelId.trim());
}

export function isDangerousWatchDir(dirPath) {
  if (!dirPath || typeof dirPath !== 'string') return true;
  const resolved = path.resolve(dirPath);
  const parsed = path.parse(resolved);
  // Drive root such as "/" or "C:\"
  if (resolved === parsed.root) return true;

  const norm = (p) => path.resolve(p).replace(/[\\/]+$/, '').toLowerCase();
  const target = norm(resolved);
  const home = norm(os.homedir());

  if (target === home) return true;

  const blocked = [
    '/users',
    '/home',
    '/system',
    '/applications',
    '/library',
    '/etc',
    '/usr',
    '/var',
    '/bin',
    '/sbin',
    'c:\\users',
    'c:\\windows',
    'c:\\program files',
    'c:\\program files (x86)',
    'c:\\programdata',
  ];
  return blocked.includes(target);
}

export function normalizeModelId(raw, fallback = 'gemini-transcribe-1') {
  const cleaned = String(raw || '')
    .replace(/^models\//i, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
  return cleaned || fallback;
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

  const transcribeModel = normalizeModelId(process.env.TRANSCRIBE_MODEL, 'gemini-transcribe-1');
  const summaryModel = normalizeModelId(process.env.SUMMARY_MODEL || process.env.GEMINI_MODEL, 'gemini-3.5-flash-lite');
  const transcribeMode = normalizeTranscribeMode(process.env.TRANSCRIBE_MODE || 'smart');
  const languageCodes = parseCsvList(process.env.LANGUAGE_CODES || 'he-IL,en-US');
  const customVocabulary = parseCsvList(process.env.CUSTOM_VOCABULARY || '');
  const parsedPort = Number.parseInt(process.env.DASHBOARD_PORT || '4789', 10) || 4789;
  const dashboardPort = Math.min(65535, Math.max(1024, parsedPort));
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

  const sanitizedUpdates = new Map();
  for (const [key, val] of Object.entries(updates || {})) {
    if (!/^[A-Z0-9_]+$/.test(key)) continue;
    sanitizedUpdates.set(key, sanitizeEnvValue(val));
  }

  const remaining = new Map(sanitizedUpdates);
  const updatedLines = lines.map((line) => {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=/);
    if (match && remaining.has(match[1])) {
      const key = match[1];
      const val = remaining.get(key);
      remaining.delete(key);
      return `${key}=${val}`;
    }
    return line;
  });

  for (const [key, val] of remaining.entries()) {
    updatedLines.push(`${key}=${val}`);
  }

  const tmpTarget = `${target}.tmp`;
  fs.writeFileSync(tmpTarget, updatedLines.join('\n'), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpTarget, target);
  if (process.platform !== 'win32') {
    try {
      fs.chmodSync(target, 0o600);
    } catch {
      // Ignore chmod errors on virtual filesystems
    }
  }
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
