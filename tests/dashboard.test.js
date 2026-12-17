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
