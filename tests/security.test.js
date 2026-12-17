import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { DashboardServer } from '../src/dashboardServer.js';
import { ProgressTracker } from '../src/progress.js';
import { sanitizeEnvValue, isDangerousWatchDir, isValidModelId, updateEnvFile } from '../src/config.js';
import { isValidGithubRepo, checkForUpdates, copyTreePreservingUserFiles } from '../src/updater.js';
import { redactSecrets } from '../src/logger.js';
import { isRetryableError } from '../src/transcriber.js';
import { extractMp4AacChunks } from '../src/mp4AacExtractor.js';
import { getUniqueOutputMarkdownPath } from '../src/watcher.js';

function rawHttpRequest({ port, method = 'GET', reqPath = '/', headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: reqPath, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks).toString('utf8'),
        });
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

test('DashboardServer blocks CSRF, invalid Host (DNS rebinding), cross-origin, and non-JSON POSTs', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dash-sec-'));
  const tokenFile = path.join(tempDir, '.session_token');
  const progress = new ProgressTracker({ enableNotifications: false });
  const port = 14889;
  let savedCount = 0;
  let updateApplied = 0;

  const server = new DashboardServer({
    port,
    progress,
    sessionTokenFile: tokenFile,
    onSaveSettings: async () => { savedCount++; },
    onApplyUpdate: async () => { updateApplied++; return { updated: true }; },
  });

  await server.start();
  try {
    assert.equal(fs.existsSync(tokenFile), true, 'Session token file should be written');
    const token = fs.readFileSync(tokenFile, 'utf8').trim();
    assert.ok(token.length >= 32);

    // 1. HTML includes CSP, security headers, injected session token, and no raw innerHTML XSS sinks
    const htmlRes = await rawHttpRequest({ port, reqPath: '/', headers: { Host: `127.0.0.1:${port}` } });
    assert.equal(htmlRes.status, 200);
    assert.ok(htmlRes.headers['content-security-policy']);
    assert.equal(htmlRes.headers['x-frame-options'], 'DENY');
    assert.equal(htmlRes.headers['x-content-type-options'], 'nosniff');
    assert.ok(htmlRes.body.includes(token));
    assert.ok(!htmlRes.body.includes('.innerHTML'));

    // 2. DNS Rebinding: forged Host header must be rejected with 403
    const rebindRes = await rawHttpRequest({
      port,
      reqPath: '/api/status',
      headers: { Host: 'evil.example.com' },
    });
    assert.equal(rebindRes.status, 403);

    // 3. Cross-origin no-cors POST /api/settings (text/plain, no token) must be rejected with 403
    const csrfSettingsRes = await rawHttpRequest({
      port,
      method: 'POST',
      reqPath: '/api/settings',
      headers: {
        Host: `127.0.0.1:${port}`,
        Origin: 'https://evil.example.com',
        'Content-Type': 'text/plain',
      },
      body: JSON.stringify({ watchDir: '/tmp/pwned' }),
    });
    assert.equal(csrfSettingsRes.status, 403);
    assert.equal(savedCount, 0);

    // 4. POST /api/update/apply without X-LT-Token must be rejected with 403
    const csrfUpdateRes = await rawHttpRequest({
      port,
      method: 'POST',
      reqPath: '/api/update/apply',
      headers: { Host: `127.0.0.1:${port}` },
    });
    assert.equal(csrfUpdateRes.status, 403);
    assert.equal(updateApplied, 0);

    // 5. POST /api/settings with valid token but text/plain Content-Type must be rejected with 415
    const wrongCtRes = await rawHttpRequest({
      port,
      method: 'POST',
      reqPath: '/api/settings',
      headers: {
        Host: `127.0.0.1:${port}`,
        'X-LT-Token': token,
        'Content-Type': 'text/plain',
      },
      body: JSON.stringify({ idleTimeoutMinutes: 30 }),
    });
    assert.equal(wrongCtRes.status, 415);

    // 6. Legitimate local POST with valid token + JSON Content-Type succeeds
    const okRes = await rawHttpRequest({
      port,
      method: 'POST',
      reqPath: '/api/settings',
      headers: {
        Host: `127.0.0.1:${port}`,
        Origin: `http://127.0.0.1:${port}`,
        'Sec-Fetch-Site': 'same-origin',
        'X-LT-Token': token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ idleTimeoutMinutes: 30 }),
    });
    assert.equal(okRes.status, 200);
    assert.equal(savedCount, 1);
  } finally {
    await server.stop();
    assert.equal(fs.existsSync(tokenFile), false, 'Session token file should be cleaned up on stop');
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('config validators block .env newline injection, dangerous watchDirs, and invalid model IDs', () => {
  assert.equal(sanitizeEnvValue('abc\nGITHUB_REPO=evil/repo\r\n'), 'abcGITHUB_REPO=evil/repo');
  assert.equal(isValidModelId('gemini-3.5-flash-lite'), true);
  assert.equal(isValidModelId('gemini-transcribe-1'), true);
  assert.equal(isValidModelId('gemini-1\nEVIL=1'), false);
  assert.equal(isValidModelId('bad model with spaces'), false);

  assert.equal(isDangerousWatchDir('/'), true);
  assert.equal(isDangerousWatchDir(os.homedir()), true);
  assert.equal(isDangerousWatchDir('/etc'), true);
  assert.equal(isDangerousWatchDir(path.join(os.homedir(), 'Lectures', 'Math')), false);

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'env-sec-'));
  try {
    const envPath = path.join(tempDir, '.env');
    updateEnvFile(envPath, {
      GEMINI_API_KEY: 'mykey\nINJECTED=evil',
      'bad key': 'ignored',
    });
    const content = fs.readFileSync(envPath, 'utf8');
    assert.equal(content.includes('\nINJECTED='), false);
    assert.equal(content.includes('bad key'), false);
    if (process.platform !== 'win32') {
      const mode = fs.statSync(envPath).mode & 0o777;
      assert.equal(mode, 0o600);
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('updater validates GITHUB_REPO format and skips symlinks while preserving user files', async () => {
  assert.equal(isValidGithubRepo('octocat/lecture-transcriber'), true);
  assert.equal(isValidGithubRepo('../evil/repo'), false);
  assert.equal(isValidGithubRepo('owner/repo?foo=bar'), false);
  assert.equal(isValidGithubRepo('owner/..'), false);

  await assert.rejects(
    () => checkForUpdates({ appDir: '.', githubRepo: '../../evil/repo' }),
    /Invalid GITHUB_REPO/,
  );

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'updater-sec-'));
  try {
    const srcDir = path.join(tempDir, 'src');
    const dstDir = path.join(tempDir, 'dst');
    fs.mkdirSync(srcDir, { recursive: true });
    fs.mkdirSync(dstDir, { recursive: true });

    fs.writeFileSync(path.join(dstDir, '.env'), 'SECRET=keep_me', 'utf8');
    fs.writeFileSync(path.join(srcDir, '.env'), 'SECRET=overwritten', 'utf8');
    fs.writeFileSync(path.join(srcDir, 'app.js'), 'console.log("v2");', 'utf8');
    fs.symlinkSync('/etc/passwd', path.join(srcDir, 'evil_link'));

    copyTreePreservingUserFiles(srcDir, dstDir, true, dstDir);

    assert.equal(fs.readFileSync(path.join(dstDir, '.env'), 'utf8'), 'SECRET=keep_me');
    assert.equal(fs.readFileSync(path.join(dstDir, 'app.js'), 'utf8'), 'console.log("v2");');
    assert.equal(fs.existsSync(path.join(dstDir, 'evil_link')), false, 'Symlinks must be skipped');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('redactSecrets scrubs Gemini API keys, GitHub tokens, and Bearer headers', () => {
  const sample = 'Error x-goog-api-key: AQ.FakeTestToken1234567890abcdefghijklmnop Bearer ghp_1234567890abcdefghij1234567890 AIzaSyD1234567890abcdefghij1234567890';
  const scrubbed = redactSecrets(sample);
  assert.ok(!scrubbed.includes('AQ.FakeTestToken'));
  assert.ok(!scrubbed.includes('ghp_123456'));
  assert.ok(!scrubbed.includes('AIzaSyD123'));
  assert.ok(scrubbed.includes('[REDACTED'));
});

test('isRetryableError fails fast on permanent 4xx errors and retries 429/5xx', () => {
  assert.equal(isRetryableError({ status: 401, message: 'API_KEY_INVALID' }), false);
  assert.equal(isRetryableError({ status: 404, message: 'Model not found' }), false);
  assert.equal(isRetryableError(new Error('HTTP 400 INVALID_ARGUMENT')), false);
  assert.equal(isRetryableError({ status: 429, message: 'RESOURCE_EXHAUSTED' }), true);
  assert.equal(isRetryableError({ status: 503, message: 'UNAVAILABLE' }), true);
  assert.equal(isRetryableError(new Error('ECONNRESET')), true);
});

test('extractMp4AacChunks safely returns null on malformed/oversized MP4 headers without crashing', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp4-malformed-'));
  try {
    const badMp4 = path.join(tempDir, 'malformed.mp4');
    // Craft a moov box claiming a 1GB size in a tiny 32-byte file
    const buf = Buffer.alloc(32);
    buf.writeUInt32BE(0x40000000, 0);
    buf.write('moov', 4, 'ascii');
    fs.writeFileSync(badMp4, buf);

    const result = extractMp4AacChunks(badMp4, path.join(tempDir, 'out'));
    assert.equal(result, null);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('getUniqueOutputMarkdownPath avoids overwriting existing transcripts', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'md-uniq-'));
  try {
    const media = path.join(tempDir, 'Lecture 1.mp4');
    const first = getUniqueOutputMarkdownPath(media);
    assert.equal(path.basename(first), 'Lecture 1 - Transcript.md');
    fs.writeFileSync(first, 'existing transcript', 'utf8');

    const second = getUniqueOutputMarkdownPath(media);
    assert.equal(path.basename(second), 'Lecture 1 - Transcript (2).md');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
