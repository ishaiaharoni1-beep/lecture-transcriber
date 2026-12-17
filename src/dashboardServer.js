import http from 'node:http';

const DASHBOARD_HTML = `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Lecture Transcriber – Dashboard</title>
  <style>
    :root {
      --bg: #0f172a;
      --card: #1e293b;
      --card-border: #334155;
      --text: #f1f5f9;
      --muted: #94a3b8;
      --accent: #38bdf8;
      --accent2: #818cf8;
      --green: #22c55e;
      --red: #ef4444;
      --amber: #f59e0b;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
      background: var(--bg);
      color: var(--text);
      padding: 24px;
      line-height: 1.5;
    }
    .container { max-width: 960px; margin: 0 auto; display: grid; gap: 18px; }
    header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 12px;
    }
    h1 { font-size: 1.45rem; font-weight: 700; display: flex; align-items: center; gap: 10px; }
    .header-right { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 6px 14px;
      border-radius: 999px;
      font-size: 0.88rem;
      font-weight: 600;
      border: 1px solid var(--card-border);
      background: var(--card);
    }
    .dot { width: 10px; height: 10px; border-radius: 50%; display: inline-block; }
    .dot.idle { background: var(--green); box-shadow: 0 0 8px var(--green); }
    .dot.processing { background: var(--accent); box-shadow: 0 0 10px var(--accent); animation: pulse 1.2s infinite; }
    .dot.error { background: var(--red); box-shadow: 0 0 8px var(--red); }
    .dot.sleeping { background: var(--amber); }
    @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
    .card {
      background: var(--card);
      border: 1px solid var(--card-border);
      border-radius: 14px;
      padding: 20px;
    }
    .card h2 {
      font-size: 1.05rem;
      margin-bottom: 14px;
      color: #e2e8f0;
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
    }
    .muted { color: var(--muted); font-size: 0.88rem; }
    .progress-wrap {
      background: #0f172a;
      border-radius: 999px;
      height: 18px;
      overflow: hidden;
      margin: 12px 0;
      border: 1px solid var(--card-border);
    }
    .progress-bar {
      height: 100%;
      width: 0%;
      background: linear-gradient(90deg, var(--accent), var(--accent2));
      transition: width 0.4s ease;
    }
    .progress-meta {
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      font-size: 0.92rem;
    }
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 12px;
    }
    .stat-box {
      background: #0f172a;
      border: 1px solid var(--card-border);
      border-radius: 10px;
      padding: 14px;
    }
    .stat-label { font-size: 0.8rem; color: var(--muted); margin-bottom: 4px; }
    .stat-value { font-size: 1.35rem; font-weight: 700; color: var(--text); }
    .stat-sub { font-size: 0.78rem; color: var(--muted); margin-top: 2px; }
    .queue-list { list-style: none; display: grid; gap: 8px; }
    .queue-item {
      background: #0f172a;
      border: 1px solid var(--card-border);
      border-radius: 8px;
      padding: 10px 14px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 0.92rem;
    }
    table { width: 100%; border-collapse: collapse; font-size: 0.88rem; }
    th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid var(--card-border); }
    th { color: var(--muted); font-weight: 600; }
    .badge-ok { color: var(--green); font-weight: 600; }
    .badge-err { color: var(--red); font-weight: 600; }
    details summary { cursor: pointer; color: var(--accent); font-size: 0.92rem; user-select: none; font-weight: 600; }
    pre {
      margin-top: 12px;
      background: #020617;
      border: 1px solid var(--card-border);
      border-radius: 8px;
      padding: 12px;
      font-size: 0.78rem;
      max-height: 260px;
      overflow: auto;
      color: #cbd5e1;
      white-space: pre-wrap;
    }
    .path-chip {
      font-family: Consolas, monospace;
      font-size: 0.8rem;
      color: var(--muted);
      background: #0f172a;
      padding: 8px 12px;
      border-radius: 8px;
      border: 1px solid var(--card-border);
      overflow-x: auto;
    }
    .error-box {
      margin-top: 10px;
      padding: 10px 14px;
      border-radius: 8px;
      background: rgba(239, 68, 68, 0.12);
      border: 1px solid rgba(239, 68, 68, 0.4);
      color: #fecaca;
      font-size: 0.88rem;
    }
    .form-grid { display: grid; gap: 14px; margin-top: 14px; }
    .field { display: grid; gap: 6px; }
    .field label { font-size: 0.88rem; color: #cbd5e1; font-weight: 600; }
    .input-row { display: flex; gap: 8px; flex-wrap: wrap; }
    input[type="text"], input[type="password"], input[type="number"], select {
      flex: 1;
      min-width: 220px;
      background: #0f172a;
      color: var(--text);
      border: 1px solid var(--card-border);
      border-radius: 8px;
      padding: 9px 12px;
      font-size: 0.9rem;
    }
    button {
      background: var(--accent);
      color: #0f172a;
      border: none;
      border-radius: 8px;
      padding: 9px 16px;
      font-weight: 700;
      font-size: 0.88rem;
      cursor: pointer;
    }
    button:hover { opacity: 0.9; }
    button.secondary {
      background: #334155;
      color: var(--text);
    }
    button.danger {
      background: rgba(239, 68, 68, 0.2);
      color: #fca5a5;
      border: 1px solid rgba(239, 68, 68, 0.45);
    }
    .save-msg { font-size: 0.86rem; min-height: 1.2em; }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <h1>🎙️ Automatic Lecture Transcriber</h1>
      <div class="header-right">
        <span class="muted" id="idleCountdown"></span>
        <button type="button" class="secondary" id="updateBtn" style="padding: 6px 12px; font-size: 0.82rem;">🔄 Check for Updates</button>
        <div class="pill">
          <span id="statusDot" class="dot idle"></span>
          <span id="statusText">Connecting...</span>
        </div>
      </div>
    </header>

    <div class="path-chip" id="watchDir">Watch folder: ...</div>

    <section class="card">
      <h2>
        <span>Current Job (Video &amp; Audio)</span>
        <span class="muted" id="elapsedText"></span>
      </h2>
      <div id="currentFileLabel" style="font-size: 1.05rem; font-weight: 600;">No active file – waiting for new video or audio recordings</div>
      <div class="progress-wrap"><div id="progressBar" class="progress-bar"></div></div>
      <div class="progress-meta">
        <span id="stageText" class="muted">Idle</span>
        <span id="percentText" style="font-weight: 700;">0%</span>
      </div>
      <div id="errorBox" class="error-box" style="display:none;"></div>
    </section>

    <section class="card">
      <h2>
        <span>Queued Recordings</span>
        <span class="muted" id="queueCount">0 files</span>
      </h2>
      <ul id="queueList" class="queue-list">
        <li class="muted">No files waiting in queue.</li>
      </ul>
    </section>

    <section class="card">
      <h2>
        <span>API Usage (Exact Server Token Counts)</span>
        <span class="muted" id="activeModelsLabel">gemini-transcribe-1 + gemini-3.5-flash-lite</span>
      </h2>
      <div class="stats-grid">
        <div class="stat-box">
          <div class="stat-label">Current Lecture Tokens</div>
          <div class="stat-value" id="curTokens">0</div>
          <div class="stat-sub" id="curTokensSub">In: 0 | Out: 0</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">Total Cumulative Tokens</div>
          <div class="stat-value" id="totTokens">0</div>
          <div class="stat-sub" id="totTokensSub">In: 0 | Out: 0</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">Total API Requests</div>
          <div class="stat-value" id="totRequests">0</div>
          <div class="stat-sub">Free tier limit: 300/day</div>
        </div>
        <div class="stat-box">
          <div class="stat-label">Est. Cost (Paid Tier)</div>
          <div class="stat-value" id="totCost">$0.000</div>
          <div class="stat-sub">$0 on Free Tier</div>
        </div>
      </div>
    </section>

    <section class="card">
      <details id="settingsDetails">
        <summary>⚙️ Settings (Models, Speaker Diarization, Watch Folder &amp; API Key)</summary>
        <div class="form-grid">
          <div class="field">
            <label>Watch Folder (Hot Folder for Video &amp; Audio):</label>
            <div class="input-row">
              <input type="text" id="watchDirInput" placeholder="C:\\path\\to\\lectures" />
              <button type="button" class="secondary" id="browseBtn">Browse...</button>
            </div>
          </div>

          <div class="field">
            <label>Gemini API Key (<span id="apiKeyStatus" class="muted"></span>):</label>
            <div class="input-row">
              <input type="password" id="apiKeyInput" placeholder="Paste a new API key (leave blank to keep current)" />
              <button type="button" class="danger" id="clearKeyBtn">Clear Key Before Sharing</button>
            </div>
          </div>

          <div class="field">
            <label>Transcription Model (select or type any future model ID):</label>
            <div class="input-row">
              <input type="text" id="transcribeModelInput" list="transcribeModelsList" placeholder="gemini-transcribe-1" />
              <datalist id="transcribeModelsList">
                <option value="gemini-transcribe-1"></option>
                <option value="gemini-3.5-flash-lite"></option>
                <option value="gemini-3.8-flash"></option>
              </datalist>
            </div>
          </div>

          <div class="field">
            <label>Summary Model (select or type any future model ID):</label>
            <div class="input-row">
              <input type="text" id="summaryModelInput" list="summaryModelsList" placeholder="gemini-3.5-flash-lite" />
              <datalist id="summaryModelsList">
                <option value="gemini-3.5-flash-lite"></option>
                <option value="gemini-3.8-flash"></option>
                <option value="gemini-3.6-flash"></option>
                <option value="gemini-3.1-flash-lite"></option>
                <option value="gemini-4-hydrogen"></option>
                <option value="gemini-4-neon"></option>
              </datalist>
            </div>
          </div>

          <div class="field">
            <label>Transcription &amp; Speaker Diarization Mode:</label>
            <div class="input-row">
              <select id="transcribeModeSelect">
                <option value="diarize_smart">Hybrid (Recommended): Speaker Diarization + Light Cleanup</option>
                <option value="diarize_verbatim">Speaker Diarization + Timestamps (Verbatim)</option>
                <option value="smart">Smart Clean Transcript (No Speaker Diarization)</option>
              </select>
            </div>
          </div>

          <div class="field">
            <label>GitHub Repository for 1-Click Updates (optional, e.g. owner/repo):</label>
            <div class="input-row">
              <input type="text" id="githubRepoInput" placeholder="owner/lecture-transcriber" />
            </div>
          </div>

          <div class="field">
            <label>Auto-Shutdown After Idle Minutes (0 = never stop):</label>
            <div class="input-row">
              <input type="number" id="idleMinutesInput" min="0" max="1440" value="60" style="max-width: 140px;" />
              <button type="button" id="saveSettingsBtn">Save &amp; Apply</button>
            </div>
          </div>

          <div class="save-msg" id="saveMsg"></div>
        </div>
      </details>
    </section>

    <section class="card">
      <h2>Recent Transcriptions</h2>
      <table>
        <thead>
          <tr>
            <th>File</th>
            <th>Status</th>
            <th>Elapsed</th>
            <th>Tokens</th>
            <th>Date</th>
          </tr>
        </thead>
        <tbody id="historyBody">
          <tr><td colspan="5" class="muted">No completed transcriptions yet.</td></tr>
        </tbody>
      </table>
    </section>

    <section class="card">
      <details>
        <summary>Live System Log (Advanced)</summary>
        <pre id="logsPre"></pre>
      </details>
    </section>
  </div>

  <script>
    const fmt = (n) => Number(n || 0).toLocaleString('en-US');

    async function loadSettings() {
      try {
        const res = await fetch('/api/settings', { cache: 'no-store' });
        if (!res.ok) return;
        const s = await res.json();
        document.getElementById('watchDirInput').value = s.watchDir || '';
        document.getElementById('idleMinutesInput').value = s.idleTimeoutMinutes ?? 60;
        document.getElementById('transcribeModelInput').value = s.transcribeModel || 'gemini-transcribe-1';
        document.getElementById('summaryModelInput').value = s.summaryModel || 'gemini-3.5-flash-lite';
        document.getElementById('transcribeModeSelect').value = s.transcribeMode || 'diarize_smart';
        document.getElementById('githubRepoInput').value = s.githubRepo || '';
        document.getElementById('activeModelsLabel').textContent =
          (s.transcribeModel || 'gemini-transcribe-1') + ' (' + (s.transcribeMode || 'diarize_smart') + ') + ' + (s.summaryModel || 'gemini-3.5-flash-lite');
        document.getElementById('apiKeyStatus').textContent = s.hasApiKey
          ? ('Configured: ' + s.maskedApiKey)
          : 'Not set';
      } catch {}
    }

    document.getElementById('updateBtn').addEventListener('click', async () => {
      const btn = document.getElementById('updateBtn');
      btn.disabled = true;
      btn.textContent = '🔄 Checking...';
      try {
        const res = await fetch('/api/update/check', { cache: 'no-store' });
        const d = await res.json();
        if (!res.ok || d.error) {
          alert('Update check failed: ' + (d.error || res.status));
        } else if (!d.configured) {
          alert(d.message + '\\nYou can configure a GitHub repository in Settings.');
        } else if (!d.hasUpdate) {
          alert('You are up to date! (' + d.remoteCommit + ')');
        } else if (confirm('Update available (' + d.remoteCommit + ': ' + d.commitMessage + ').\\nInstall now? Your .env and usage history will be preserved.')) {
          btn.textContent = '⬇️ Updating...';
          const upRes = await fetch('/api/update/apply', { method: 'POST' });
          const upData = await upRes.json();
          if (upRes.ok) {
            alert('Updated to ' + upData.commit + '!\\nRight-click the tray icon -> "Restart Service" to apply.');
          } else {
            alert('Update failed: ' + (upData.error || upRes.status));
          }
        }
      } catch {
        alert('Network error while checking for updates.');
      } finally {
        btn.disabled = false;
        btn.textContent = '🔄 Check for Updates';
      }
    });

    document.getElementById('browseBtn').addEventListener('click', async () => {
      const msg = document.getElementById('saveMsg');
      msg.textContent = 'Opening folder picker...';
      try {
        const res = await fetch('/api/browse-folder', { method: 'POST' });
        const d = await res.json();
        if (d.path) {
          document.getElementById('watchDirInput').value = d.path;
          msg.textContent = 'Folder selected – click "Save & Apply" to activate.';
        } else {
          msg.textContent = '';
        }
      } catch {
        msg.textContent = 'Could not open folder picker; you can paste the path manually.';
      }
    });

    document.getElementById('clearKeyBtn').addEventListener('click', async () => {
      if (!confirm('Clear GEMINI_API_KEY from .env? (Useful before sharing this folder with someone else)')) return;
      const msg = document.getElementById('saveMsg');
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clearApiKey: true }),
      });
      if (res.ok) {
        document.getElementById('apiKeyInput').value = '';
        msg.style.color = '#86efac';
        msg.textContent = 'API key cleared from .env. Safe to share!';
        loadSettings();
      }
    });

    document.getElementById('saveSettingsBtn').addEventListener('click', async () => {
      const msg = document.getElementById('saveMsg');
      const payload = {
        watchDir: document.getElementById('watchDirInput').value.trim(),
        transcribeModel: document.getElementById('transcribeModelInput').value.trim(),
        summaryModel: document.getElementById('summaryModelInput').value.trim(),
        transcribeMode: document.getElementById('transcribeModeSelect').value,
        githubRepo: document.getElementById('githubRepoInput').value.trim(),
        idleTimeoutMinutes: Number(document.getElementById('idleMinutesInput').value),
      };
      const newKey = document.getElementById('apiKeyInput').value.trim();
      if (newKey) payload.geminiApiKey = newKey;

      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await res.json();
      if (res.ok) {
        document.getElementById('apiKeyInput').value = '';
        msg.style.color = '#86efac';
        msg.textContent = 'Settings saved and applied! ("Start Transcriber" shortcut updated in watch folder)';
        loadSettings();
        refresh();
      } else {
        msg.style.color = '#fca5a5';
        msg.textContent = 'Failed to save: ' + (d.error || res.status);
      }
    });

    async function refresh() {
      try {
        const res = await fetch('/api/status', { cache: 'no-store' });
        const d = await res.json();

        document.getElementById('watchDir').textContent = 'Watch folder: ' + (d.watchDir || '');

        const dot = document.getElementById('statusDot');
        const statusText = document.getElementById('statusText');
        dot.className = 'dot ' + d.state;
        if (d.state === 'processing') {
          statusText.textContent = 'Transcribing (' + Math.round(d.percent) + '%)';
          document.title = Math.round(d.percent) + '% – ' + (d.currentFile || 'Lecture Transcriber');
        } else if (d.state === 'error') {
          statusText.textContent = 'Last job failed';
          document.title = 'Error – Lecture Transcriber';
        } else {
          statusText.textContent = 'Active & Waiting';
          document.title = 'Lecture Transcriber – Dashboard';
        }

        const idleEl = document.getElementById('idleCountdown');
        if (d.idleDeadline && d.state !== 'processing') {
          const minsLeft = Math.max(0, Math.ceil((new Date(d.idleDeadline).getTime() - Date.now()) / 60000));
          idleEl.textContent = 'Auto-stop in ' + minsLeft + 'm idle';
        } else {
          idleEl.textContent = '';
        }

        document.getElementById('currentFileLabel').textContent = d.currentFile
          ? '🎬 ' + d.currentFile
          : 'No active file – waiting for new video or audio recordings';
        document.getElementById('progressBar').style.width = (d.state === 'processing' ? d.percent : 0) + '%';
        document.getElementById('percentText').textContent = (d.state === 'processing' ? Math.round(d.percent) : 0) + '%';
        document.getElementById('stageText').textContent = d.detail ? (d.stage + ' (' + d.detail + ')') : d.stage;
        document.getElementById('elapsedText').textContent = d.state === 'processing' ? ('Elapsed: ' + d.elapsed) : '';

        const errBox = document.getElementById('errorBox');
        if (d.lastError && d.state === 'error') {
          errBox.style.display = 'block';
          errBox.textContent = 'Error on ' + d.lastError.fileName + ': ' + d.lastError.message + ' (original recording preserved)';
        } else {
          errBox.style.display = 'none';
        }

        const q = d.queue || [];
        document.getElementById('queueCount').textContent = q.length + (q.length === 1 ? ' file' : ' files');
        const qList = document.getElementById('queueList');
        qList.innerHTML = q.length
          ? q.map((name, idx) => '<li class="queue-item"><span>' + (idx + 1) + '. ' + name + '</span><span class="muted">Queued</span></li>').join('')
          : '<li class="muted">No files waiting in queue.</li>';

        const cu = d.currentUsage || {};
        const tu = d.totalUsage || {};
        document.getElementById('curTokens').textContent = fmt(cu.totalTokens);
        document.getElementById('curTokensSub').textContent = 'In: ' + fmt(cu.totalInputTokens) + ' | Out: ' + fmt(cu.totalOutputTokens);
        document.getElementById('totTokens').textContent = fmt(tu.totalTokens);
        document.getElementById('totTokensSub').textContent = 'In: ' + fmt(tu.totalInputTokens) + ' | Out: ' + fmt(tu.totalOutputTokens);
        document.getElementById('totRequests').textContent = fmt(tu.apiRequests);
        document.getElementById('totCost').textContent = '$' + Number(tu.estimatedCostUsd || 0).toFixed(3);

        const hist = d.history || [];
        const tbody = document.getElementById('historyBody');
        tbody.innerHTML = hist.length
          ? hist.map((h) => {
              const dt = new Date(h.completedAt).toLocaleString();
              const badge = h.status === 'completed'
                ? '<span class="badge-ok">Done ✓</span>'
                : '<span class="badge-err">Error ✗</span>';
              const tok = h.usage ? fmt(h.usage.totalTokens) : '-';
              return '<tr><td>' + h.fileName + '</td><td>' + badge + '</td><td>' + (h.elapsed || '-') + '</td><td>' + tok + '</td><td class="muted">' + dt + '</td></tr>';
            }).join('')
          : '<tr><td colspan="5" class="muted">No completed transcriptions yet.</td></tr>';

        document.getElementById('logsPre').textContent = (d.recentLogs || []).join('\\n');
      } catch {
        document.getElementById('statusDot').className = 'dot error';
        document.getElementById('statusText').textContent = 'Service stopped (click "Start Transcriber" to resume)';
      }
    }

    loadSettings();
    refresh();
    setInterval(refresh, 1500);
  </script>
</body>
</html>`;

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 100_000) reject(new Error('Request body too large'));
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

export class DashboardServer {
  constructor({
    port = 4789,
    progress,
    logger = null,
    onShutdown = null,
    getSettings = null,
    onSaveSettings = null,
    onBrowseFolder = null,
    onCheckUpdate = null,
    onApplyUpdate = null,
  }) {
    this.port = port;
    this.progress = progress;
    this.logger = logger;
    this.onShutdown = onShutdown;
    this.getSettings = getSettings;
    this.onSaveSettings = onSaveSettings;
    this.onBrowseFolder = onBrowseFolder;
    this.onCheckUpdate = onCheckUpdate;
    this.onApplyUpdate = onApplyUpdate;
    this.server = null;
  }

  async start() {
    this.server = http.createServer(async (req, res) => {
      try {
        if (req.url === '/api/status' && req.method === 'GET') {
          const snapshot = this.progress.getSnapshot();
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify(snapshot));
          return;
        }

        if (req.url === '/api/settings' && req.method === 'GET') {
          const settings = this.getSettings ? this.getSettings() : {};
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify(settings));
          return;
        }

        if (req.url === '/api/settings' && req.method === 'POST') {
          const body = await readJsonBody(req);
          if (this.onSaveSettings) {
            await this.onSaveSettings(body);
          }
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: true }));
          return;
        }

        if (req.url === '/api/browse-folder' && req.method === 'POST') {
          const selected = this.onBrowseFolder ? await this.onBrowseFolder() : null;
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ path: selected || null }));
          return;
        }

        if (req.url === '/api/update/check' && req.method === 'GET') {
          const info = this.onCheckUpdate ? await this.onCheckUpdate() : { configured: false, message: 'Updater unavailable.' };
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify(info));
          return;
        }

        if (req.url === '/api/update/apply' && req.method === 'POST') {
          const result = this.onApplyUpdate ? await this.onApplyUpdate() : { updated: false };
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(result));
          return;
        }

        if (req.url === '/api/shutdown' && req.method === 'POST') {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: true }));
          if (this.onShutdown) {
            setTimeout(() => this.onShutdown('DASHBOARD_EXIT'), 100);
          }
          return;
        }

        if (req.url === '/' || req.url === '/index.html') {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(DASHBOARD_HTML);
          return;
        }

        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: err.message || String(err) }));
      }
    });

    await new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(this.port, '127.0.0.1', () => {
        this.server.removeListener('error', reject);
        resolve();
      });
    });

    this.logger?.info(`Dashboard available at http://127.0.0.1:${this.port}`);
  }

  async stop() {
    if (!this.server) return;
    await new Promise((resolve) => this.server.close(() => resolve()));
    this.server = null;
  }
}
