import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { getAppIconPng, getAppIconIco } from './appIconPng.js';

const DASHBOARD_HTML = `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Automatic Lecture Transcriber</title>
  <link rel="icon" type="image/png" sizes="128x128" href="/icon.png" />
  <link rel="shortcut icon" href="/favicon.ico" />
  <link rel="manifest" href="/manifest.json" />
  <meta name="theme-color" content="#111113" />
  <style>
    .studio-app[data-theme="dark"] {
      --canvas: #111113;
      --surface: #18181b;
      --surface-subtle: #131316;
      --surface-hover: #202024;
      --hairline: #27272a;
      --hairline-strong: #3f3f46;
      --ink-1: #f4f4f5;
      --ink-2: #a1a1aa;
      --ink-3: #71717a;
      --brand: #3b82f6;
      --brand-hover: #2563eb;
      --brand-soft: rgba(59, 130, 246, 0.13);
      --ok: #22c55e;
      --ok-soft: rgba(34, 197, 94, 0.13);
      --warn: #f59e0b;
      --warn-soft: rgba(245, 158, 11, 0.13);
      --warn-border: rgba(245, 158, 11, 0.35);
      --danger: #ef4444;
      --danger-soft: rgba(239, 68, 68, 0.13);
      --danger-border: rgba(239, 68, 68, 0.32);
      --shadow-sm: inset 0 1px 0 rgba(255, 255, 255, 0.03);
    }

    .studio-app[data-theme="light"] {
      --canvas: #f5f5f4;
      --surface: #ffffff;
      --surface-subtle: #fafaf9;
      --surface-hover: #f4f4f5;
      --hairline: #e4e4e7;
      --hairline-strong: #d4d4d8;
      --ink-1: #18181b;
      --ink-2: #52525b;
      --ink-3: #71717a;
      --brand: #2563eb;
      --brand-hover: #1d4ed8;
      --brand-soft: rgba(37, 99, 235, 0.09);
      --ok: #16a34a;
      --ok-soft: rgba(22, 163, 74, 0.10);
      --warn: #d97706;
      --warn-soft: rgba(217, 119, 6, 0.10);
      --warn-border: rgba(217, 119, 6, 0.32);
      --danger: #dc2626;
      --danger-soft: rgba(220, 38, 38, 0.08);
      --danger-border: rgba(220, 38, 38, 0.25);
      --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.04);
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }

    .hidden { display: none !important; }
    .num { font-variant-numeric: tabular-nums; }
    .mono { font-family: Consolas, "SF Mono", "Courier New", monospace; }
    .truncate { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

    .studio-app {
      min-height: 100vh;
      background: var(--canvas);
      color: var(--ink-1);
      transition: background-color 180ms ease, color 180ms ease;
    }

    .container {
      max-width: 1020px;
      margin: 0 auto;
      padding: 0 22px;
    }

    /* Header */
    .app-header {
      background: var(--surface);
      border-bottom: 1px solid var(--hairline);
    }
    .header-top {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 13px 0 10px 0;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-shrink: 0;
    }
    .brand-icon-wrap {
      position: relative;
      width: 40px;
      height: 40px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .brand-ring {
      position: absolute;
      inset: 0;
      width: 40px;
      height: 40px;
      transform: rotate(-90deg);
      pointer-events: none;
      opacity: 0;
      transition: opacity 220ms ease;
    }
    .brand-ring.active { opacity: 1; }
    .brand-ring-track {
      fill: none;
      stroke: var(--hairline-strong);
      stroke-width: 2.6;
    }
    .brand-ring-fill {
      fill: none;
      stroke: var(--ok);
      stroke-width: 2.6;
      stroke-linecap: round;
      transition: stroke-dashoffset 450ms ease, stroke 200ms ease;
    }
    .brand-ring-fill.paused { stroke: var(--warn); }
    .brand-icon {
      width: 30px;
      height: 30px;
      border-radius: 50%;
      background: var(--brand);
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .brand-text {
      display: flex;
      align-items: baseline;
      gap: 8px;
      white-space: nowrap;
    }
    .brand-name {
      font-size: 15.5px;
      font-weight: 600;
      letter-spacing: -0.01em;
    }
    .brand-ver {
      font-size: 11.5px;
      color: var(--ink-3);
    }
    .header-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }

    .status-pill {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
      height: 32px;
      padding: 0 13px;
      min-width: 130px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 500;
      background: var(--surface-subtle);
      border: 1px solid var(--hairline);
      white-space: nowrap;
      flex-shrink: 0;
    }
    .status-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      flex-shrink: 0;
      background: var(--ok);
    }

    /* Centered Pill Capsule Navigation */
    .nav-row {
      display: flex;
      justify-content: center;
      padding: 0 0 12px 0;
    }
    .nav-capsule {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 4px;
      border-radius: 999px;
      background: var(--surface-subtle);
      border: 1px solid var(--hairline);
      max-width: 100%;
      overflow-x: auto;
    }
    .tab-btn {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      height: 34px;
      padding: 0 16px;
      border-radius: 999px;
      font-size: 13px;
      font-weight: 500;
      color: var(--ink-2);
      background: transparent;
      border: 1px solid transparent;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
      transition: color 140ms ease, background-color 140ms ease, border-color 140ms ease;
    }
    .tab-btn:hover {
      color: var(--ink-1);
      background: var(--surface-hover);
    }
    .tab-btn[aria-selected="true"] {
      color: var(--ink-1);
      background: var(--surface);
      border-color: var(--hairline);
      box-shadow: var(--shadow-sm);
    }

    /* Buttons */
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
      height: 36px;
      padding: 0 13px;
      border-radius: 10px;
      font-size: 13px;
      font-weight: 500;
      font-family: inherit;
      cursor: pointer;
      border: 1px solid var(--hairline);
      background: var(--surface);
      color: var(--ink-1);
      white-space: nowrap;
      flex-shrink: 0;
      transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, opacity 140ms ease;
    }
    .btn:hover:not(:disabled) {
      background: var(--surface-hover);
      border-color: var(--hairline-strong);
    }
    .btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .btn-sm { height: 31px; padding: 0 11px; font-size: 12px; }
    .btn-icon { width: 36px; padding: 0; }
    .btn-primary {
      background: var(--brand);
      border-color: var(--brand);
      color: #ffffff;
    }
    .btn-primary:hover:not(:disabled) {
      background: var(--brand-hover);
      border-color: var(--brand-hover);
    }
    .btn-warn {
      background: var(--warn-soft);
      border-color: var(--warn-border);
      color: var(--warn);
    }
    .btn-warn:hover:not(:disabled) {
      background: rgba(245, 158, 11, 0.22);
    }
    .btn-danger {
      background: var(--danger-soft);
      border-color: var(--danger-border);
      color: var(--danger);
    }
    .btn-danger:hover:not(:disabled) {
      background: rgba(239, 68, 68, 0.20);
    }

    /* Panels & Banners */
    .main-area { padding: 22px 0 36px 0; }
    .stack-lg { display: flex; flex-direction: column; gap: 18px; }
    .panel {
      background: var(--surface);
      border: 1px solid var(--hairline);
      border-radius: 16px;
      box-shadow: var(--shadow-sm);
    }
    .panel-pad { padding: 20px; }
    .panel-head {
      padding: 14px 20px;
      border-bottom: 1px solid var(--hairline);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .panel-title {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 13.5px;
      font-weight: 600;
    }
    .count-badge {
      padding: 1px 8px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 500;
      background: var(--surface-subtle);
      border: 1px solid var(--hairline);
      color: var(--ink-2);
    }

    .banner {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 11px 15px;
      border-radius: 12px;
      font-size: 12.5px;
      background: var(--surface);
      border: 1px solid var(--hairline-strong);
      margin-top: 16px;
    }
    .banner-danger {
      background: var(--danger-soft);
      border-color: var(--danger-border);
    }
    .banner-brand {
      background: var(--brand-soft);
      border-color: rgba(59, 130, 246, 0.35);
    }
    .banner-left {
      display: flex;
      align-items: center;
      gap: 9px;
      min-width: 0;
    }
    .banner-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }

    /* Job Hero Card */
    .job-top {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: space-between;
      gap: 14px;
    }
    .job-identity {
      display: flex;
      align-items: flex-start;
      gap: 13px;
      min-width: 0;
      flex: 1;
    }
    .job-icon {
      width: 44px;
      height: 44px;
      border-radius: 12px;
      background: var(--surface-subtle);
      color: var(--ink-3);
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .job-title-row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .job-title {
      font-size: 15.5px;
      font-weight: 600;
      letter-spacing: -0.01em;
    }
    .tag-pill {
      padding: 2px 10px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 500;
      white-space: nowrap;
      background: var(--brand-soft);
      color: var(--brand);
    }
    .job-sub {
      font-size: 12.5px;
      color: var(--ink-2);
      margin-top: 3px;
    }
    .job-controls {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }

    .progress-wrap { margin-top: 18px; }
    .progress-track {
      width: 100%;
      height: 7px;
      border-radius: 999px;
      background: var(--hairline);
      overflow: hidden;
    }
    .progress-fill {
      height: 100%;
      width: 0%;
      border-radius: 999px;
      background: var(--brand);
      transition: width 350ms ease, background-color 200ms ease;
    }
    .progress-fill.paused { background: var(--warn); }

    .progress-footer {
      margin-top: 12px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      font-size: 12.5px;
    }
    .steps-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 14px;
      color: var(--ink-3);
    }
    .step-item {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .step-item.done { color: var(--ink-2); }
    .step-item.active { color: var(--ink-1); font-weight: 500; }

    .timing-row {
      display: flex;
      align-items: center;
      gap: 16px;
      flex-wrap: wrap;
    }
    .timing-item {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      color: var(--ink-2);
    }
    .timing-eta {
      color: var(--brand);
      font-weight: 500;
    }
    .timing-pct {
      font-weight: 600;
      color: var(--ink-1);
      min-width: 34px;
      text-align: end;
    }

    /* Two-column lower grid */
    .split-grid {
      display: grid;
      grid-template-columns: minmax(0, 7fr) minmax(0, 5fr);
      gap: 18px;
    }
    @media (max-width: 860px) {
      .split-grid { grid-template-columns: 1fr; }
    }

    .path-strip {
      padding: 10px 20px;
      background: var(--surface-subtle);
      border-bottom: 1px solid var(--hairline);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      font-size: 12px;
      color: var(--ink-2);
    }
    .queue-item {
      padding: 12px 20px;
      border-bottom: 1px solid var(--hairline);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      font-size: 13px;
    }
    .queue-item:last-child { border-bottom: none; }
    .queue-left {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .queue-empty {
      padding: 32px 20px;
      text-align: center;
      font-size: 13px;
      color: var(--ink-3);
    }

    /* Usage 2x2 Hairline Grid (NO nested cards) */
    .metrics-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
    }
    .metric-cell {
      padding: 16px 18px;
      border-bottom: 1px solid var(--hairline);
    }
    .metric-cell:nth-child(odd) {
      border-inline-end: 1px solid var(--hairline);
    }
    .metric-cell:nth-last-child(-n+2) {
      border-bottom: none;
    }
    .metric-label { font-size: 12px; color: var(--ink-3); }
    .metric-val { font-size: 20px; font-weight: 600; margin-top: 4px; }
    .metric-sub { font-size: 11.5px; color: var(--ink-3); margin-top: 2px; }

    /* Table */
    .table-scroll { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; }
    th {
      font-size: 12px;
      font-weight: 500;
      color: var(--ink-3);
      text-align: start;
      padding: 11px 18px;
      border-bottom: 1px solid var(--hairline);
      white-space: nowrap;
    }
    td {
      font-size: 13px;
      color: var(--ink-1);
      padding: 12px 18px;
      border-bottom: 1px solid var(--hairline);
    }
    tr:last-child td { border-bottom: none; }
    tbody tr:hover { background: var(--surface-hover); }
    .status-inline {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      font-weight: 500;
      white-space: nowrap;
    }

    /* Settings Form */
    .form-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 18px;
      margin-top: 18px;
    }
    @media (max-width: 680px) {
      .form-grid { grid-template-columns: 1fr; }
    }
    .span-2 { grid-column: span 2; }
    @media (max-width: 680px) {
      .span-2 { grid-column: span 1; }
    }
    .field-label-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 6px;
    }
    .field-label {
      display: block;
      font-size: 12.5px;
      font-weight: 500;
      color: var(--ink-2);
    }
    .input-row {
      display: flex;
      gap: 8px;
      align-items: center;
    }
    .field-input {
      flex: 1;
      min-width: 0;
      width: 100%;
      height: 38px;
      padding: 0 12px;
      border-radius: 10px;
      font-size: 13px;
      font-family: inherit;
      background: var(--surface-subtle);
      color: var(--ink-1);
      border: 1px solid var(--hairline);
      outline: none;
      transition: border-color 140ms ease;
    }
    .field-input:focus { border-color: var(--brand); }
    .field-input[readonly] { opacity: 0.65; cursor: not-allowed; }

    .mode-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 10px;
    }
    @media (max-width: 720px) {
      .mode-grid { grid-template-columns: 1fr; }
    }
    .radio-card {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 12px 14px;
      border-radius: 12px;
      border: 1px solid var(--hairline);
      background: var(--surface-subtle);
      cursor: pointer;
      text-align: start;
      color: var(--ink-1);
      font-family: inherit;
      transition: border-color 140ms ease, background-color 140ms ease;
    }
    .radio-card:hover { border-color: var(--hairline-strong); }
    .radio-card.selected {
      border-color: var(--brand);
      background: var(--brand-soft);
    }
    .radio-title { font-size: 13px; font-weight: 600; }
    .radio-desc { font-size: 11.5px; color: var(--ink-3); margin-top: 2px; }

    .log-pre {
      padding: 16px 20px;
      font-size: 12px;
      line-height: 1.65;
      background: var(--surface-subtle);
      color: var(--ink-2);
      max-height: 420px;
      overflow: auto;
      white-space: pre-wrap;
      word-break: break-word;
    }

    svg.ico {
      width: 15px;
      height: 15px;
      flex-shrink: 0;
      stroke: currentColor;
      fill: none;
      stroke-width: 1.75;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
  </style>
</head>
<body>
  <div id="app" class="studio-app" data-theme="dark">

    <!-- Application Top Bar -->
    <header class="app-header">
      <div class="container">
        <div class="header-top">
          <!-- Brand (never truncated) -->
          <div class="brand">
            <div class="brand-icon">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none">
                <rect x="3" y="10" width="2.8" height="4" rx="1.2" fill="#fff"/>
                <rect x="8" y="5" width="2.8" height="14" rx="1.2" fill="#fff"/>
                <rect x="13" y="7.5" width="2.8" height="9" rx="1.2" fill="#fff"/>
                <rect x="18" y="10.5" width="2.8" height="3" rx="1.2" fill="#fff"/>
              </svg>
            </div>
            <div class="brand-text">
              <span id="brandName" class="brand-name">Lecture Transcriber</span>
              <span class="brand-ver mono num">v__LT_APP_VERSION__</span>
            </div>
          </div>

          <!-- Status Pill + Utility Controls -->
          <div class="header-actions">
            <div id="statusBadge" class="status-pill">
              <span id="statusDot" class="status-dot"></span>
              <span id="statusLabel">Connecting...</span>
            </div>

            <button id="btnUpdate" type="button" class="btn">
              <svg class="ico" viewBox="0 0 24 24"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>
              <span id="updateBtnLabel" data-i18n="btnUpdates">Updates</span>
            </button>

            <button id="btnLang" type="button" class="btn">
              <svg class="ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
              <span id="langCode">עב</span>
            </button>

            <button id="btnTheme" type="button" class="btn btn-icon" aria-label="Toggle theme">
              <svg id="themeIconSun" class="ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>
              <svg id="themeIconMoon" class="ico hidden" viewBox="0 0 24 24"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>
            </button>
          </div>
        </div>

        <!-- Centered Pill Capsule Tabs -->
        <div class="nav-row">
          <nav class="nav-capsule" role="tablist">
            <button type="button" class="tab-btn" role="tab" aria-selected="true" data-tab="overview">
              <svg class="ico" viewBox="0 0 24 24"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>
              <span data-i18n="tabOverview">Overview</span>
            </button>
            <button type="button" class="tab-btn" role="tab" aria-selected="false" data-tab="history">
              <svg class="ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
              <span data-i18n="tabHistory">History</span>
            </button>
            <button type="button" class="tab-btn" role="tab" aria-selected="false" data-tab="settings">
              <svg class="ico" viewBox="0 0 24 24"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>
              <span data-i18n="tabSettings">Settings</span>
            </button>
            <button type="button" class="tab-btn" role="tab" aria-selected="false" data-tab="logs">
              <svg class="ico" viewBox="0 0 24 24"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>
              <span data-i18n="tabLogs">Logs</span>
            </button>
          </nav>
        </div>
      </div>
    </header>

    <!-- Inline Toast & Update Prompt Banners -->
    <div class="container">
      <div id="toastBar" class="banner hidden">
        <div class="banner-left">
          <svg class="ico" style="color:var(--brand)" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
          <span id="toastMsg"></span>
        </div>
        <button id="toastClose" type="button" style="background:none;border:none;color:var(--ink-3);cursor:pointer;display:flex;">
          <svg class="ico" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>

      <div id="updateBanner" class="banner banner-brand hidden">
        <div class="banner-left">
          <svg class="ico" style="color:var(--brand)" viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          <span id="updateBannerText"></span>
        </div>
        <div class="banner-actions">
          <button id="btnUpdateDismiss" type="button" class="btn btn-sm" data-i18n="btnDismiss">Later</button>
          <button id="btnUpdateInstall" type="button" class="btn btn-primary btn-sm" data-i18n="btnInstallNow">Install Update</button>
        </div>
      </div>
    </div>

    <!-- Main Workspace -->
    <main class="container main-area">

      <!-- ==================== OVERVIEW ==================== -->
      <div id="view-overview" class="stack-lg">

        <!-- Active Job Card -->
        <section class="panel panel-pad">
          <div class="job-top">
            <div class="job-identity">
              <div id="jobIconBox" class="job-icon">
                <svg class="ico" style="width:20px;height:20px;" viewBox="0 0 24 24"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><path d="M10 15.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z"/><path d="M10 15.5V11l5-1v4.5"/><path d="M15 14.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z"/></svg>
              </div>
              <div style="min-width:0;">
                <div class="job-title-row">
                  <h1 id="jobTitle" class="job-title">No active transcription</h1>
                  <span id="jobStateTag" class="tag-pill hidden"></span>
                </div>
                <p id="jobSubtitle" class="job-sub">Watching your folder for new video or audio recordings</p>
              </div>
            </div>

            <!-- Real Transport Controls: Pause/Resume + Cancel -->
            <div id="jobActions" class="job-controls hidden">
              <button id="btnPauseResume" type="button" class="btn">
                <svg id="icoPause" class="ico" viewBox="0 0 24 24"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>
                <svg id="icoPlay" class="ico hidden" viewBox="0 0 24 24"><polygon points="6 4 20 12 6 20 6 4"/></svg>
                <span id="pauseResumeLabel" data-i18n="btnPause">Pause</span>
              </button>
              <button id="btnCancelJob" type="button" class="btn btn-danger">
                <svg class="ico" viewBox="0 0 24 24"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>
                <span data-i18n="btnCancel">Cancel</span>
              </button>
            </div>
          </div>

          <!-- Inline Cancel Confirmation -->
          <div id="cancelConfirmBox" class="banner banner-danger hidden">
            <div class="banner-left">
              <svg class="ico" style="color:var(--danger)" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
              <span data-i18n="cancelConfirmText">Cancel the current transcription? Your original recording will remain untouched.</span>
            </div>
            <div class="banner-actions">
              <button id="btnCancelDismiss" type="button" class="btn btn-sm" data-i18n="btnKeepRunning">Keep running</button>
              <button id="btnCancelConfirm" type="button" class="btn btn-danger btn-sm" data-i18n="btnConfirmCancel">Cancel job</button>
            </div>
          </div>

          <!-- Inline Error Callout -->
          <div id="errorCallout" class="banner banner-danger hidden" style="align-items:flex-start;">
            <div class="banner-left" style="align-items:flex-start;">
              <svg class="ico" style="color:var(--danger);margin-top:2px;" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
              <div>
                <div style="font-weight:600;color:var(--danger);" data-i18n="errHeading">Last job failed — original recording preserved</div>
                <div id="errorDetail" style="color:var(--ink-2);margin-top:2px;"></div>
              </div>
            </div>
          </div>

          <!-- Progress & Pipeline Steps -->
          <div id="progressSection" class="progress-wrap hidden">
            <div class="progress-track">
              <div id="progressFill" class="progress-fill"></div>
            </div>
            <div class="progress-footer">
              <div class="steps-row">
                <span class="step-item" id="step1"><span class="status-dot" id="step1Dot"></span><span data-i18n="stepExtract">Audio extract</span></span>
                <span class="step-item" id="step2"><span class="status-dot" id="step2Dot"></span><span data-i18n="stepTranscribe">Transcribe</span></span>
                <span class="step-item" id="step3"><span class="status-dot" id="step3Dot"></span><span data-i18n="stepSummary">Summary</span></span>
                <span class="step-item" id="step4"><span class="status-dot" id="step4Dot"></span><span data-i18n="stepSave">Save MD</span></span>
              </div>
              <div class="timing-row num">
                <span class="timing-item">
                  <svg class="ico" style="width:13.5px;height:13.5px;color:var(--ink-3);" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                  <span id="elapsedVal">00:00</span>
                </span>
                <span id="etaWrap" class="timing-item timing-eta">
                  <svg class="ico" style="width:13.5px;height:13.5px;" viewBox="0 0 24 24"><path d="M5 22h14"/><path d="M5 2h14"/><path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22"/><path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2"/></svg>
                  <span id="etaVal"></span>
                </span>
                <span id="percentVal" class="timing-pct">0%</span>
              </div>
            </div>
          </div>
        </section>

        <!-- Two-Column Workspace -->
        <div class="split-grid">
          <!-- Watch Folder & Queue -->
          <section class="panel" style="overflow:hidden;">
            <div class="panel-head">
              <div class="panel-title">
                <svg class="ico" style="color:var(--ink-3)" viewBox="0 0 24 24"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>
                <span data-i18n="queueTitle">Queue &amp; Watch Folder</span>
                <span id="queueBadge" class="count-badge num">0</span>
              </div>
              <span id="idleCountdown" class="num" style="font-size:12px;color:var(--ink-3);"></span>
            </div>
            <div class="path-strip">
              <span id="watchDir" class="mono truncate" dir="ltr">...</span>
              <span style="font-size:11.5px;color:var(--ink-3);flex-shrink:0;">MP4 · MKV · MP3 · M4A</span>
            </div>
            <div id="queueList"></div>
          </section>

          <!-- API Usage 2x2 Hairline Grid -->
          <section class="panel" style="overflow:hidden;">
            <div class="panel-head">
              <div class="panel-title">
                <svg class="ico" style="color:var(--ink-3)" viewBox="0 0 24 24"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>
                <span data-i18n="usageTitle">API Usage</span>
              </div>
              <span id="activeModelsLabel" class="mono" style="font-size:11.5px;color:var(--ink-3);">gemini-transcribe-1</span>
            </div>
            <div class="metrics-grid">
              <div class="metric-cell">
                <div class="metric-label" data-i18n="metricCurrent">Current lecture</div>
                <div class="metric-val num" id="curTokens">0</div>
                <div class="metric-sub num" id="curTokensSub">In: 0 · Out: 0</div>
              </div>
              <div class="metric-cell">
                <div class="metric-label" data-i18n="metricTotal">Total tokens</div>
                <div class="metric-val num" id="totTokens">0</div>
                <div class="metric-sub num" id="totTokensSub">In: 0 · Out: 0</div>
              </div>
              <div class="metric-cell">
                <div class="metric-label" data-i18n="metricReqs">API requests</div>
                <div class="metric-val num" id="totRequests">0</div>
                <div class="metric-sub" data-i18n="metricLimit">Free tier: 300/day</div>
              </div>
              <div class="metric-cell">
                <div class="metric-label" data-i18n="metricCost">Estimated cost</div>
                <div class="metric-val num" id="totCost">$0.000</div>
                <div class="metric-sub" data-i18n="metricFree">$0 on Free Tier</div>
              </div>
            </div>
          </section>
        </div>
      </div>

      <!-- ==================== HISTORY ==================== -->
      <div id="view-history" class="hidden">
        <section class="panel" style="overflow:hidden;">
          <div class="panel-head">
            <div class="panel-title">
              <svg class="ico" style="color:var(--ink-3)" viewBox="0 0 24 24"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
              <span data-i18n="historyTitle">Transcription History</span>
            </div>
            <button id="btnExportPdf" type="button" class="btn btn-sm">
              <svg class="ico" viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              <span data-i18n="btnExportPdf">Export to PDF</span>
            </button>
          </div>
          <div class="table-scroll">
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
          </div>
        </section>
      </div>

      <!-- ==================== SETTINGS ==================== -->
      <div id="view-settings" class="hidden">
        <section class="panel panel-pad">
          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding-bottom:14px;border-bottom:1px solid var(--hairline);">
            <div>
              <h2 style="font-size:14.5px;font-weight:600;" data-i18n="settingsTitle">Service &amp; Model Settings</h2>
              <p style="font-size:12.5px;color:var(--ink-3);margin-top:2px;" data-i18n="settingsSub">Saved atomically to .env and applied immediately</p>
            </div>
            <button id="saveSettingsBtn" type="button" class="btn btn-primary">
              <svg class="ico" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>
              <span data-i18n="btnSave">Save changes</span>
            </button>
          </div>

          <!-- Inline Clear Key Confirm -->
          <div id="clearKeyConfirmBox" class="banner banner-danger hidden">
            <div class="banner-left">
              <svg class="ico" style="color:var(--danger)" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
              <span data-i18n="confirmClearText">Remove GEMINI_API_KEY from .env? Useful before sharing this folder.</span>
            </div>
            <div class="banner-actions">
              <button id="btnClearDismiss" type="button" class="btn btn-sm" data-i18n="btnDismiss">Cancel</button>
              <button id="btnClearConfirm" type="button" class="btn btn-danger btn-sm" data-i18n="btnConfirmClear">Clear key</button>
            </div>
          </div>

          <div class="form-grid">
            <div class="span-2">
              <div class="field-label-row">
                <label class="field-label" data-i18n="lblWatchDir">Watch folder (hot folder)</label>
              </div>
              <div class="input-row">
                <input type="text" id="watchDirInput" class="field-input mono" dir="ltr" />
                <button id="browseBtn" type="button" class="btn">
                  <svg class="ico" viewBox="0 0 24 24"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>
                  <span data-i18n="btnBrowse">Browse</span>
                </button>
              </div>
            </div>

            <div class="span-2">
              <div class="field-label-row">
                <label class="field-label" data-i18n="lblApiKey">Gemini API Key</label>
                <span id="apiKeyStatus" class="mono" style="font-size:11.5px;color:var(--ink-3);"></span>
              </div>
              <div class="input-row">
                <input type="password" id="apiKeyInput" class="field-input" dir="ltr" />
                <button id="btnToggleKeyVis" type="button" class="btn btn-icon" aria-label="Show/hide API key">
                  <svg class="ico" viewBox="0 0 24 24"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
                </button>
                <button id="clearKeyBtn" type="button" class="btn btn-danger">
                  <svg class="ico" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                  <span data-i18n="btnClearKey">Clear key</span>
                </button>
              </div>
            </div>

            <div>
              <div class="field-label-row">
                <label class="field-label" data-i18n="lblTrModel">Transcription model</label>
              </div>
              <input type="text" id="transcribeModelInput" list="transcribeModelsList" class="field-input mono" dir="ltr" />
              <datalist id="transcribeModelsList">
                <option value="gemini-transcribe-1"></option>
                <option value="gemini-3.5-flash-lite"></option>
                <option value="gemini-3.8-flash"></option>
              </datalist>
            </div>

            <div>
              <div class="field-label-row">
                <label class="field-label" data-i18n="lblSumModel">Summary model</label>
                <button id="btnRefreshModels" type="button" class="btn btn-sm" style="height:24px;padding:0 9px;font-size:11.5px;">
                  <svg class="ico" style="width:12px;height:12px;" viewBox="0 0 24 24"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>
                  <span data-i18n="btnRefreshModels">Refresh</span>
                </button>
              </div>
              <input type="text" id="summaryModelInput" list="summaryModelsList" class="field-input mono" dir="ltr" />
              <datalist id="summaryModelsList">
                <option value="gemini-3.5-flash-lite"></option>
                <option value="gemini-3.8-flash"></option>
                <option value="gemini-3.6-flash"></option>
                <option value="gemini-3.1-flash-lite"></option>
              </datalist>
            </div>

            <div class="span-2">
              <div class="field-label-row">
                <label class="field-label" data-i18n="lblMode">Speaker diarization mode</label>
              </div>
              <div class="mode-grid" id="modeCards">
                <button type="button" class="radio-card selected" data-mode="diarize_smart">
                  <svg class="ico" style="margin-top:2px;color:var(--brand)" viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
                  <div>
                    <div class="radio-title" data-i18n="modeSmartDiaTitle">Hybrid (Recommended)</div>
                    <div class="radio-desc" data-i18n="modeSmartDiaDesc">Speaker separation + light cleanup</div>
                  </div>
                </button>
                <button type="button" class="radio-card" data-mode="diarize_verbatim">
                  <svg class="ico" style="margin-top:2px;color:var(--ink-3)" viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                  <div>
                    <div class="radio-title" data-i18n="modeVerbatimTitle">Verbatim + Speakers</div>
                    <div class="radio-desc" data-i18n="modeVerbatimDesc">Word-for-word with timestamps</div>
                  </div>
                </button>
                <button type="button" class="radio-card" data-mode="smart">
                  <svg class="ico" style="margin-top:2px;color:var(--ink-3)" viewBox="0 0 24 24"><line x1="21" y1="6" x2="3" y2="6"/><line x1="15" y1="12" x2="3" y2="12"/><line x1="17" y1="18" x2="3" y2="18"/></svg>
                  <div>
                    <div class="radio-title" data-i18n="modeCleanTitle">Clean Prose</div>
                    <div class="radio-desc" data-i18n="modeCleanDesc">Readable paragraphs without diarization</div>
                  </div>
                </button>
              </div>
            </div>

            <div>
              <div class="field-label-row">
                <label class="field-label" data-i18n="lblIdle">Auto-shutdown when idle (minutes, 0 = never)</label>
              </div>
              <input type="number" id="idleMinutesInput" min="0" max="1440" value="60" class="field-input num" />
            </div>

            <div>
              <div class="field-label-row">
                <label class="field-label" data-i18n="lblRepo">Update repository (locked for security)</label>
              </div>
              <input type="text" id="githubRepoInput" readonly class="field-input mono" dir="ltr" />
            </div>
          </div>
        </section>
      </div>

      <!-- ==================== LOGS ==================== -->
      <div id="view-logs" class="hidden">
        <section class="panel" style="overflow:hidden;">
          <div class="panel-head">
            <div class="panel-title">
              <svg class="ico" style="color:var(--ink-3)" viewBox="0 0 24 24"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>
              <span data-i18n="logsTitle">Live System Log</span>
            </div>
            <button id="btnCopyLog" type="button" class="btn btn-sm">
              <svg class="ico" viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
              <span data-i18n="btnCopy">Copy log</span>
            </button>
          </div>
          <pre id="logsPre" class="log-pre mono" dir="ltr"></pre>
        </section>
      </div>

    </main>
  </div>

  <script>
    const SESSION_TOKEN = '__LT_SESSION_TOKEN__';
    const INITIAL_BOOT_ID = '__LT_BOOT_ID__';
    const authHeaders = (json = false) => {
      const h = { 'X-LT-Token': SESSION_TOKEN };
      if (json) h['Content-Type'] = 'application/json';
      return h;
    };

    const I18N = {
      en: {
        dir: 'ltr',
        brand: 'Lecture Transcriber',
        pageTitle: 'Automatic Lecture Transcriber',
        langCode: 'עב',
        tabOverview: 'Overview',
        tabHistory: 'History',
        tabSettings: 'Settings',
        tabLogs: 'Logs',
        btnUpdates: 'Updates',
        checking: 'Checking...',
        updating: 'Updating...',
        btnPause: 'Pause',
        btnResume: 'Resume',
        btnCancel: 'Cancel',
        btnDismiss: 'Later',
        btnInstallNow: 'Install Update',
        cancelConfirmText: 'Cancel the current transcription? Your original recording will remain untouched.',
        btnKeepRunning: 'Keep running',
        btnConfirmCancel: 'Cancel job',
        errHeading: 'Last job failed — original recording preserved',
        stepExtract: 'Audio extract',
        stepTranscribe: 'Transcribe',
        stepSummary: 'Summary',
        stepSave: 'Save MD',
        queueTitle: 'Queue & Watch Folder',
        waitingLbl: 'Queued',
        queueEmptyMsg: 'No recordings waiting in queue. Save a video or audio file in the watch folder to begin automatically.',
        usageTitle: 'API Usage',
        metricCurrent: 'Current lecture',
        metricTotal: 'Total tokens',
        metricReqs: 'API requests',
        metricLimit: 'Free tier: 300/day',
        metricCost: 'Estimated cost',
        metricFree: '$0 on Free Tier',
        inOut: (i, o) => 'In: ' + i + ' · Out: ' + o,
        historyTitle: 'Transcription History',
        historyEmpty: 'No completed transcriptions yet.',
        btnExportPdf: 'Export to PDF',
        colFile: 'File',
        colStatus: 'Status',
        colElapsed: 'Elapsed',
        colTokens: 'Tokens',
        colDate: 'Date',
        doneBadge: 'Completed',
        errBadge: 'Failed',
        cancelBadge: 'Cancelled',
        settingsTitle: 'Service & Model Settings',
        settingsSub: 'Saved atomically to .env and applied immediately',
        btnSave: 'Save changes',
        lblWatchDir: 'Watch folder (hot folder)',
        btnBrowse: 'Browse',
        lblApiKey: 'Gemini API Key',
        apiKeyPlaceholder: 'Paste a new API key (leave blank to keep current)',
        apiKeySet: (m) => 'Configured: ' + m,
        apiKeyUnset: 'Not configured',
        btnClearKey: 'Clear key',
        confirmClearText: 'Remove GEMINI_API_KEY from .env? Useful before sharing this folder.',
        btnConfirmClear: 'Clear key',
        lblTrModel: 'Transcription model',
        lblSumModel: 'Summary model',
        btnRefreshModels: 'Refresh',
        lblMode: 'Speaker diarization mode',
        modeSmartDiaTitle: 'Hybrid (Recommended)',
        modeSmartDiaDesc: 'Speaker separation + light cleanup',
        modeVerbatimTitle: 'Verbatim + Speakers',
        modeVerbatimDesc: 'Word-for-word with timestamps',
        modeCleanTitle: 'Clean Prose',
        modeCleanDesc: 'Readable paragraphs without diarization',
        lblIdle: 'Auto-shutdown when idle (minutes, 0 = never)',
        lblRepo: 'Update repository (locked for security)',
        logsTitle: 'Live System Log',
        btnCopy: 'Copy log',
        statusProcessing: (p) => 'Transcribing ' + p + '%',
        statusPaused: 'Paused',
        statusIdle: 'Ready & watching',
        statusError: 'Last job failed',
        statusStopped: 'Service offline',
        chunkTag: (i, n) => 'Chunk ' + i + ' of ' + n,
        etaPrefix: 'Est. ~',
        etaCalculating: 'Estimating...',
        pausedEta: 'Paused (progress kept)',
        idleJobTitle: 'No active transcription',
        idleJobSub: 'Watching your folder — new video or audio recordings will start automatically',
        idleCountdown: (m) => 'Auto-stop in ' + m + 'm idle',
        savedOk: 'Settings saved and applied. Shortcuts in your watch folder were updated.',
        clearedOk: 'API key cleared from .env. Safe to share.',
        upToDate: (c) => 'You are up to date (' + c + ').',
        updateAvailable: (c, m) => 'Update available (' + c + '): ' + m + ' — your .env and history will be preserved.',
        updatedOk: (c) => 'Updated to ' + c + '. Restart the service from the System Tray to apply.',
        modelsRefreshed: (n) => 'Loaded ' + n + ' live models from Gemini API.',
        toastPaused: 'Transcription paused. Completed chunks stay in memory until you click Resume.',
        toastResumed: 'Transcription resumed.',
        toastCancelling: 'Cancelling transcription — original recording will be preserved.',
        toastCopied: 'System log copied to clipboard.',
        toastPdfLaunched: 'Opened the PDF transcript picker.',
      },
      he: {
        dir: 'rtl',
        brand: 'תמלול הרצאות',
        pageTitle: 'תמלול הרצאות אוטומטי',
        langCode: 'EN',
        tabOverview: 'סקירה',
        tabHistory: 'היסטוריה',
        tabSettings: 'הגדרות',
        tabLogs: 'יומן',
        btnUpdates: 'עדכונים',
        checking: 'בודק...',
        updating: 'מעדכן...',
        btnPause: 'השהה תמלול',
        btnResume: 'המשך תמלול',
        btnCancel: 'בטל',
        btnDismiss: 'אחר כך',
        btnInstallNow: 'התקן עדכון',
        cancelConfirmText: 'לבטל את התמלול הנוכחי? הקלטת המקור תישמר בתיקייה ללא שינוי.',
        btnKeepRunning: 'המשך כרגיל',
        btnConfirmCancel: 'כן, בטל תמלול',
        errHeading: 'התמלול האחרון נכשל — הקובץ המקורי נשמר',
        stepExtract: 'חילוץ אודיו',
        stepTranscribe: 'תמלול',
        stepSummary: 'סיכום',
        stepSave: 'שמירת MD',
        queueTitle: 'תור הקבצים ותיקיית המעקב',
        waitingLbl: 'ממתין',
        queueEmptyMsg: 'אין קבצים ממתינים בתור. שמור קובץ ווידיאו או אודיו בתיקיית המעקב והתמלול יתחיל אוטומטית.',
        usageTitle: 'שימוש ב-API',
        metricCurrent: 'הרצאה נוכחית',
        metricTotal: 'טוקנים מצטבר',
        metricReqs: 'בקשות API',
        metricLimit: 'מכסה חינמית: 300/יום',
        metricCost: 'עלות משוערת',
        metricFree: 'חינם ברובד החינמי',
        inOut: (i, o) => 'קלט ' + i + ' · פלט ' + o,
        historyTitle: 'היסטוריית תמלולים',
        historyEmpty: 'עדיין לא הושלמו תמלולים.',
        btnExportPdf: 'ייצוא ל-PDF',
        colFile: 'קובץ',
        colStatus: 'מצב',
        colElapsed: 'זמן עיבוד',
        colTokens: 'טוקנים',
        colDate: 'תאריך',
        doneBadge: 'הושלם',
        errBadge: 'שגיאה',
        cancelBadge: 'בוטל',
        settingsTitle: 'הגדרות שירות ומודלים',
        settingsSub: 'נשמר אטומית ב-.env ונכנס לתוקף מיידית',
        btnSave: 'שמור שינויים',
        lblWatchDir: 'תיקיית המעקב (תיקייה חמה)',
        btnBrowse: 'בחר תיקייה',
        lblApiKey: 'מפתח Gemini API',
        apiKeyPlaceholder: 'הדבק מפתח חדש (השאר ריק לשמירת הקיים)',
        apiKeySet: (m) => 'מוגדר: ' + m,
        apiKeyUnset: 'לא מוגדר',
        btnClearKey: 'נקה לשיתוף',
        confirmClearText: 'למחוק את מפתח ה-API מ-.env? שימושי לפני שיתוף התיקייה.',
        btnConfirmClear: 'מחק מפתח',
        lblTrModel: 'מודל תמלול',
        lblSumModel: 'מודל סיכום',
        btnRefreshModels: 'רענן',
        lblMode: 'מצב תמלול וחלוקה לדוברים',
        modeSmartDiaTitle: 'משולב (מומלץ)',
        modeSmartDiaDesc: 'חלוקה לדוברים + ניקוי קל וחותמות זמן',
        modeVerbatimTitle: 'מילה במילה + דוברים',
        modeVerbatimDesc: 'תמלול מדויק עם חותמות זמן (Verbatim)',
        modeCleanTitle: 'רצף נקי',
        modeCleanDesc: 'פסקאות מסודרות ללא הפרדת דוברים',
        lblIdle: 'כיבוי אוטומטי ללא קבצים (דקות, 0 = ללא כיבוי)',
        lblRepo: 'מאגר עדכונים (נעול לאבטחה)',
        logsTitle: 'יומן מערכת חי',
        btnCopy: 'העתק יומן',
        statusProcessing: (p) => 'מתמלל ' + p + '%',
        statusPaused: 'תמלול מושהה',
        statusIdle: 'פעיל וממתין',
        statusError: 'שגיאה בעיבוד',
        statusStopped: 'השירות כבוי',
        chunkTag: (i, n) => 'מקטע ' + i + ' מתוך ' + n,
        etaPrefix: 'נותרו ~',
        etaCalculating: 'מחשב זמן לסיום...',
        pausedEta: 'מושהה (התקדמות נשמרה)',
        idleJobTitle: 'אין קובץ בעיבוד כרגע',
        idleJobSub: 'השירות מאזין לתיקיית המעקב ויתחיל אוטומטית ברגע שיישמר קובץ חדש',
        idleCountdown: (m) => 'כיבוי בעוד ' + m + ' דק\\' ללא קבצים',
        savedOk: 'ההגדרות נשמרו והוחלו בהצלחה. קיצורי הדרך בתיקייה עודכנו.',
        clearedOk: 'מפתח ה-API נוקה מ-.env. בטוח לשיתוף.',
        upToDate: (c) => 'הגרסה שלך מעודכנת (' + c + ').',
        updateAvailable: (c, m) => 'זמין עדכון חדש (' + c + '): ' + m + ' — קובץ ה-.env וההיסטוריה יישמרו.',
        updatedOk: (c) => 'העדכון הותקן (' + c + '). הפעל מחדש את השירות ממגש המערכת כדי להחיל.',
        modelsRefreshed: (n) => 'נטענו ' + n + ' מודלים עדכניים מ-Gemini API.',
        toastPaused: 'התמלול הושהה בצורה בטוחה. המקטעים שתומללו נשמרים עד שתלחץ המשך.',
        toastResumed: 'התמלול ממשיך מהמקטע הבא.',
        toastCancelling: 'מבטל את התמלול — קובץ ההקלטה המקורי נשמר ללא שינוי.',
        toastCopied: 'היומן הועתק ללוח.',
        toastPdfLaunched: 'חלונית בחירת התמלולים להמרה ל-PDF נפתחה.',
      },
    };

    const detectLang = () => {
      const saved = localStorage.getItem('lt_lang');
      if (saved === 'he' || saved === 'en') return saved;
      return (navigator.language || 'en').toLowerCase().startsWith('he') ? 'he' : 'en';
    };

    const detectTheme = () => {
      const saved = localStorage.getItem('lt_theme');
      if (saved === 'light' || saved === 'dark') return saved;
      return 'dark';
    };

    let currentLang = detectLang();
    let currentTheme = detectTheme();
    let selectedMode = 'diarize_smart';
    let lastSnapshot = null;

    const t = () => I18N[currentLang];
    const fmt = (n) => Number(n || 0).toLocaleString('en-US');

    function showToast(msg) {
      document.getElementById('toastMsg').textContent = msg;
      document.getElementById('toastBar').classList.remove('hidden');
    }

    function applyTheme() {
      document.getElementById('app').setAttribute('data-theme', currentTheme);
      document.getElementById('themeIconSun').classList.toggle('hidden', currentTheme !== 'dark');
      document.getElementById('themeIconMoon').classList.toggle('hidden', currentTheme === 'dark');
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) metaTheme.setAttribute('content', currentTheme === 'dark' ? '#111113' : '#f5f5f4');
    }

    function applyLanguage() {
      const tr = t();
      document.documentElement.lang = currentLang;
      document.documentElement.dir = tr.dir;
      document.getElementById('brandName').textContent = tr.brand;
      document.getElementById('langCode').textContent = tr.langCode;
      document.getElementById('apiKeyInput').placeholder = tr.apiKeyPlaceholder;
      document.querySelectorAll('[data-i18n]').forEach((el) => {
        const k = el.getAttribute('data-i18n');
        if (typeof tr[k] === 'string') el.textContent = tr[k];
      });
      if (lastSnapshot) renderSnapshot(lastSnapshot);
    }

    function selectModeCard(mode) {
      selectedMode = mode || 'diarize_smart';
      document.querySelectorAll('#modeCards .radio-card').forEach((card) => {
        const isSel = card.getAttribute('data-mode') === selectedMode;
        card.classList.toggle('selected', isSel);
        const ico = card.querySelector('svg');
        if (ico) ico.style.color = isSel ? 'var(--brand)' : 'var(--ink-3)';
      });
    }

    function setStepStyle(id, dotId, status, isPaused) {
      const el = document.getElementById(id);
      const dot = document.getElementById(dotId);
      el.classList.remove('done', 'active');
      if (status === 'done') {
        el.classList.add('done');
        dot.style.background = 'var(--ok)';
      } else if (status === 'active') {
        el.classList.add('active');
        dot.style.background = isPaused ? 'var(--warn)' : 'var(--brand)';
      } else {
        dot.style.background = 'var(--hairline-strong)';
      }
    }

    function makeSvg(paths, size = 14) {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('width', String(size));
      svg.setAttribute('height', String(size));
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '1.8');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      svg.style.flexShrink = '0';
      for (const spec of paths) {
        const node = document.createElementNS(ns, spec[0]);
        for (const [k, v] of Object.entries(spec[1])) node.setAttribute(k, String(v));
        svg.appendChild(node);
      }
      return svg;
    }

    let lastIconKey = '';
    const RING_CIRCUMFERENCE = 2 * Math.PI * 18;

    function updateAppIconProgress(state, percent) {
      const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
      const isProcessing = state === 'processing';
      const isPaused = state === 'paused';
      const isActive = isProcessing || isPaused;

      // 1. Update in-app header brand icon progress ring
      const ringEl = document.getElementById('brandRing');
      const ringFill = document.getElementById('brandRingFill');
      if (ringEl && ringFill) {
        if (isActive) {
          ringEl.classList.add('active');
          ringFill.classList.toggle('paused', isPaused);
          const pct = Math.max(2, clamped);
          ringFill.setAttribute('stroke-dashoffset', String(RING_CIRCUMFERENCE * (1 - pct / 100)));
        } else {
          ringEl.classList.remove('active');
          ringFill.classList.remove('paused');
          ringFill.setAttribute('stroke-dashoffset', String(RING_CIRCUMFERENCE));
        }
      }

      // 2. Update dynamic Window & Taskbar favicon (bucketed to 2% steps to avoid DOM churn)
      const bucket = isActive ? Math.round(clamped / 2) * 2 : -1;
      const key = (isActive ? state : 'idle') + ':' + bucket;
      if (key === lastIconKey) return;
      lastIconKey = key;

      const oldLink = document.getElementById('appFavicon');
      if (!oldLink) return;
      const setFaviconHref = (href) => {
        const next = document.createElement('link');
        next.id = 'appFavicon';
        next.rel = 'icon';
        next.type = 'image/png';
        next.sizes = '128x128';
        next.href = href;
        oldLink.replaceWith(next);
      };
      if (!isActive) {
        setFaviconHref('/icon.png');
        return;
      }

      try {
        const size = 128;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const cx = size / 2;
        const cy = size / 2;

        // Outer circular track
        ctx.beginPath();
        ctx.arc(cx, cy, 56, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(161, 161, 170, 0.34)';
        ctx.lineWidth = 11;
        ctx.stroke();

        // Active circular progress arc (12 o'clock clockwise)
        const sweep = Math.max(0.04, clamped / 100) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(cx, cy, 56, -Math.PI / 2, -Math.PI / 2 + sweep);
        ctx.strokeStyle = isPaused ? '#f59e0b' : '#22c55e';
        ctx.lineWidth = 11;
        ctx.lineCap = 'round';
        ctx.stroke();

        // Inner blue app circle
        const grad = ctx.createLinearGradient(0, 22, 0, 106);
        grad.addColorStop(0, '#3b82f6');
        grad.addColorStop(1, '#2563eb');
        ctx.beginPath();
        ctx.arc(cx, cy, 42, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();

        // 4 crisp white waveform bars centered inside
        ctx.fillStyle = '#ffffff';
        const bars = [
          [38, 55, 9, 18],
          [52, 40, 9, 48],
          [66, 48, 9, 32],
          [80, 58, 9, 12],
        ];
        for (const [bx, by, bw, bh] of bars) {
          const r = 4.5;
          ctx.beginPath();
          ctx.moveTo(bx + r, by);
          ctx.lineTo(bx + bw - r, by);
          ctx.quadraticCurveTo(bx + bw, by, bx + bw, by + r);
          ctx.lineTo(bx + bw, by + bh - r);
          ctx.quadraticCurveTo(bx + bw, by + bh, bx + bw - r, by + bh);
          ctx.lineTo(bx + r, by + bh);
          ctx.quadraticCurveTo(bx, by + bh, bx, by + bh - r);
          ctx.lineTo(bx, by + r);
          ctx.quadraticCurveTo(bx, by, bx + r, by);
          ctx.closePath();
          ctx.fill();
        }

        setFaviconHref(canvas.toDataURL('image/png'));
      } catch {}
    }

    function renderSnapshot(d) {
      const tr = t();
      const isProcessing = d.state === 'processing';
      const isPaused = d.state === 'paused' || Boolean(d.paused && d.currentFile);
      const isActiveJob = isProcessing || isPaused;

      updateAppIconProgress(isPaused ? 'paused' : d.state, d.percent);

      document.getElementById('watchDir').textContent = d.watchDir || '';

      const dot = document.getElementById('statusDot');
      const statusLbl = document.getElementById('statusLabel');
      const jobIcon = document.getElementById('jobIconBox');
      const jobTitle = document.getElementById('jobTitle');
      const jobSub = document.getElementById('jobSubtitle');
      const tag = document.getElementById('jobStateTag');
      const actions = document.getElementById('jobActions');
      const progSec = document.getElementById('progressSection');
      const fill = document.getElementById('progressFill');
      const pauseBtn = document.getElementById('btnPauseResume');
      const pauseLbl = document.getElementById('pauseResumeLabel');
      const icoPause = document.getElementById('icoPause');
      const icoPlay = document.getElementById('icoPlay');
      const etaWrap = document.getElementById('etaWrap');
      const etaVal = document.getElementById('etaVal');

      if (isPaused) {
        dot.style.background = 'var(--warn)';
        statusLbl.textContent = tr.statusPaused;
        document.title = tr.statusPaused + ' · ' + (d.currentFile || '') + ' – ' + tr.appTitle;
        jobIcon.style.background = 'var(--warn-soft)';
        jobIcon.style.color = 'var(--warn)';
        jobTitle.textContent = d.currentFile || tr.idleJobTitle;
        jobSub.textContent = d.detail ? (d.stage + ' (' + d.detail + ')') : d.stage;
        tag.classList.remove('hidden');
        tag.textContent = tr.statusPaused;
        tag.style.background = 'var(--warn-soft)';
        tag.style.color = 'var(--warn)';
        actions.classList.remove('hidden');
        progSec.classList.remove('hidden');
        fill.classList.add('paused');
        pauseBtn.className = 'btn btn-warn';
        icoPause.classList.add('hidden');
        icoPlay.classList.remove('hidden');
        pauseLbl.textContent = tr.btnResume;
        etaWrap.style.color = 'var(--warn)';
        etaVal.textContent = tr.pausedEta;
      } else if (isProcessing) {
        const pct = Math.round(Number(d.percent) || 0);
        dot.style.background = 'var(--brand)';
        statusLbl.textContent = tr.statusProcessing(pct);
        document.title = pct + '% · ' + (d.currentFile || '') + ' – ' + tr.appTitle;
        jobIcon.style.background = 'var(--brand-soft)';
        jobIcon.style.color = 'var(--brand)';
        jobTitle.textContent = d.currentFile || tr.idleJobTitle;
        jobSub.textContent = d.detail ? (d.stage + ' (' + d.detail + ')') : d.stage;
        if (d.totalChunks > 0 && d.chunkIndex > 0) {
          tag.classList.remove('hidden');
          tag.textContent = tr.chunkTag(d.chunkIndex, d.totalChunks);
          tag.style.background = 'var(--brand-soft)';
          tag.style.color = 'var(--brand)';
        } else {
          tag.classList.add('hidden');
        }
        actions.classList.remove('hidden');
        progSec.classList.remove('hidden');
        fill.classList.remove('paused');
        pauseBtn.className = 'btn';
        icoPause.classList.remove('hidden');
        icoPlay.classList.add('hidden');
        pauseLbl.textContent = tr.btnPause;
        etaWrap.style.color = 'var(--brand)';
        etaVal.textContent = d.eta ? (tr.etaPrefix + d.eta) : tr.etaCalculating;
      } else if (d.state === 'error') {
        dot.style.background = 'var(--danger)';
        statusLbl.textContent = tr.statusError;
        document.title = tr.statusError + ' – ' + tr.pageTitle;
        jobIcon.style.background = 'var(--danger-soft)';
        jobIcon.style.color = 'var(--danger)';
        jobTitle.textContent = tr.idleJobTitle;
        jobSub.textContent = tr.idleJobSub;
        tag.classList.add('hidden');
        actions.classList.add('hidden');
        progSec.classList.add('hidden');
        document.getElementById('cancelConfirmBox').classList.add('hidden');
      } else {
        dot.style.background = 'var(--ok)';
        statusLbl.textContent = tr.statusIdle;
        document.title = tr.pageTitle;
        jobIcon.style.background = 'var(--surface-subtle)';
        jobIcon.style.color = 'var(--ink-3)';
        jobTitle.textContent = tr.idleJobTitle;
        jobSub.textContent = tr.idleJobSub;
        tag.classList.add('hidden');
        actions.classList.add('hidden');
        progSec.classList.add('hidden');
        document.getElementById('cancelConfirmBox').classList.add('hidden');
      }

      if (isActiveJob) {
        const clamped = Math.max(0, Math.min(100, Number(d.percent) || 0));
        fill.style.width = clamped + '%';
        document.getElementById('percentVal').textContent = Math.round(clamped) + '%';
        document.getElementById('elapsedVal').textContent = d.elapsed || '00:00';

        // Pipeline step states
        const p = clamped;
        setStepStyle('step1', 'step1Dot', p >= 15 ? 'done' : 'active', isPaused);
        setStepStyle('step2', 'step2Dot', p >= 85 ? 'done' : (p >= 15 ? 'active' : 'pending'), isPaused);
        setStepStyle('step3', 'step3Dot', p >= 95 ? 'done' : (p >= 85 ? 'active' : 'pending'), isPaused);
        setStepStyle('step4', 'step4Dot', p >= 95 ? 'active' : 'pending', isPaused);
      }

      const errBox = document.getElementById('errorCallout');
      if (d.lastError && d.state === 'error') {
        errBox.classList.remove('hidden');
        document.getElementById('errorDetail').textContent = d.lastError.fileName + ': ' + d.lastError.message;
      } else {
        errBox.classList.add('hidden');
      }

      const idleEl = document.getElementById('idleCountdown');
      if (d.idleDeadline && !isActiveJob) {
        const minsLeft = Math.max(0, Math.ceil((new Date(d.idleDeadline).getTime() - Date.now()) / 60000));
        idleEl.textContent = tr.idleCountdown(minsLeft);
      } else {
        idleEl.textContent = '';
      }

      // Queue (strict DOM API, zero innerHTML)
      const q = Array.isArray(d.queue) ? d.queue : [];
      document.getElementById('queueBadge').textContent = String(q.length);
      const qList = document.getElementById('queueList');
      qList.replaceChildren();
      if (q.length) {
        q.forEach((name, idx) => {
          const row = document.createElement('div');
          row.className = 'queue-item';
          const left = document.createElement('div');
          left.className = 'queue-left';
          const num = document.createElement('span');
          num.className = 'num';
          num.style.color = 'var(--ink-3)';
          num.style.fontSize = '12px';
          num.style.width = '18px';
          num.textContent = String(idx + 1);
          const ico = makeSvg([['path', { d: 'M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z' }], ['polyline', { points: '14 2 14 8 20 8' }]], 14);
          ico.style.color = 'var(--ink-3)';
          const label = document.createElement('span');
          label.className = 'truncate';
          label.textContent = String(name);
          left.append(num, ico, label);

          const right = document.createElement('span');
          right.style.fontSize = '12px';
          right.style.color = 'var(--ink-3)';
          right.style.flexShrink = '0';
          right.textContent = tr.waitingLbl;

          row.append(left, right);
          qList.appendChild(row);
        });
      } else {
        const empty = document.createElement('div');
        empty.className = 'queue-empty';
        empty.textContent = tr.queueEmptyMsg;
        qList.appendChild(empty);
      }

      // API Usage
      const cu = d.currentUsage || {};
      const tu = d.totalUsage || {};
      document.getElementById('curTokens').textContent = fmt(cu.totalTokens);
      document.getElementById('curTokensSub').textContent = tr.inOut(fmt(cu.totalInputTokens), fmt(cu.totalOutputTokens));
      document.getElementById('totTokens').textContent = fmt(tu.totalTokens);
      document.getElementById('totTokensSub').textContent = tr.inOut(fmt(tu.totalInputTokens), fmt(tu.totalOutputTokens));
      document.getElementById('totRequests').textContent = fmt(tu.apiRequests);
      document.getElementById('totCost').textContent = '$' + Number(tu.estimatedCostUsd || 0).toFixed(3);

      // History Table (strict DOM API, zero innerHTML)
      const hist = Array.isArray(d.history) ? d.history : [];
      const tbody = document.getElementById('historyBody');
      const locale = currentLang === 'he' ? 'he-IL' : undefined;
      tbody.replaceChildren();
      if (hist.length) {
        for (const h of hist) {
          const row = document.createElement('tr');

          const tdFile = document.createElement('td');
          tdFile.style.fontWeight = '500';
          tdFile.textContent = String(h.fileName || '');

          const tdStatus = document.createElement('td');
          const badge = document.createElement('span');
          badge.className = 'status-inline';
          if (h.status === 'completed') {
            badge.style.color = 'var(--ok)';
            badge.append(makeSvg([['polyline', { points: '20 6 9 17 4 12' }]], 13));
            badge.append(document.createTextNode(tr.doneBadge));
          } else if (h.status === 'cancelled') {
            badge.style.color = 'var(--ink-3)';
            badge.append(makeSvg([['circle', { cx: 12, cy: 12, r: 10 }], ['line', { x1: 15, y1: 9, x2: 9, y2: 15 }], ['line', { x1: 9, y1: 9, x2: 15, y2: 15 }]], 13));
            badge.append(document.createTextNode(tr.cancelBadge));
          } else {
            badge.style.color = 'var(--danger)';
            badge.append(makeSvg([['circle', { cx: 12, cy: 12, r: 10 }], ['line', { x1: 12, y1: 8, x2: 12, y2: 12 }], ['line', { x1: 12, y1: 16, x2: 12.01, y2: 16 }]], 13));
            badge.append(document.createTextNode(tr.errBadge));
          }
          tdStatus.appendChild(badge);

          const tdElapsed = document.createElement('td');
          tdElapsed.className = 'num';
          tdElapsed.style.color = 'var(--ink-2)';
          tdElapsed.textContent = String(h.elapsed || '—');

          const tdTok = document.createElement('td');
          tdTok.className = 'num';
          tdTok.style.color = 'var(--ink-2)';
          tdTok.textContent = h.usage ? fmt(h.usage.totalTokens) : '—';

          const tdDate = document.createElement('td');
          tdDate.className = 'num';
          tdDate.style.color = 'var(--ink-3)';
          tdDate.style.fontSize = '12px';
          tdDate.textContent = new Date(h.completedAt).toLocaleString(locale);

          row.append(tdFile, tdStatus, tdElapsed, tdTok, tdDate);
          tbody.appendChild(row);
        }
      } else {
        const emptyRow = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 5;
        td.style.textAlign = 'center';
        td.style.padding = '28px';
        td.style.color = 'var(--ink-3)';
        td.textContent = tr.historyEmpty;
        emptyRow.appendChild(td);
        tbody.appendChild(emptyRow);
      }

      document.getElementById('logsPre').textContent = (d.recentLogs || []).join('\\n');
    }

    async function loadModels(showFeedback = false) {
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
        if (showFeedback && Array.isArray(d.summaryModels)) {
          showToast(t().modelsRefreshed(d.summaryModels.length));
        }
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
        selectModeCard(s.transcribeMode || 'diarize_smart');
        document.getElementById('githubRepoInput').value = s.githubRepo || '';
        document.getElementById('activeModelsLabel').textContent = (s.transcribeModel || 'gemini-transcribe-1');
        const keyStat = document.getElementById('apiKeyStatus');
        keyStat.textContent = s.hasApiKey ? tr.apiKeySet(s.maskedApiKey) : tr.apiKeyUnset;
        keyStat.style.color = s.hasApiKey ? 'var(--ok)' : 'var(--ink-3)';
      } catch {}
    }

    async function refreshOnce() {
      const tr = t();
      try {
        const res = await fetch('/api/status', { cache: 'no-store' });
        const d = await res.json();
        if (d.bootId && INITIAL_BOOT_ID && d.bootId !== INITIAL_BOOT_ID) {
          window.location.reload();
          return;
        }
        lastSnapshot = d;
        renderSnapshot(d);
      } catch {
        document.getElementById('statusDot').style.background = 'var(--danger)';
        document.getElementById('statusLabel').textContent = tr.statusStopped;
      }
    }

    async function pollLoop() {
      await refreshOnce();
      setTimeout(pollLoop, 1500);
    }

    // Navigation Tabs
    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-tab');
        document.querySelectorAll('[data-tab]').forEach((b) => {
          b.setAttribute('aria-selected', b.getAttribute('data-tab') === target ? 'true' : 'false');
        });
        ['overview', 'history', 'settings', 'logs'].forEach((id) => {
          document.getElementById('view-' + id).classList.toggle('hidden', id !== target);
        });
      });
    });

    // Theme & Language
    document.getElementById('btnTheme').addEventListener('click', () => {
      currentTheme = currentTheme === 'dark' ? 'light' : 'dark';
      localStorage.setItem('lt_theme', currentTheme);
      applyTheme();
    });
    document.getElementById('btnLang').addEventListener('click', () => {
      currentLang = currentLang === 'he' ? 'en' : 'he';
      localStorage.setItem('lt_lang', currentLang);
      applyLanguage();
      loadSettings();
    });

    // Pause / Resume Job
    document.getElementById('btnPauseResume').addEventListener('click', async () => {
      const tr = t();
      const isCurrentlyPaused = lastSnapshot && (lastSnapshot.state === 'paused' || lastSnapshot.paused);
      const endpoint = isCurrentlyPaused ? '/api/job/resume' : '/api/job/pause';
      try {
        const res = await fetch(endpoint, { method: 'POST', headers: authHeaders(false) });
        if (res.ok) {
          showToast(isCurrentlyPaused ? tr.toastResumed : tr.toastPaused);
          await refreshOnce();
        }
      } catch {}
    });

    // Cancel Job (inline confirm)
    document.getElementById('btnCancelJob').addEventListener('click', () => {
      document.getElementById('cancelConfirmBox').classList.remove('hidden');
    });
    document.getElementById('btnCancelDismiss').addEventListener('click', () => {
      document.getElementById('cancelConfirmBox').classList.add('hidden');
    });
    document.getElementById('btnCancelConfirm').addEventListener('click', async () => {
      document.getElementById('cancelConfirmBox').classList.add('hidden');
      try {
        const res = await fetch('/api/job/cancel', { method: 'POST', headers: authHeaders(false) });
        if (res.ok) {
          showToast(t().toastCancelling);
          await refreshOnce();
        }
      } catch {}
    });

    // Updates (inline banner instead of alert/confirm)
    document.getElementById('btnUpdate').addEventListener('click', async () => {
      const btn = document.getElementById('btnUpdate');
      const lbl = document.getElementById('updateBtnLabel');
      const tr = t();
      btn.disabled = true;
      lbl.textContent = tr.checking;
      try {
        const res = await fetch('/api/update/check', { cache: 'no-store' });
        const d = await res.json();
        if (!res.ok || d.error) {
          showToast(d.error || ('HTTP ' + res.status));
        } else if (!d.configured) {
          showToast(d.message);
        } else if (!d.hasUpdate) {
          showToast(tr.upToDate('v' + (d.remoteVersion || d.localVersion) + ' · ' + d.remoteCommit));
        } else {
          document.getElementById('updateBannerText').textContent =
            tr.updateAvailable('v' + (d.remoteVersion || '?') + ' · ' + d.remoteCommit, d.commitMessage || '');
          document.getElementById('updateBanner').classList.remove('hidden');
        }
      } catch {
        showToast('Network error');
      } finally {
        btn.disabled = false;
        lbl.textContent = t().btnUpdates;
      }
    });

    document.getElementById('btnUpdateDismiss').addEventListener('click', () => {
      document.getElementById('updateBanner').classList.add('hidden');
    });

    document.getElementById('btnUpdateInstall').addEventListener('click', async () => {
      const installBtn = document.getElementById('btnUpdateInstall');
      const tr = t();
      installBtn.disabled = true;
      installBtn.textContent = tr.updating;
      try {
        const upRes = await fetch('/api/update/apply', { method: 'POST', headers: authHeaders(false) });
        const upData = await upRes.json();
        document.getElementById('updateBanner').classList.add('hidden');
        if (upRes.ok) {
          showToast(tr.updatedOk(upData.commit));
        } else {
          showToast(upData.error || ('HTTP ' + upRes.status));
        }
      } catch {
        showToast('Network error');
      } finally {
        installBtn.disabled = false;
        installBtn.textContent = t().btnInstallNow;
      }
    });

    // Export PDF button in History tab
    document.getElementById('btnExportPdf').addEventListener('click', async () => {
      try {
        const res = await fetch('/api/export-pdf', { method: 'POST', headers: authHeaders(false) });
        if (res.ok) showToast(t().toastPdfLaunched);
      } catch {}
    });

    // Settings Controls
    document.querySelectorAll('#modeCards .radio-card').forEach((card) => {
      card.addEventListener('click', () => selectModeCard(card.getAttribute('data-mode')));
    });

    document.getElementById('btnToggleKeyVis').addEventListener('click', () => {
      const inp = document.getElementById('apiKeyInput');
      inp.type = inp.type === 'password' ? 'text' : 'password';
    });

    document.getElementById('btnRefreshModels').addEventListener('click', () => loadModels(true));

    document.getElementById('browseBtn').addEventListener('click', async () => {
      try {
        const res = await fetch('/api/browse-folder', { method: 'POST', headers: authHeaders(false) });
        const d = await res.json();
        if (d.path) document.getElementById('watchDirInput').value = d.path;
      } catch {}
    });

    document.getElementById('clearKeyBtn').addEventListener('click', () => {
      document.getElementById('clearKeyConfirmBox').classList.remove('hidden');
    });
    document.getElementById('btnClearDismiss').addEventListener('click', () => {
      document.getElementById('clearKeyConfirmBox').classList.add('hidden');
    });
    document.getElementById('btnClearConfirm').addEventListener('click', async () => {
      document.getElementById('clearKeyConfirmBox').classList.add('hidden');
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ clearApiKey: true }),
      });
      if (res.ok) {
        document.getElementById('apiKeyInput').value = '';
        showToast(t().clearedOk);
        loadSettings();
      }
    });

    document.getElementById('saveSettingsBtn').addEventListener('click', async () => {
      const payload = {
        watchDir: document.getElementById('watchDirInput').value.trim(),
        transcribeModel: document.getElementById('transcribeModelInput').value.trim(),
        summaryModel: document.getElementById('summaryModelInput').value.trim(),
        transcribeMode: selectedMode,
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
        showToast(t().savedOk);
        loadSettings();
        refreshOnce();
      } else {
        showToast(d.error || ('HTTP ' + res.status));
      }
    });

    // Copy Log & Toast Close
    document.getElementById('btnCopyLog').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(document.getElementById('logsPre').textContent || '');
        showToast(t().toastCopied);
      } catch {}
    });
    document.getElementById('toastClose').addEventListener('click', () => {
      document.getElementById('toastBar').classList.add('hidden');
    });

    applyTheme();
    applyLanguage();
    loadModels(false);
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
    appVersion = '1.5.0',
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
    onPauseJob = null,
    onResumeJob = null,
    onCancelJob = null,
    onExportPdf = null,
  }) {
    this.port = port;
    this.appVersion = appVersion;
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
    this.onPauseJob = onPauseJob;
    this.onResumeJob = onResumeJob;
    this.onCancelJob = onCancelJob;
    this.onExportPdf = onExportPdf;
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
    if (!originHeader) return true;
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

        if (reqPath === '/icon.png' && req.method === 'GET') {
          this._verifyLocalRequest(req);
          const png = getAppIconPng();
          res.writeHead(200, {
            ...BASE_SECURITY_HEADERS,
            'Content-Type': 'image/png',
            'Cache-Control': 'public, max-age=86400',
          });
          res.end(png);
          return;
        }

        if (reqPath === '/favicon.ico' && req.method === 'GET') {
          this._verifyLocalRequest(req);
          const ico = getAppIconIco();
          res.writeHead(200, {
            ...BASE_SECURITY_HEADERS,
            'Content-Type': 'image/x-icon',
            'Cache-Control': 'public, max-age=86400',
          });
          res.end(ico);
          return;
        }

        if (reqPath === '/manifest.json' && req.method === 'GET') {
          this._verifyLocalRequest(req);
          const manifest = {
            name: 'Automatic Lecture Transcriber',
            short_name: 'Lecture Transcriber',
            start_url: '/',
            display: 'standalone',
            background_color: '#111113',
            theme_color: '#111113',
            icons: [
              { src: '/icon.png', sizes: '128x128', type: 'image/png', purpose: 'any' },
            ],
          };
          this._sendJson(res, 200, manifest, { 'Content-Type': 'application/manifest+json; charset=utf-8' });
          return;
        }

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

        if (reqPath === '/api/job/pause' && req.method === 'POST') {
          this._verifyLocalRequest(req, { requireCsrf: true });
          const result = this.onPauseJob ? await this.onPauseJob() : { paused: false };
          this._sendJson(res, 200, result);
          return;
        }

        if (reqPath === '/api/job/resume' && req.method === 'POST') {
          this._verifyLocalRequest(req, { requireCsrf: true });
          const result = this.onResumeJob ? await this.onResumeJob() : { paused: false };
          this._sendJson(res, 200, result);
          return;
        }

        if (reqPath === '/api/job/cancel' && req.method === 'POST') {
          this._verifyLocalRequest(req, { requireCsrf: true });
          const result = this.onCancelJob ? await this.onCancelJob() : { cancelled: false };
          this._sendJson(res, 200, result);
          return;
        }

        if (reqPath === '/api/export-pdf' && req.method === 'POST') {
          this._verifyLocalRequest(req, { requireCsrf: true });
          const result = this.onExportPdf ? await this.onExportPdf() : { launched: false };
          this._sendJson(res, 200, result);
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
            .replace('__LT_BOOT_ID__', this.bootId)
            .replace('__LT_APP_VERSION__', this.appVersion);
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
