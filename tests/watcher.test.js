import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isSupportedMediaFile, isSupportedVideoFile, updateEnvFile } from '../src/config.js';
import { extractAudioChunks } from '../src/mp4AacExtractor.js';
import { processVideoFile, LectureWatcher, getOutputMarkdownPath } from '../src/watcher.js';

test('isSupportedMediaFile accepts video AND audio files and ignores temp/other files', () => {
  assert.equal(isSupportedVideoFile('Lecture 1.mp4'), true);
  assert.equal(isSupportedMediaFile('lecture.MKV'), true);
  assert.equal(isSupportedMediaFile('recording.mov'), true);
  assert.equal(isSupportedMediaFile('audio.mp3'), true);
  assert.equal(isSupportedMediaFile('audio.wav'), true);
  assert.equal(isSupportedMediaFile('audio.m4a'), true);
  assert.equal(isSupportedMediaFile('audio.ogg'), true);
  assert.equal(isSupportedMediaFile('audio.aac'), true);
  assert.equal(isSupportedMediaFile('video.mp4.part'), false);
  assert.equal(isSupportedMediaFile('video.crdownload'), false);
  assert.equal(isSupportedMediaFile('Lecture 1 - Transcript.md'), false);
  assert.equal(isSupportedMediaFile('~$temp.mp4'), false);
});

test('extractAudioChunks passes small audio files (.mp3) directly without ffmpeg', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audio-direct-'));
  try {
    const mp3Path = path.join(tempDir, 'lecture.mp3');
    const outDir = path.join(tempDir, 'out');
    fs.writeFileSync(mp3Path, Buffer.alloc(4096, 0xab));

    const res = await extractAudioChunks(mp3Path, outDir, 10);
    assert.equal(res.method, 'direct-audio');
    assert.equal(res.chunks.length, 1);
    assert.equal(res.chunks[0].mimeType, 'audio/mpeg');
    assert.equal(fs.existsSync(res.chunks[0].path), true);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('LectureWatcher triggers onIdleShutdown when no files arrive within idleTimeoutMs', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'watcher-idle-'));
  let idleReason = null;

  const watcher = new LectureWatcher({
    watchDir: tempDir,
    idleTimeoutMinutes: 1,
    idleTimeoutMs: 120,
    enableNotifications: false,
    onIdleShutdown: (reason) => {
      idleReason = reason;
    },
    transcriber: { async transcribeAndSummarize() { return { markdown: '', usage: null }; } },
  });

  try {
    await watcher.start();
    const deadline = Date.now() + 1500;
    while (Date.now() < deadline && !idleReason) {
      await new Promise((r) => setTimeout(r, 30));
    }
    assert.equal(idleReason, 'IDLE_TIMEOUT');
  } finally {
    await watcher.stop();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('updateEnvFile updates existing keys and preserves comments', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'env-update-'));
  try {
    const envPath = path.join(tempDir, '.env');
    fs.writeFileSync(envPath, '# Header\nGEMINI_API_KEY=old_key\nWATCH_DIR=./old\n', 'utf8');
    updateEnvFile(envPath, { GEMINI_API_KEY: '', WATCH_DIR: 'C:\\NewFolder', IDLE_TIMEOUT_MINUTES: '45' });
    const text = fs.readFileSync(envPath, 'utf8');
    assert.ok(text.includes('# Header'));
    assert.ok(text.includes('GEMINI_API_KEY=\n'));
    assert.ok(text.includes('WATCH_DIR=C:\\NewFolder'));
    assert.ok(text.includes('IDLE_TIMEOUT_MINUTES=45'));
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('processVideoFile writes .md atomically and moves video to trash on success', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'watcher-ok-'));
  try {
    const videoPath = path.join(tempDir, 'Lecture 2.mp4');
    fs.writeFileSync(videoPath, Buffer.alloc(1024, 1));

    const trashed = [];
    const mockTranscriber = {
      async transcribeAndSummarize({ lectureTitle }) {
        return {
          markdown: `# ${lectureTitle}\n\n## Executive Summary\nDetailed summary of the lecture.\n\n---\n\n## Full Transcript\n[00:00] This is the complete transcript of the recorded lecture.`,
          usage: null,
        };
      },
    };
    const mockExtract = async (_v, outDir) => {
      const chunkPath = path.join(outDir, 'chunk_01.aac');
      fs.writeFileSync(chunkPath, Buffer.alloc(32, 0xff));
      return {
        chunks: [{ index: 1, path: chunkPath, startSec: 0, endSec: 60, mimeType: 'audio/aac' }],
        totalDurationSec: 60,
        method: 'mock',
      };
    };

    const res = await processVideoFile(videoPath, {
      transcriber: mockTranscriber,
      stabilitySeconds: 0.05,
      pollIntervalMs: 20,
      extractAudio: mockExtract,
      moveToTrash: async (p) => {
        trashed.push(p);
        fs.unlinkSync(p);
      },
    });

    assert.equal(res.status, 'completed');
    const expectedMd = getOutputMarkdownPath(videoPath);
    assert.equal(path.basename(expectedMd), 'Lecture 2 - Transcript.md');
    assert.equal(fs.existsSync(expectedMd), true);
    assert.equal(fs.existsSync(`${expectedMd}.tmp`), false);
    assert.deepEqual(trashed, [videoPath]);
    assert.equal(fs.existsSync(videoPath), false);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('processVideoFile preserves video and does NOT call trash when transcription fails', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'watcher-fail-'));
  try {
    const videoPath = path.join(tempDir, 'Lecture 3.mp4');
    fs.writeFileSync(videoPath, Buffer.alloc(1024, 2));

    const trashed = [];
    const failingTranscriber = {
      async transcribeAndSummarize() {
        throw new Error('Simulated API error');
      },
    };
    const mockExtract = async (_v, outDir) => {
      const chunkPath = path.join(outDir, 'chunk_01.aac');
      fs.writeFileSync(chunkPath, Buffer.alloc(32, 0xff));
      return {
        chunks: [{ index: 1, path: chunkPath, startSec: 0, endSec: 60, mimeType: 'audio/aac' }],
        totalDurationSec: 60,
        method: 'mock',
      };
    };

    const res = await processVideoFile(videoPath, {
      transcriber: failingTranscriber,
      stabilitySeconds: 0.05,
      pollIntervalMs: 20,
      extractAudio: mockExtract,
      moveToTrash: async (p) => {
        trashed.push(p);
      },
    });

    assert.equal(res.status, 'failed');
    assert.equal(trashed.length, 0);
    assert.equal(fs.existsSync(videoPath), true, 'Original video must remain untouched on error');
    assert.equal(fs.existsSync(getOutputMarkdownPath(videoPath)), false);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('LectureWatcher detects newly saved video, creates .md, and trashes video', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'watcher-live-'));
  const trashed = [];

  const mockTranscriber = {
    async transcribeAndSummarize({ lectureTitle }) {
      return {
        markdown: `# ${lectureTitle}\n\n## Executive Summary\nAutomatic summary of the lecture.\n\n---\n\n## Full Transcript\n[00:00] Welcome to today's lecture on game theory and economics.`,
        usage: null,
      };
    },
  };
  const mockExtract = async (_v, outDir) => {
    const chunkPath = path.join(outDir, 'chunk_01.aac');
    fs.writeFileSync(chunkPath, Buffer.alloc(32, 0xff));
    return {
      chunks: [{ index: 1, path: chunkPath, startSec: 0, endSec: 60, mimeType: 'audio/aac' }],
      totalDurationSec: 60,
      method: 'mock',
    };
  };

  const watcher = new LectureWatcher({
    watchDir: tempDir,
    stabilitySeconds: 0.1,
    pollIntervalMs: 30,
    enableNotifications: false,
    transcriber: mockTranscriber,
    extractAudio: mockExtract,
    moveToTrash: async (p) => {
      trashed.push(p);
      fs.unlinkSync(p);
    },
  });

  try {
    await watcher.start();

    fs.writeFileSync(path.join(tempDir, 'ignored.mp4.part'), Buffer.alloc(256, 0));
    const videoPath = path.join(tempDir, 'Lecture 4.mp4');
    fs.writeFileSync(videoPath, Buffer.alloc(512, 3));

    const expectedMd = getOutputMarkdownPath(videoPath);
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline && (!fs.existsSync(expectedMd) || trashed.length === 0)) {
      await new Promise((r) => setTimeout(r, 50));
    }

    assert.equal(fs.existsSync(expectedMd), true, 'Expected .md transcript to be created');
    assert.deepEqual(trashed, [videoPath]);
    assert.equal(fs.existsSync(path.join(tempDir, 'ignored.mp4.part')), true, 'Temp .part file should be ignored');
  } finally {
    await watcher.stop();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('LectureWatcher pause() and resume() suspend active job and complete cleanly', async () => {
  const { ProgressTracker } = await import('../src/progress.js');
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'watcher-pause-'));
  const progress = new ProgressTracker({ enableNotifications: false });
  const trashed = [];
  let reachedBarrier = false;
  let resumedAfterBarrier = false;

  const mockTranscriber = {
    async transcribeAndSummarize({ lectureTitle, jobControl }) {
      reachedBarrier = true;
      // Give the test a brief moment to invoke pause()
      await new Promise((r) => setTimeout(r, 80));
      await jobControl.waitIfPaused();
      jobControl.checkCancelled();
      resumedAfterBarrier = true;
      return {
        markdown: `# ${lectureTitle}\n\n## Summary\nPaused and resumed cleanly.\n\n## Transcript\n[00:00] Complete lecture text after resuming.`,
        usage: null,
      };
    },
  };
  const mockExtract = async (_v, outDir) => {
    const chunkPath = path.join(outDir, 'chunk_01.aac');
    fs.writeFileSync(chunkPath, Buffer.alloc(32, 0xff));
    return {
      chunks: [{ index: 1, path: chunkPath, startSec: 0, endSec: 60, mimeType: 'audio/aac' }],
      totalDurationSec: 60,
      method: 'mock',
    };
  };

  const watcher = new LectureWatcher({
    watchDir: tempDir,
    stabilitySeconds: 0.05,
    pollIntervalMs: 20,
    enableNotifications: false,
    progress,
    transcriber: mockTranscriber,
    extractAudio: mockExtract,
    moveToTrash: async (p) => {
      trashed.push(p);
      fs.unlinkSync(p);
    },
  });

  try {
    await watcher.start();
    const videoPath = path.join(tempDir, 'Lecture Pause.mp4');
    fs.writeFileSync(videoPath, Buffer.alloc(512, 5));

    // Wait until transcription enters the barrier
    const deadline1 = Date.now() + 3000;
    while (Date.now() < deadline1 && !reachedBarrier) {
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.equal(reachedBarrier, true);

    const pRes = watcher.pause();
    assert.equal(pRes.paused, true);
    assert.equal(progress.getSnapshot().state, 'paused');

    // Confirm it stays paused and does not advance past barrier
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(resumedAfterBarrier, false);

    const rRes = watcher.resume();
    assert.equal(rRes.paused, false);

    const expectedMd = getOutputMarkdownPath(videoPath);
    const deadline2 = Date.now() + 3000;
    while (Date.now() < deadline2 && (!fs.existsSync(expectedMd) || trashed.length === 0)) {
      await new Promise((r) => setTimeout(r, 30));
    }
    assert.equal(resumedAfterBarrier, true);
    assert.equal(fs.existsSync(expectedMd), true);
    assert.deepEqual(trashed, [videoPath]);
  } finally {
    await watcher.stop();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('LectureWatcher cancelCurrentJob() aborts job, preserves original video, and logs cancelled', async () => {
  const { ProgressTracker } = await import('../src/progress.js');
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'watcher-cancel-'));
  const progress = new ProgressTracker({ enableNotifications: false });
  const trashed = [];
  let inJob = false;

  const mockTranscriber = {
    async transcribeAndSummarize({ jobControl }) {
      inJob = true;
      for (let i = 0; i < 40; i++) {
        await jobControl.waitIfPaused();
        jobControl.checkCancelled();
        await new Promise((r) => setTimeout(r, 25));
      }
      return { markdown: '# Should never be written', usage: null };
    },
  };
  const mockExtract = async (_v, outDir) => {
    const chunkPath = path.join(outDir, 'chunk_01.aac');
    fs.writeFileSync(chunkPath, Buffer.alloc(32, 0xff));
    return {
      chunks: [{ index: 1, path: chunkPath, startSec: 0, endSec: 60, mimeType: 'audio/aac' }],
      totalDurationSec: 60,
      method: 'mock',
    };
  };

  const watcher = new LectureWatcher({
    watchDir: tempDir,
    stabilitySeconds: 0.05,
    pollIntervalMs: 20,
    enableNotifications: false,
    progress,
    transcriber: mockTranscriber,
    extractAudio: mockExtract,
    moveToTrash: async (p) => {
      trashed.push(p);
      fs.unlinkSync(p);
    },
  });

  try {
    await watcher.start();
    const videoPath = path.join(tempDir, 'Lecture Cancel.mp4');
    fs.writeFileSync(videoPath, Buffer.alloc(512, 9));

    const deadline1 = Date.now() + 3000;
    while (Date.now() < deadline1 && !inJob) {
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.equal(inJob, true);

    const cRes = watcher.cancelCurrentJob();
    assert.equal(cRes.cancelled, true);

    // Wait until watcher returns to idle
    const deadline2 = Date.now() + 3000;
    while (Date.now() < deadline2 && progress.getSnapshot().state !== 'idle') {
      await new Promise((r) => setTimeout(r, 25));
    }

    assert.equal(progress.getSnapshot().state, 'idle');
    assert.equal(fs.existsSync(videoPath), true, 'Original video MUST remain untouched after cancellation');
    assert.equal(fs.existsSync(getOutputMarkdownPath(videoPath)), false, 'Cancelled job must not write .md');
    assert.equal(trashed.length, 0, 'Cancelled job must never trash the video');
    assert.equal(progress.getSnapshot().history[0]?.status, 'cancelled');
  } finally {
    await watcher.stop();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

