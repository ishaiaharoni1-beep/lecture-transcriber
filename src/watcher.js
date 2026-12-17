import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import chokidar from 'chokidar';
import trash from 'trash';
import { isSupportedMediaFile } from './config.js';
import { extractAudioChunks } from './mp4AacExtractor.js';
import { ProgressTracker } from './progress.js';

const MIN_VALID_MARKDOWN_BYTES = 80;

export function getOutputMarkdownPath(videoPath, outputDir = null) {
  const baseName = path.basename(videoPath, path.extname(videoPath));
  const targetDir = outputDir || path.dirname(videoPath);
  return path.join(targetDir, `${baseName} - Transcript.md`);
}

export function getUniqueOutputMarkdownPath(videoPath, outputDir = null) {
  const baseName = path.basename(videoPath, path.extname(videoPath));
  const targetDir = outputDir || path.dirname(videoPath);
  const initial = path.join(targetDir, `${baseName} - Transcript.md`);
  if (!fs.existsSync(initial)) return initial;
  for (let i = 2; i <= 999; i++) {
    const candidate = path.join(targetDir, `${baseName} - Transcript (${i}).md`);
    if (!fs.existsSync(candidate)) return candidate;
  }
  return path.join(targetDir, `${baseName} - Transcript (${Date.now()}).md`);
}

function canOpenWithoutWriteLock(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r+');
    fs.closeSync(fd);
    return true;
  } catch (err) {
    if (err.code === 'EACCES' || err.code === 'EPERM') {
      try {
        const fd = fs.openSync(filePath, 'r');
        fs.closeSync(fd);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }
}

export async function waitForFileReady(
  filePath,
  { stabilitySeconds = 8, pollIntervalMs = 1000, maxWaitMs = 30 * 60 * 1000, logger = null } = {},
) {
  const requiredStableChecks = Math.max(1, Math.ceil((stabilitySeconds * 1000) / pollIntervalMs));
  let lastSize = -1;
  let stableChecks = 0;
  const startTime = Date.now();

  while (Date.now() - startTime < maxWaitMs) {
    if (!fs.existsSync(filePath)) {
      logger?.warn(`File disappeared before processing: ${filePath}`);
      return false;
    }

    let stat;
    try {
      stat = fs.statSync(filePath);
    } catch {
      return false;
    }

    if (stat.size > 0 && stat.size === lastSize && canOpenWithoutWriteLock(filePath)) {
      stableChecks++;
      if (stableChecks >= requiredStableChecks) {
        return true;
      }
    } else {
      lastSize = stat.size;
      stableChecks = 0;
    }

    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }

  logger?.warn(`Timed out waiting for file to stabilize: ${filePath}`);
  return false;
}

export async function processVideoFile(
  mediaPath,
  {
    transcriber,
    outputDir = null,
    chunkMinutes = 10,
    stabilitySeconds = 8,
    pollIntervalMs = 1000,
    logger = null,
    progress = null,
    queueFileNames = [],
    extractAudio = extractAudioChunks,
    moveToTrash = trash,
  },
) {
  const fileName = path.basename(mediaPath);
  const lectureTitle = path.basename(mediaPath, path.extname(mediaPath));
  const mdPath = getUniqueOutputMarkdownPath(mediaPath, outputDir);
  const tmpMdPath = `${mdPath}.tmp`;

  progress?.startFile(fileName, queueFileNames);
  logger?.info(`Detected lecture recording: "${fileName}". Waiting for file write to complete...`);
  const ready = await waitForFileReady(mediaPath, { stabilitySeconds, pollIntervalMs, logger });
  if (!ready) {
    return { status: 'skipped', reason: 'not_ready' };
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lecture-transcriber-'));

  try {
    progress?.update({ percent: 5, stage: 'Preparing audio for transcription...' });
    logger?.info(`Preparing audio for "${fileName}"...`);
    const { chunks, totalDurationSec } = await extractAudio(mediaPath, tempDir, chunkMinutes, logger);

    if (!chunks || chunks.length === 0) {
      throw new Error(`No audio chunks could be extracted from "${fileName}".`);
    }

    progress?.update({
      percent: 12,
      stage: `Prepared ${chunks.length} audio chunk(s), starting transcription...`,
    });

    const result = await transcriber.transcribeAndSummarize({
      lectureTitle,
      sourceFileName: fileName,
      chunks,
      totalDurationSec,
      onProgress: (info) => progress?.update(info),
    });

    const markdown = typeof result === 'string' ? result : result?.markdown;
    const usage = typeof result === 'object' ? result?.usage : null;

    if (!markdown || Buffer.byteLength(markdown, 'utf8') < MIN_VALID_MARKDOWN_BYTES) {
      throw new Error('Generated Markdown content is unexpectedly short or empty.');
    }

    // Atomic write to target .md file
    fs.mkdirSync(path.dirname(mdPath), { recursive: true });
    fs.writeFileSync(tmpMdPath, markdown, 'utf8');

    const tmpStat = fs.statSync(tmpMdPath);
    if (tmpStat.size < MIN_VALID_MARKDOWN_BYTES) {
      throw new Error('Temporary Markdown file failed integrity size check.');
    }

    fs.renameSync(tmpMdPath, mdPath);

    // Final safety check before moving original recording to Recycle Bin
    if (!fs.existsSync(mdPath) || fs.statSync(mdPath).size < MIN_VALID_MARKDOWN_BYTES) {
      throw new Error('Final Markdown file verification failed; refusing to delete recording.');
    }

    progress?.update({ percent: 98, stage: 'Moving original recording to Trash...' });
    logger?.info(`Saved transcript & summary to "${mdPath}". Moving original recording to Recycle Bin...`);
    let trashed = true;
    try {
      await moveToTrash(mediaPath);
      logger?.info(`Completed "${fileName}"! Recording moved safely to Recycle Bin.`);
    } catch (trashErr) {
      trashed = false;
      logger?.warn(`Transcript was saved to "${mdPath}", but moving "${fileName}" to Recycle Bin failed (file may be locked): ${trashErr.message}`);
    }
    progress?.completeFile(fileName, path.basename(mdPath), usage);

    return { status: 'completed', mdPath, usage, trashed };
  } catch (err) {
    if (fs.existsSync(tmpMdPath)) {
      try {
        fs.unlinkSync(tmpMdPath);
      } catch {
        // Ignore cleanup failure
      }
    }
    progress?.failFile(fileName, err.message || String(err));
    logger?.error(`Failed to process "${fileName}". Original recording was preserved.`, err);
    return { status: 'failed', error: err };
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore temp cleanup failure
    }
  }
}

export class LectureWatcher {
  constructor({
    watchDir,
    outputDir = null,
    watchRecursive = false,
    chunkMinutes = 10,
    stabilitySeconds = 8,
    pollIntervalMs = 1000,
    idleTimeoutMinutes = 60,
    idleTimeoutMs = null,
    onIdleShutdown = null,
    enableNotifications = true,
    statsFile = null,
    transcriber,
    logger = null,
    progress = null,
    extractAudio = extractAudioChunks,
    moveToTrash = trash,
  }) {
    this.watchDir = path.resolve(watchDir);
    this.outputDir = outputDir ? path.resolve(outputDir) : null;
    this.watchRecursive = watchRecursive;
    this.chunkMinutes = chunkMinutes;
    this.stabilitySeconds = stabilitySeconds;
    this.pollIntervalMs = pollIntervalMs;
    this.idleTimeoutMinutes = idleTimeoutMinutes;
    this.idleTimeoutMs = idleTimeoutMs !== null ? idleTimeoutMs : (idleTimeoutMinutes > 0 ? idleTimeoutMinutes * 60 * 1000 : 0);
    this.onIdleShutdown = onIdleShutdown;
    this.transcriber = transcriber;
    this.logger = logger;
    this.extractAudio = extractAudio;
    this.moveToTrash = moveToTrash;
    this.progress = progress || new ProgressTracker({
      watchDir: this.watchDir,
      statsFile,
      logger: this.logger,
      enableNotifications,
    });

    this.queue = [];
    this.trackedPaths = new Set();
    this.processing = false;
    this.watcher = null;
    this.idleTimer = null;
    this.stopped = false;
  }

  _queueNames() {
    return this.queue.map((p) => path.basename(p));
  }

  _clearIdleTimer() {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    this.progress.setIdleDeadline(null);
  }

  _armIdleTimer() {
    this._clearIdleTimer();
    if (this.stopped || this.processing || this.queue.length > 0 || !this.idleTimeoutMs || this.idleTimeoutMs <= 0) {
      return;
    }
    const deadline = Date.now() + this.idleTimeoutMs;
    this.progress.setIdleDeadline(deadline);
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.stopped || this.processing || this.queue.length > 0) return;
      this.logger?.info(`No new files detected for ${this.idleTimeoutMinutes} minute(s). Shutting down to save resources.`);
      this.progress.markIdleShutdown(this.idleTimeoutMinutes);
      if (this.onIdleShutdown) {
        this.onIdleShutdown('IDLE_TIMEOUT');
      }
    }, this.idleTimeoutMs);
    this.idleTimer.unref?.();
  }

  setIdleTimeoutMinutes(minutes) {
    this.idleTimeoutMinutes = Math.max(0, Number(minutes) || 0);
    this.idleTimeoutMs = this.idleTimeoutMinutes > 0 ? this.idleTimeoutMinutes * 60 * 1000 : 0;
    this._armIdleTimer();
  }

  async changeWatchDir(newWatchDir) {
    const resolved = path.resolve(newWatchDir);
    if (resolved === this.watchDir) return;
    if (this.watcher) {
      await this.watcher.close();
      this.watcher = null;
    }
    this.watchDir = resolved;
    this.progress.setWatchDir(resolved);
    await this.start();
  }

  enqueue(filePath) {
    const resolved = path.resolve(filePath);
    if (!isSupportedMediaFile(resolved)) return false;
    if (this.trackedPaths.has(resolved)) return false;

    this._clearIdleTimer();
    this.trackedPaths.add(resolved);
    this.queue.push(resolved);
    this.progress.setQueue(this._queueNames());
    this.logger?.info(`Queued recording for transcription: "${path.basename(resolved)}" (queue size: ${this.queue.length})`);
    this._drainQueue();
    return true;
  }

  async _drainQueue() {
    if (this.processing || this.stopped) return;
    this.processing = true;
    this._clearIdleTimer();

    try {
      while (this.queue.length > 0 && !this.stopped) {
        const nextFile = this.queue.shift();
        this.progress.setQueue(this._queueNames());
        try {
          await processVideoFile(nextFile, {
            transcriber: this.transcriber,
            outputDir: this.outputDir,
            chunkMinutes: this.chunkMinutes,
            stabilitySeconds: this.stabilitySeconds,
            pollIntervalMs: this.pollIntervalMs,
            logger: this.logger,
            progress: this.progress,
            queueFileNames: this._queueNames(),
            extractAudio: this.extractAudio,
            moveToTrash: this.moveToTrash,
          });
        } finally {
          this.trackedPaths.delete(nextFile);
        }
      }
    } finally {
      this.processing = false;
      this._armIdleTimer();
    }
  }

  _scanExistingFiles(dir) {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory() && this.watchRecursive) {
        this._scanExistingFiles(fullPath);
      } else if (entry.isFile() && isSupportedMediaFile(fullPath)) {
        this.enqueue(fullPath);
      }
    }
  }

  async start() {
    this.stopped = false;
    fs.mkdirSync(this.watchDir, { recursive: true });
    if (this.outputDir) {
      fs.mkdirSync(this.outputDir, { recursive: true });
    }

    this.logger?.info(`Watching folder: ${this.watchDir}`);
    if (this.outputDir) {
      this.logger?.info(`Output folder:   ${this.outputDir}`);
    } else {
      this.logger?.info(`Output folder:   Same folder as each recording`);
    }

    this._scanExistingFiles(this.watchDir);

    this.watcher = chokidar.watch(this.watchDir, {
      ignoreInitial: true,
      persistent: true,
      followSymlinks: false,
      depth: this.watchRecursive ? undefined : 0,
      awaitWriteFinish: {
        stabilityThreshold: this.stabilitySeconds * 1000,
        pollInterval: this.pollIntervalMs,
      },
    });

    this.watcher.on('add', (filePath) => this.enqueue(filePath));
    this.watcher.on('error', (err) => this.logger?.error('Watcher error', err));

    await new Promise((resolve) => this.watcher.once('ready', resolve));
    this._armIdleTimer();
    this.logger?.info('Watcher is active and ready for new video/audio recordings.');
  }

  async stop() {
    this.stopped = true;
    this._clearIdleTimer();
    if (this.watcher) {
      await this.watcher.close();
      this.watcher = null;
    }
    this.logger?.info('Watcher stopped.');
  }
}
