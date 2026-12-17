import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';

const DASHBOARD_HTML = `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Lecture Transcriber – Dashboard</title>
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='15' fill='%23388bfd'/%3E%3Crect x='8' y='13' width='3' height='6' rx='1' fill='white'/%3E%3Crect x='13' y='8' width='3' height='16' rx='1' fill='white'/%3E%3Crect x='18' y='11' width='3' height='10' rx='1' fill='white'/%3E%3Crect x='23' y='14' width='3' height='4' rx='1' fill='white'/%3E%3C/svg%3E" />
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
    th, td { text-align: start; padding: 10px 8px; border-bottom: 1px solid var(--card-border); }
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
      direction: ltr;
      text-align: left;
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
      direction: ltr;
      text-align: left;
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
    input[type="text"], input[type="password"] { direction: ltr; text-align: left; }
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
    button.secondary { background: #334155; color: var(--text); }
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
      <h1 id="appTitle">🎙️ Automatic Lecture Transcriber</h1>
      <div class="header-right">
        <span class="muted" id="idleCountdown"></span>
        <button type="button" class="secondary" id="langBtn" style="padding: 6px 10px; font-size: 0.8rem;">🌐</button>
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
        <span data-i18n="currentJob">Current Job (Video &amp; Audio)</span>
        <span style="display:flex; gap:12px; align-items:center; flex-wrap:wrap; font-size:0.88rem; font-weight:600;">
          <span class="muted" id="elapsedText"></span>
          <span id="etaText" style="color: var(--accent);"></span>
        </span>
      </h2>
      <div id="currentFileLabel" style="font-size: 1.05rem; font-weight: 600;">No active file</div>
      <div class="progress-wrap"><div id="progressBar" class="progress-bar"></div></div>
      <div class="progress-meta">
        <span id="stageText" class="muted">Idle</span>
        <span id="percentText" style="font-weight: 700;">0%</span>
      </div>
      <div id="errorBox" class="error-box" style="display:none;"></div>
    </section>

    <section class="card">
      <h2>
        <span data-i18n="queuedTitle">Queued Recordings</span>
        <span class="muted" id="queueCount">0</span>
      </h2>
      <ul id="queueList" class="queue-list"></ul>
    </section>

    <section class="card">
      <h2>
        <span data-i18n="apiUsageTitle">API Usage (Exact Server Token Counts)</span>
        <span class="muted" id="activeModelsLabel">gemini-transcribe-1 + gemini-3.5-flash-lite</span>
      </h2>
      <div class="stats-grid">
        <div class="stat-box">
          <div class="stat-label" data-i18n="curTokensLbl">Current Lecture Tokens</div>
          <div class="stat-value" id="curTokens">0</div>
          <div class="stat-sub" id="curTokensSub">In: 0 | Out: 0</div>
        </div>
        <div class="stat-box">
          <div class="stat-label" data-i18n="totTokensLbl">Total Cumulative Tokens</div>
          <div class="stat-value" id="totTokens">0</div>
          <div class="stat-sub" id="totTokensSub">In: 0 | Out: 0</div>
        </div>
        <div class="stat-box">
          <div class="stat-label" data-i18n="totReqLbl">Total API Requests</div>
          <div class="stat-value" id="totRequests">0</div>
          <div class="stat-sub" data-i18n="freeLimit">Free tier limit: 300/day</div>
        </div>
        <div class="stat-box">
          <div class="stat-label" data-i18n="estCostLbl">Est. Cost (Paid Tier)</div>
          <div class="stat-value" id="totCost">$0.000</div>
          <div class="stat-sub" data-i18n="freeCost">$0 on Free Tier</div>
        </div>
      </div>
    </section>

    <section class="card">
      <details id="settingsDetails">
        <summary data-i18n="settingsSummary">⚙️ Settings (Models, Speaker Diarization, Watch Folder &amp; API Key)</summary>
        <div class="form-grid">
          <div class="field">
            <label data-i18n="watchDirLbl">Watch Folder (Hot Folder for Video &amp; Audio):</label>
            <div class="input-row">
              <input type="text" id="watchDirInput" placeholder="C:\\path\\to\\lectures" />
              <button type="button" class="secondary" id="browseBtn" data-i18n="browseBtn">Browse...</button>
            </div>
          </div>

          <div class="field">
            <label><span data-i18n="apiKeyLbl">Gemini API Key</span> (<span id="apiKeyStatus" class="muted"></span>):</label>
            <div class="input-row">
              <input type="password" id="apiKeyInput" />
              <button type="button" class="danger" id="clearKeyBtn" data-i18n="clearKeyBtn">Clear Key Before Sharing</button>
            </div>
          </div>

          <div class="field">
            <label data-i18n="transcribeModelLbl">Transcription Model (select or type any model ID):</label>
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
            <label data-i18n="summaryModelLbl">Summary Model (select or type any model ID):</label>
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
            <label data-i18n="modeLbl">Transcription &amp; Speaker Diarization Mode:</label>
            <div class="input-row">
              <select id="transcribeModeSelect">
                <option value="diarize_smart" data-i18n="modeDiarizeSmart">Hybrid (Recommended): Speaker Diarization + Light Cleanup</option>
                <option value="diarize_verbatim" data-i18n="modeDiarizeVerbatim">Speaker Diarization + Timestamps (Verbatim)</option>
                <option value="smart" data-i18n="modeSmart">Smart Clean Transcript (No Speaker Diarization)</option>
              </select>
            </div>
          </div>

          <div class="field">
            <label data-i18n="githubRepoLbl">GitHub Repository for 1-Click Updates (read-only for security; edit .env to change):</label>
            <div class="input-row">
              <input type="text" id="githubRepoInput" readonly style="opacity: 0.72; cursor: not-allowed;" />
            </div>
          </div>

          <div class="field">
            <label data-i18n="idleLbl">Auto-Shutdown After Idle Minutes (0 = never stop):</label>
            <div class="input-row">
              <input type="number" id="idleMinutesInput" min="0" max="1440" value="60" style="max-width: 140px;" />
              <button type="button" id="saveSettingsBtn" data-i18n="saveBtn">Save &amp; Apply</button>
            </div>
          </div>

          <div class="save-msg" id="saveMsg"></div>
        </div>
      </details>
    </section>

    <section class="card">
      <h2 data-i18n="historyTitle">Recent Transcriptions</h2>
      <table>
        <thead>
          <tr>
            <th data-i18n="colFile">File</th>
            <th data-i18n="colStatus">Status</th>
            <th data-i18n="colElapsed">Elapsed</th>
            <th data-i18n="colTokens">Tokens</th>
            <th data-i18n="colDate">Date</th>
          </tr>
        </thead>
        <tbody id="historyBody"></tbody>
      </table>
    </section>

    <section class="card">
      <details>
        <summary data-i18n="logsSummary">Live System Log (Advanced)</summary>
        <pre id="logsPre"></pre>
      </details>
    </section>
  </div>

  <script>
    const I18N = {
      en: {
        dir: 'ltr',
        langToggle: '🌐 עברית',
        appTitle: '🎙️ Automatic Lecture Transcriber',
        pageTitle: 'Lecture Transcriber – Dashboard',
        updateBtn: '🔄 Check for Updates',
        checking: '🔄 Checking...',
        updating: '⬇️ Updating...',
        watchFolderPrefix: 'Watch folder: ',
        currentJob: 'Current Job (Video & Audio)',
        noActiveFile: 'No active file – waiting for new video or audio recordings',
        queuedTitle: 'Queued Recordings',
        queueEmpty: 'No files waiting in queue.',
        queuedBadge: 'Queued',
        filesCount: (n) => n + (n === 1 ? ' file' : ' files'),
        apiUsageTitle: 'API Usage (Exact Server Token Counts)',
        curTokensLbl: 'Current Lecture Tokens',
        totTokensLbl: 'Total Cumulative Tokens',
        totReqLbl: 'Total API Requests',
        freeLimit: 'Free tier limit: 300/day',
        estCostLbl: 'Est. Cost (Paid Tier)',
        freeCost: '$0 on Free Tier',
        inOut: (i, o) => 'In: ' + i + ' | Out: ' + o,
        settingsSummary: '⚙️ Settings (Models, Speaker Diarization, Watch Folder & API Key)',
        watchDirLbl: 'Watch Folder (Hot Folder for Video & Audio):',
        browseBtn: 'Browse...',
        apiKeyLbl: 'Gemini API Key',
        apiKeyPlaceholder: 'Paste a new API key (leave blank to keep current)',
        apiKeySet: (m) => 'Configured: ' + m,
        apiKeyUnset: 'Not set',
        clearKeyBtn: 'Clear Key Before Sharing',
        transcribeModelLbl: 'Transcription Model (select or type any model ID):',
        summaryModelLbl: 'Summary Model (select or type any model ID):',
        modeLbl: 'Transcription & Speaker Diarization Mode:',
        modeDiarizeSmart: 'Hybrid (Recommended): Speaker Diarization + Light Cleanup',
        modeDiarizeVerbatim: 'Speaker Diarization + Timestamps (Verbatim)',
        modeSmart: 'Smart Clean Transcript (No Speaker Diarization)',
        githubRepoLbl: 'GitHub Repository for 1-Click Updates (locked for security; edit .env to change):',
        idleLbl: 'Auto-Shutdown After Idle Minutes (0 = never stop):',
        saveBtn: 'Save & Apply',
        historyTitle: 'Recent Transcriptions',
        historyEmpty: 'No completed transcriptions yet.',
        colFile: 'File',
        colStatus: 'Status',
        colElapsed: 'Elapsed',
        colTokens: 'Tokens',
        colDate: 'Date',
        logsSummary: 'Live System Log (Advanced)',
        statusActive: 'Active & Waiting',
        statusProcessing: (p) => 'Transcribing (' + p + '%)',
        statusError: 'Last job failed',
        statusStopped: 'Service stopped (click "Start Transcriber" to resume)',
        idleCountdown: (m) => 'Auto-stop in ' + m + 'm idle',
        elapsedPrefix: 'Elapsed: ',
        etaPrefix: 'Est. remaining: ~',
        etaCalculating: 'Estimating time left...',
        doneBadge: 'Done ✓',
        errBadge: 'Error ✗',
        savedOk: 'Settings saved and applied! ("Start Transcriber" shortcut updated in watch folder)',
        clearedOk: 'API key cleared from .env. Safe to share!',
        confirmClear: 'Clear GEMINI_API_KEY from .env? (Useful before sharing this folder)',
        upToDate: (c) => 'You are up to date! (' + c + ')',
        confirmUpdate: (c, m) => 'Update available (' + c + ': ' + m + ').\\nInstall now? Your .env and usage history will be preserved.',
        updatedOk: (c) => 'Updated to ' + c + '!\\nRight-click the tray icon -> "Restart Service" to apply.',
      },
      he: {
        dir: 'rtl',
        langToggle: '🌐 EN',
        appTitle: '🎙️ תמלול הרצאות אוטומטי',
        pageTitle: 'תמלול הרצאות אוטומטי – לוח בקרה',
        updateBtn: '🔄 בדוק עדכונים',
        checking: '🔄 בודק...',
        updating: '⬇️ מעדכן...',
        watchFolderPrefix: 'תיקיית מעקב: ',
        currentJob: 'עיבוד נוכחי (ווידיאו ואודיו)',
        noActiveFile: 'אין קובץ בעיבוד כרגע – ממתין להקלטות ווידיאו או אודיו בתיקייה',
        queuedTitle: 'קבצים שזוהו וממתינים בתור',
        queueEmpty: 'אין קבצים ממתינים בתור כרגע.',
        queuedBadge: 'ממתין בתור',
        filesCount: (n) => n + ' קבצים',
        apiUsageTitle: 'שימוש ב-API (טוקנים מדויקים מהשרת)',
        curTokensLbl: 'טוקנים בהרצאה הנוכחית',
        totTokensLbl: 'סה"כ טוקנים מצטבר',
        totReqLbl: 'בקשות API מצטברות',
        freeLimit: 'מכסה חינמית: 300/יום',
        estCostLbl: 'עלות משוערת (ברובד בתשלום)',
        freeCost: '0 ₪ ברובד החינמי',
        inOut: (i, o) => 'קלט: ' + i + ' | פלט: ' + o,
        settingsSummary: '⚙️ הגדרות (מודלים, חלוקה לדוברים, תיקיית מעקב ומפתח API)',
        watchDirLbl: 'תיקיית המעקב (התיקייה החמה לווידיאו ואודיו):',
        browseBtn: 'בחר תיקייה...',
        apiKeyLbl: 'מפתח Gemini API',
        apiKeyPlaceholder: 'הדבק מפתח חדש (השאר ריק לשמירת הקיים)',
        apiKeySet: (m) => 'מוגדר: ' + m,
        apiKeyUnset: 'לא מוגדר',
        clearKeyBtn: 'נקה מפתח לפני שיתוף',
        transcribeModelLbl: 'מודל תמלול (בחר מהרשימה או הקלד שם מודל חדש):',
        summaryModelLbl: 'מודל סיכום (בחר מהרשימה או הקלד שם מודל חדש):',
        modeLbl: 'מצב תמלול וחלוקה לדוברים:',
        modeDiarizeSmart: 'משולב (מומלץ): חלוקה לדוברים + ניקוי קל וזיהוי מרצה/סטודנט',
        modeDiarizeVerbatim: 'חלוקה לדוברים + חותמות זמן (verbatim מילה במילה)',
        modeSmart: 'תמלול חכם נקי (ללא חלוקה לדוברים)',
        githubRepoLbl: 'מאגר GitHub לעדכונים בלחיצה (נעול לאבטחה; לשינוי יש לערוך ישירות ב-.env):',
        idleLbl: 'כיבוי אוטומטי לאחר דקות ללא קבצים (0 = ללא כיבוי):',
        saveBtn: 'שמור והחל שינויים',
        historyTitle: 'היסטוריית תמלולים אחרונים',
        historyEmpty: 'עדיין לא הושלמו תמלולים.',
        colFile: 'קובץ',
        colStatus: 'מצב',
        colElapsed: 'זמן עיבוד',
        colTokens: 'טוקנים',
        colDate: 'תאריך',
        logsSummary: 'הצג לוג מערכת חי (מתקדם)',
        statusActive: 'פעיל וממתין לקבצים',
        statusProcessing: (p) => 'מתמלל כעת (' + p + '%)',
        statusError: 'שגיאה בעיבוד האחרון',
        statusStopped: 'השירות כבוי כרגע (לחץ על "Start Transcriber" להפעלה מחדש)',
        idleCountdown: (m) => 'כיבוי אוטומטי בעוד ' + m + ' דק\\' ללא קבצים',
        elapsedPrefix: 'זמן שעבר: ',
        etaPrefix: 'זמן משוער לסיום: ~',
        etaCalculating: 'מחשב זמן לסיום...',
        doneBadge: 'הושלם ✓',
        errBadge: 'שגיאה ✗',
        savedOk: 'ההגדרות נשמרו והוחלו בהצלחה! (קיצור הדרך בתיקייה עודכן)',
        clearedOk: 'מפתח ה-API נוקה מ-.env בהצלחה! עכשיו בטוח לשתף.',
        confirmClear: 'למחוק את מפתח ה-API מקובץ .env? (שימושי לפני שיתוף התיקייה)',
        upToDate: (c) => 'הגרסה שלך מעודכנת! (' + c + ')',
        confirmUpdate: (c, m) => 'נמצא עדכון חדש (' + c + ': ' + m + ').\\nלהתקין עכשיו? ה-.env וההיסטוריה שלך יישמרו.',
        updatedOk: (c) => 'העדכון הותקן בהצלחה (' + c + ')!\\nקליק ימני על האייקון במגש -> "הפעל מחדש שירות".',
      },
    };

    const SESSION_TOKEN = '__LT_SESSION_TOKEN__';
    const INITIAL_BOOT_ID = '__LT_BOOT_ID__';
    const authHeaders = (json = false) => {
      const h = { 'X-LT-Token': SESSION_TOKEN };
      if (json) h['Content-Type'] = 'application/json';
      return h;
    };

    const detectLang = () => {
      const saved = localStorage.getItem('lt_lang');
      if (saved === 'he' || saved === 'en') return saved;
      const nav = (navigator.language || 'en').toLowerCase();
      return nav.startsWith('he') ? 'he' : 'en';
    };

    let currentLang = detectLang();
    const t = () => I18N[currentLang];
    const fmt = (n) => Number(n || 0).toLocaleString('en-US');

    function applyLanguage() {
      const tr = t();
      document.documentElement.lang = currentLang;
      document.documentElement.dir = tr.dir;
      document.getElementById('appTitle').textContent = tr.appTitle;
      document.getElementById('langBtn').textContent = tr.langToggle;
      document.getElementById('updateBtn').textContent = tr.updateBtn;
      document.getElementById('apiKeyInput').placeholder = tr.apiKeyPlaceholder;
      document.querySelectorAll('[data-i18n]').forEach((el) => {
        const key = el.getAttribute('data-i18n');
        if (typeof tr[key] === 'string') el.textContent = tr[key];
      });
    }

    document.getElementById('langBtn').addEventListener('click', () => {
      currentLang = currentLang === 'he' ? 'en' : 'he';
      localStorage.setItem('lt_lang', currentLang);
      applyLanguage();
      loadSettings();
      refreshOnce();
    });

    async function loadModels() {
      try {
        const res = await fetch('/api/models', { cache: 'no-store' });
        if (!res.ok) return;
        const d = await res.json();
        const fillList = (id, items) => {
          if (!Array.isArray(items) || items.length === 0) return;
          const dl = document.getElementById(id);
          dl.replaceChildren();
          for (const m of items) {
            const opt = document.createElement('option');
            opt.value = String(m);
            dl.appendChild(opt);
          }
        };
        fillList('transcribeModelsList', d.transcribeModels);
        fillList('summaryModelsList', d.summaryModels);
      } catch {}
    }

    async function loadSettings() {
      try {
        const res = await fetch('/api/settings', { cache: 'no-store' });
        if (!res.ok) return;
        const s = await res.json();
        const tr = t();
        document.getElementById('watchDirInput').value = s.watchDir || '';
        document.getElementById('idleMinutesInput').value = s.idleTimeoutMinutes ?? 60;
        document.getElementById('transcribeModelInput').value = s.transcribeModel || 'gemini-transcribe-1';
        document.getElementById('summaryModelInput').value = s.summaryModel || 'gemini-3.5-flash-lite';
        document.getElementById('transcribeModeSelect').value = s.transcribeMode || 'diarize_smart';
        document.getElementById('githubRepoInput').value = s.githubRepo || '';
        document.getElementById('activeModelsLabel').textContent =
          (s.transcribeModel || 'gemini-transcribe-1') + ' (' + (s.transcribeMode || 'diarize_smart') + ') + ' + (s.summaryModel || 'gemini-3.5-flash-lite');
        document.getElementById('apiKeyStatus').textContent = s.hasApiKey
          ? tr.apiKeySet(s.maskedApiKey)
          : tr.apiKeyUnset;
      } catch {}
    }

    document.getElementById('updateBtn').addEventListener('click', async () => {
      const btn = document.getElementById('updateBtn');
      const tr = t();
      btn.disabled = true;
      btn.textContent = tr.checking;
      try {
        const res = await fetch('/api/update/check', { cache: 'no-store' });
        const d = await res.json();
        if (!res.ok || d.error) {
          alert(d.error || ('HTTP ' + res.status));
        } else if (!d.configured) {
          alert(d.message);
        } else if (!d.hasUpdate) {
          alert(tr.upToDate('v' + (d.remoteVersion || d.localVersion) + ' · ' + d.remoteCommit));
        } else if (confirm(tr.confirmUpdate('v' + (d.remoteVersion || '?') + ' · ' + d.remoteCommit, d.commitMessage))) {
          btn.textContent = tr.updating;
          const upRes = await fetch('/api/update/apply', { method: 'POST', headers: authHeaders(false) });
          const upData = await upRes.json();
          if (upRes.ok) {
            alert(tr.updatedOk(upData.commit));
          } else {
            alert(upData.error || ('HTTP ' + upRes.status));
          }
        }
      } catch {
        alert('Network error');
      } finally {
        btn.disabled = false;
        btn.textContent = t().updateBtn;
      }
    });

    document.getElementById('browseBtn').addEventListener('click', async () => {
      const msg = document.getElementById('saveMsg');
      try {
        const res = await fetch('/api/browse-folder', { method: 'POST', headers: authHeaders(false) });
        const d = await res.json();
        if (d.path) {
          document.getElementById('watchDirInput').value = d.path;
        }
      } catch {
        msg.textContent = '';
      }
    });

    document.getElementById('clearKeyBtn').addEventListener('click', async () => {
      const tr = t();
      if (!confirm(tr.confirmClear)) return;
      const msg = document.getElementById('saveMsg');
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ clearApiKey: true }),
      });
      if (res.ok) {
        document.getElementById('apiKeyInput').value = '';
        msg.style.color = '#86efac';
        msg.textContent = tr.clearedOk;
        loadSettings();
      }
    });

    document.getElementById('saveSettingsBtn').addEventListener('click', async () => {
      const msg = document.getElementById('saveMsg');
      const tr = t();
      const payload = {
        watchDir: document.getElementById('watchDirInput').value.trim(),
        transcribeModel: document.getElementById('transcribeModelInput').value.trim(),
        summaryModel: document.getElementById('summaryModelInput').value.trim(),
        transcribeMode: document.getElementById('transcribeModeSelect').value,
        idleTimeoutMinutes: Number(document.getElementById('idleMinutesInput').value),
      };
      const newKey = document.getElementById('apiKeyInput').value.trim();
      if (newKey) payload.geminiApiKey = newKey;

      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify(payload),
      });
      const d = await res.json();
      if (res.ok) {
        document.getElementById('apiKeyInput').value = '';
        msg.style.color = '#86efac';
        msg.textContent = tr.savedOk;
        loadSettings();
        refreshOnce();
      } else {
        msg.style.color = '#fca5a5';
        msg.textContent = d.error || ('HTTP ' + res.status);
      }
    });

    async function refreshOnce() {
      const tr = t();
      try {
        const res = await fetch('/api/status', { cache: 'no-store' });
        const d = await res.json();
        if (d.bootId && INITIAL_BOOT_ID && d.bootId !== INITIAL_BOOT_ID) {
          window.location.reload();
          return;
        }

        document.getElementById('watchDir').textContent = tr.watchFolderPrefix + (d.watchDir || '');

        const dot = document.getElementById('statusDot');
        const statusText = document.getElementById('statusText');
        const safeState = ['idle', 'processing', 'error', 'sleeping'].includes(d.state) ? d.state : 'idle';
        dot.className = 'dot ' + safeState;
        if (d.state === 'processing') {
          statusText.textContent = tr.statusProcessing(Math.round(d.percent));
          document.title = Math.round(d.percent) + '% – ' + (d.currentFile || tr.pageTitle);
        } else if (d.state === 'error') {
          statusText.textContent = tr.statusError;
          document.title = tr.statusError + ' – ' + tr.pageTitle;
        } else {
          statusText.textContent = tr.statusActive;
          document.title = tr.pageTitle;
        }

        const idleEl = document.getElementById('idleCountdown');
        if (d.idleDeadline && d.state !== 'processing') {
          const minsLeft = Math.max(0, Math.ceil((new Date(d.idleDeadline).getTime() - Date.now()) / 60000));
          idleEl.textContent = tr.idleCountdown(minsLeft);
        } else {
          idleEl.textContent = '';
        }

        document.getElementById('currentFileLabel').textContent = d.currentFile
          ? '🎬 ' + d.currentFile
          : tr.noActiveFile;
        document.getElementById('progressBar').style.width = (d.state === 'processing' ? Math.max(0, Math.min(100, Number(d.percent) || 0)) : 0) + '%';
        document.getElementById('percentText').textContent = (d.state === 'processing' ? Math.round(d.percent) : 0) + '%';
        document.getElementById('stageText').textContent = d.detail ? (d.stage + ' (' + d.detail + ')') : d.stage;
        document.getElementById('elapsedText').textContent = d.state === 'processing' ? (tr.elapsedPrefix + d.elapsed) : '';
        document.getElementById('etaText').textContent = d.state === 'processing'
          ? (d.eta ? (tr.etaPrefix + d.eta) : tr.etaCalculating)
          : '';

        const errBox = document.getElementById('errorBox');
        if (d.lastError && d.state === 'error') {
          errBox.style.display = 'block';
          errBox.textContent = d.lastError.fileName + ': ' + d.lastError.message;
        } else {
          errBox.style.display = 'none';
        }

        const q = Array.isArray(d.queue) ? d.queue : [];
        document.getElementById('queueCount').textContent = tr.filesCount(q.length);
        const qList = document.getElementById('queueList');
        qList.replaceChildren();
        if (q.length) {
          q.forEach((name, idx) => {
            const li = document.createElement('li');
            li.className = 'queue-item';
            const left = document.createElement('span');
            left.textContent = (idx + 1) + '. ' + String(name);
            const right = document.createElement('span');
            right.className = 'muted';
            right.textContent = tr.queuedBadge;
            li.append(left, right);
            qList.appendChild(li);
          });
        } else {
          const emptyLi = document.createElement('li');
          emptyLi.className = 'muted';
          emptyLi.textContent = tr.queueEmpty;
          qList.appendChild(emptyLi);
        }

        const cu = d.currentUsage || {};
        const tu = d.totalUsage || {};
        document.getElementById('curTokens').textContent = fmt(cu.totalTokens);
        document.getElementById('curTokensSub').textContent = tr.inOut(fmt(cu.totalInputTokens), fmt(cu.totalOutputTokens));
        document.getElementById('totTokens').textContent = fmt(tu.totalTokens);
        document.getElementById('totTokensSub').textContent = tr.inOut(fmt(tu.totalInputTokens), fmt(tu.totalOutputTokens));
        document.getElementById('totRequests').textContent = fmt(tu.apiRequests);
        document.getElementById('totCost').textContent = '$' + Number(tu.estimatedCostUsd || 0).toFixed(3);

        const hist = Array.isArray(d.history) ? d.history : [];
        const tbody = document.getElementById('historyBody');
        const locale = currentLang === 'he' ? 'he-IL' : undefined;
        tbody.replaceChildren();
        if (hist.length) {
          for (const h of hist) {
            const trEl = document.createElement('tr');
            const tdFile = document.createElement('td');
            tdFile.textContent = String(h.fileName || '');

            const tdStatus = document.createElement('td');
            const badge = document.createElement('span');
            badge.className = h.status === 'completed' ? 'badge-ok' : 'badge-err';
            badge.textContent = h.status === 'completed' ? tr.doneBadge : tr.errBadge;
            tdStatus.appendChild(badge);

            const tdElapsed = document.createElement('td');
            tdElapsed.textContent = String(h.elapsed || '-');

            const tdTok = document.createElement('td');
            tdTok.textContent = h.usage ? fmt(h.usage.totalTokens) : '-';

            const tdDate = document.createElement('td');
            tdDate.className = 'muted';
            tdDate.textContent = new Date(h.completedAt).toLocaleString(locale);

            trEl.append(tdFile, tdStatus, tdElapsed, tdTok, tdDate);
            tbody.appendChild(trEl);
          }
        } else {
          const trEmpty = document.createElement('tr');
          const tdEmpty = document.createElement('td');
          tdEmpty.colSpan = 5;
          tdEmpty.className = 'muted';
          tdEmpty.textContent = tr.historyEmpty;
          trEmpty.appendChild(tdEmpty);
          tbody.appendChild(trEmpty);
        }

        document.getElementById('logsPre').textContent = (d.recentLogs || []).join('\\n');
      } catch {
        document.getElementById('statusDot').className = 'dot error';
        document.getElementById('statusText').textContent = tr.statusStopped;
      }
    }

    async function pollLoop() {
      await refreshOnce();
      setTimeout(pollLoop, 1500);
    }

    applyLanguage();
    loadModels();
    loadSettings();
    pollLoop();
  </script>
</body>
</html>`;

const MAX_JSON_BODY_BYTES = 100_000;

const BASE_SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
};

const HTML_CSP = "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

class HttpError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    req.on('data', (chunk) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_JSON_BODY_BYTES) {
        req.destroy();
        fail(new HttpError(413, 'Request body too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new HttpError(400, 'Invalid JSON body'));
      }
    });
    req.on('aborted', () => fail(new HttpError(400, 'Request aborted')));
    req.on('error', fail);
  });
}

function timingSafeTokenEqual(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export class DashboardServer {
  constructor({
    port = 4789,
    progress,
    logger = null,
    sessionToken = null,
    sessionTokenFile = null,
    onShutdown = null,
    getSettings = null,
    onSaveSettings = null,
    onBrowseFolder = null,
    onListModels = null,
    onCheckUpdate = null,
    onApplyUpdate = null,
  }) {
    this.port = port;
    this.progress = progress;
    this.logger = logger;
    this.sessionToken = sessionToken || crypto.randomBytes(32).toString('hex');
    this.bootId = crypto.randomBytes(8).toString('hex');
    this.sessionTokenFile = sessionTokenFile;
    this.onShutdown = onShutdown;
    this.getSettings = getSettings;
    this.onSaveSettings = onSaveSettings;
    this.onBrowseFolder = onBrowseFolder;
    this.onListModels = onListModels;
    this.onCheckUpdate = onCheckUpdate;
    this.onApplyUpdate = onApplyUpdate;
    this.server = null;
  }

  _isAllowedHost(hostHeader) {
    if (!hostHeader) return false;
    const h = String(hostHeader).trim().toLowerCase();
    return (
      h === `127.0.0.1:${this.port}` ||
      h === `localhost:${this.port}` ||
      h === `[::1]:${this.port}`
    );
  }

  _isAllowedOrigin(originHeader) {
    if (!originHeader) return true; // Non-browser local clients (PowerShell, curl) omit Origin
    const o = String(originHeader).trim().toLowerCase();
    return (
      o === `http://127.0.0.1:${this.port}` ||
      o === `http://localhost:${this.port}` ||
      o === `http://[::1]:${this.port}`
    );
  }

  _verifyLocalRequest(req, { requireCsrf = false, requireJson = false } = {}) {
    if (!this._isAllowedHost(req.headers.host)) {
      throw new HttpError(403, 'Forbidden: invalid Host header');
    }
    if (!this._isAllowedOrigin(req.headers.origin)) {
      throw new HttpError(403, 'Forbidden: cross-origin request blocked');
    }
    const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
    if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
      throw new HttpError(403, 'Forbidden: cross-site browser request blocked');
    }
    if (requireCsrf) {
      const provided = req.headers['x-lt-token'];
      if (!timingSafeTokenEqual(provided, this.sessionToken)) {
        throw new HttpError(403, 'Forbidden: missing or invalid session token');
      }
    }
    if (requireJson) {
      const ct = String(req.headers['content-type'] || '').toLowerCase();
      if (!ct.startsWith('application/json')) {
        throw new HttpError(415, 'Content-Type must be application/json');
      }
    }
  }

  _sendJson(res, statusCode, payload, extraHeaders = {}) {
    res.writeHead(statusCode, {
      ...BASE_SECURITY_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    });
    res.end(JSON.stringify(payload));
  }

  async start() {
    this.server = http.createServer(async (req, res) => {
      try {
        const reqPath = (req.url || '/').split('?')[0];

        if (reqPath === '/api/status' && req.method === 'GET') {
          this._verifyLocalRequest(req);
          this._sendJson(res, 200, { ...this.progress.getSnapshot(), bootId: this.bootId });
          return;
        }

        if (reqPath === '/api/models' && req.method === 'GET') {
          this._verifyLocalRequest(req);
          const models = this.onListModels
            ? await this.onListModels()
            : { source: 'default', transcribeModels: [], summaryModels: [] };
          this._sendJson(res, 200, models);
          return;
        }

        if (reqPath === '/api/settings' && req.method === 'GET') {
          this._verifyLocalRequest(req);
          const settings = this.getSettings ? this.getSettings() : {};
          this._sendJson(res, 200, settings);
          return;
        }

        if (reqPath === '/api/settings' && req.method === 'POST') {
          this._verifyLocalRequest(req, { requireCsrf: true, requireJson: true });
          const body = await readJsonBody(req);
          if (this.onSaveSettings) {
            await this.onSaveSettings(body);
          }
          this._sendJson(res, 200, { ok: true });
          return;
        }

        if (reqPath === '/api/browse-folder' && req.method === 'POST') {
          this._verifyLocalRequest(req, { requireCsrf: true });
          const selected = this.onBrowseFolder ? await this.onBrowseFolder() : null;
          this._sendJson(res, 200, { path: selected || null });
          return;
        }

        if (reqPath === '/api/update/check' && req.method === 'GET') {
          this._verifyLocalRequest(req);
          const info = this.onCheckUpdate ? await this.onCheckUpdate() : { configured: false, message: 'Updater unavailable.' };
          this._sendJson(res, 200, info);
          return;
        }

        if (reqPath === '/api/update/apply' && req.method === 'POST') {
          this._verifyLocalRequest(req, { requireCsrf: true });
          const result = this.onApplyUpdate ? await this.onApplyUpdate() : { updated: false };
          this._sendJson(res, 200, result);
          return;
        }

        if (reqPath === '/api/shutdown' && req.method === 'POST') {
          this._verifyLocalRequest(req, { requireCsrf: true });
          this._sendJson(res, 200, { ok: true });
          if (this.onShutdown) {
            setTimeout(() => this.onShutdown('DASHBOARD_EXIT'), 100);
          }
          return;
        }

        if ((reqPath === '/' || reqPath === '/index.html') && req.method === 'GET') {
          this._verifyLocalRequest(req);
          const html = DASHBOARD_HTML
            .replace('__LT_SESSION_TOKEN__', this.sessionToken)
            .replace('__LT_BOOT_ID__', this.bootId);
          res.writeHead(200, {
            ...BASE_SECURITY_HEADERS,
            'Content-Security-Policy': HTML_CSP,
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
          });
          res.end(html);
          return;
        }

        res.writeHead(404, { ...BASE_SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
      } catch (err) {
        const status = err instanceof HttpError ? err.statusCode : (err?.statusCode || 500);
        const message = err?.message ? String(err.message) : 'Internal Server Error';
        this._sendJson(res, status, { error: message });
      }
    });

    this.server.requestTimeout = 30_000;
    this.server.headersTimeout = 10_000;

    await new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(this.port, '127.0.0.1', () => {
        this.server.removeListener('error', reject);
        resolve();
      });
    });

    if (this.sessionTokenFile) {
      try {
        fs.writeFileSync(this.sessionTokenFile, this.sessionToken, { encoding: 'utf8', mode: 0o600 });
        if (process.platform !== 'win32') {
          fs.chmodSync(this.sessionTokenFile, 0o600);
        }
      } catch (err) {
        this.logger?.warn(`Could not write session token file: ${err.message}`);
      }
    }

    this.logger?.info(`Dashboard available at http://127.0.0.1:${this.port}`);
  }

  async stop() {
    if (this.sessionTokenFile) {
      try {
        if (fs.existsSync(this.sessionTokenFile)) fs.unlinkSync(this.sessionTokenFile);
      } catch {
        // Ignore cleanup failure
      }
    }
    if (!this.server) return;
    await new Promise((resolve) => this.server.close(() => resolve()));
    this.server = null;
  }
}
