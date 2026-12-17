import test from 'node:test';
import assert from 'node:assert/strict';
import { ProgressTracker } from '../src/progress.js';
import { DashboardServer } from '../src/dashboardServer.js';

test('DashboardServer serves English HTML and live /api/status JSON with token stats and queue', async () => {
  const progress = new ProgressTracker({ enableNotifications: false });
  progress.startFile('Lecture 5.mp4', ['Lecture 6.mp4']);
  progress.update({
    percent: 45,
    stage: 'Transcribing chunk 4 of 9',
    detail: '30:00–40:00',
    usage: {
      transcribeInputTokens: 45000,
      transcribeOutputTokens: 3500,
      summaryInputTokens: 0,
      summaryOutputTokens: 0,
      totalInputTokens: 45000,
      totalOutputTokens: 3500,
      totalTokens: 48500,
      apiRequests: 3,
      estimatedCostUsd: 0.0825,
    },
  });

  const port = 14789;
  const server = new DashboardServer({ port, progress });
  await server.start();

  try {
    const htmlRes = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes('lang="en"'));
    assert.ok(html.includes('Automatic Lecture Transcriber'));

    const statusRes = await fetch(`http://127.0.0.1:${port}/api/status`);
    assert.equal(statusRes.status, 200);
    const data = await statusRes.json();
    assert.equal(data.state, 'processing');
    assert.equal(data.currentFile, 'Lecture 5.mp4');
    assert.equal(data.percent, 45);
    assert.equal(typeof data.eta, 'string');
    assert.ok(data.etaSeconds > 0);
    assert.deepEqual(data.queue, ['Lecture 6.mp4']);
    assert.equal(data.currentUsage.totalTokens, 48500);
  } finally {
    await server.stop();
  }
});

test('ProgressTracker calculates live chunk-based ETA accurately and clears it on completion', () => {
  const progress = new ProgressTracker({ enableNotifications: false });
  progress.startFile('Lecture 7.mp4');
  // Simulate 4 chunks where 2 completed in 60 seconds (30s/chunk -> 2 remaining * 30s + 15s summary = 75s)
  const t0 = 1_700_000_000_000;
  progress.startedAt = t0;
  progress.transcriptionStartedAt = t0;
  progress.totalChunks = 4;
  progress.chunksCompleted = 2;
  progress.lastChunkProgressAt = t0 + 60_000;
  progress.phase = 'transcribing';
  progress.percent = 48;

  const remAtCheckpoint = progress.getEstimatedRemainingMs(t0 + 60_000);
  assert.equal(remAtCheckpoint, 75_000);

  // 10 seconds later during chunk 3, ETA should tick down smoothly to 65s
  const remTenSecLater = progress.getEstimatedRemainingMs(t0 + 70_000);
  assert.equal(remTenSecLater, 65_000);

  // Idle after completion returns null ETA
  progress.completeFile('Lecture 7.mp4', 'Lecture 7 - Transcript.md');
  assert.equal(progress.getEstimatedRemainingMs(), null);
  assert.equal(progress.getSnapshot().eta, null);
});

test('ProgressTracker preserves accurate ETA across pause and resume intervals', () => {
  const progress = new ProgressTracker({ enableNotifications: false });
  progress.startFile('Lecture 8.mp4');
  const t0 = Date.now() - 60_000;
  progress.startedAt = t0;
  progress.transcriptionStartedAt = t0;
  progress.totalChunks = 4;
  progress.chunksCompleted = 2;
  progress.lastChunkProgressAt = t0 + 60_000;
  progress.phase = 'transcribing';
  progress.percent = 48;

  progress.setPaused(true);
  const snapPaused = progress.getSnapshot();
  assert.equal(snapPaused.state, 'paused');
  assert.equal(snapPaused.paused, true);

  // Simulate 50 seconds paused
  progress.pausedAt = Date.now() - 50_000;
  progress.setPaused(false);
  const snapResumed = progress.getSnapshot();
  assert.equal(snapResumed.state, 'processing');
  assert.equal(snapResumed.paused, false);
  // Active elapsed time for 2 chunks should still be ~60s (NOT 110s), so remaining ETA stays ~75s (<= 85s)
  assert.ok(snapResumed.etaSeconds >= 65 && snapResumed.etaSeconds <= 85, `Expected ~75s ETA, got ${snapResumed.etaSeconds}s`);
});

test('DashboardServer serves PNG/ICO icons, standalone manifest, and CSRF-protected job controls', async () => {
  const progress = new ProgressTracker({ enableNotifications: false });
  const calls = [];
  const port = 14791;
  const server = new DashboardServer({
    port,
    appVersion: '1.5.0',
    progress,
    sessionToken: 'test-token-v150',
    onPauseJob: () => { calls.push('pause'); return { paused: true }; },
    onResumeJob: () => { calls.push('resume'); return { paused: false }; },
    onCancelJob: () => { calls.push('cancel'); return { cancelled: true }; },
    onExportPdf: () => { calls.push('export-pdf'); return { launched: true }; },
  });
  await server.start();

  try {
    // 1. /icon.png returns valid PNG signature
    const pngRes = await fetch(`http://127.0.0.1:${port}/icon.png`);
    assert.equal(pngRes.status, 200);
    assert.equal(pngRes.headers.get('content-type'), 'image/png');
    const pngBuf = Buffer.from(await pngRes.arrayBuffer());
    assert.deepEqual([...pngBuf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);

    // 2. /favicon.ico returns valid ICO header
    const icoRes = await fetch(`http://127.0.0.1:${port}/favicon.ico`);
    assert.equal(icoRes.status, 200);
    assert.equal(icoRes.headers.get('content-type'), 'image/x-icon');
    const icoBuf = Buffer.from(await icoRes.arrayBuffer());
    assert.deepEqual([...icoBuf.subarray(0, 6)], [0, 0, 1, 0, 1, 0]);

    // 3. /manifest.json returns standalone app manifest
    const manRes = await fetch(`http://127.0.0.1:${port}/manifest.json`);
    assert.equal(manRes.status, 200);
    const man = await manRes.json();
    assert.equal(man.display, 'standalone');
    assert.equal(man.icons[0].src, '/icon.png');

    // 4. Job control POST routes reject missing CSRF token
    for (const ep of ['/api/job/pause', '/api/job/resume', '/api/job/cancel', '/api/export-pdf']) {
      const noTok = await fetch(`http://127.0.0.1:${port}${ep}`, { method: 'POST' });
      assert.equal(noTok.status, 403, `${ep} must reject missing CSRF token`);
    }

    // 5. Job control POST routes succeed with valid CSRF token
    const headers = { 'X-LT-Token': 'test-token-v150' };
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/job/pause`, { method: 'POST', headers })).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/job/resume`, { method: 'POST', headers })).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/job/cancel`, { method: 'POST', headers })).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/export-pdf`, { method: 'POST', headers })).status, 200);
    assert.deepEqual(calls, ['pause', 'resume', 'cancel', 'export-pdf']);
  } finally {
    await server.stop();
  }
});

