import test from 'node:test';
import assert from 'node:assert/strict';
import { ProgressTracker } from '../src/progress.js';
import { DashboardServer } from '../src/dashboardServer.js';

test('DashboardServer serves Hebrew RTL HTML and live /api/status JSON with token stats and queue', async () => {
  const progress = new ProgressTracker({ enableNotifications: false });
  progress.startFile('שיעור 5.mp4', ['שיעור 6.mp4']);
  progress.update({
    percent: 45,
    stage: 'מתמלל מקטע 4 מתוך 9',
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
    assert.ok(html.includes('dir="rtl"'));
    assert.ok(html.includes('תמלול הרצאות אוטומטי'));

    const statusRes = await fetch(`http://127.0.0.1:${port}/api/status`);
    assert.equal(statusRes.status, 200);
    const data = await statusRes.json();
    assert.equal(data.state, 'processing');
    assert.equal(data.currentFile, 'שיעור 5.mp4');
    assert.equal(data.percent, 45);
    assert.deepEqual(data.queue, ['שיעור 6.mp4']);
    assert.equal(data.currentUsage.totalTokens, 48500);
  } finally {
    await server.stop();
  }
});
