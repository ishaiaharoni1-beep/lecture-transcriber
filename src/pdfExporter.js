import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function detectDocumentDirection(markdown) {
  const text = String(markdown || '');
  const hebrewChars = (text.match(/[\u0590-\u05FF]/g) || []).length;
  const latinChars = (text.match(/[A-Za-z]/g) || []).length;
  if (hebrewChars >= 10 && hebrewChars >= latinChars * 0.25) {
    return { dir: 'rtl', lang: 'he' };
  }
  return { dir: 'ltr', lang: 'en' };
}

function renderInlineMarkdown(rawLine) {
  // 1. Extract inline code spans first so formatting inside code is untouched
  const codeSpans = [];
  let line = rawLine.replace(/`([^`]+)`/g, (_m, code) => {
    const idx = codeSpans.length;
    codeSpans.push(`<code dir="ltr">${escapeHtml(code)}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });

  // 2. Escape all remaining HTML to prevent XSS/injection inside headless browser
  line = escapeHtml(line);

  // 3. Highlight speaker + timestamp headings like **[00:05] Speaker 1:**
  line = line.replace(
    /\*\*\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s+([^*]+?):\*\*/g,
    '<span class="speaker-turn"><span class="ts" dir="ltr">$1</span> <strong class="speaker-name">$2:</strong></span>',
  );

  // 4. Bold+Italic, Bold, Italic, Strikethrough
  line = line.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
  line = line.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  line = line.replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>');
  line = line.replace(/~~([^~]+)~~/g, '<del>$1</del>');

  // 5. Restore inline code spans
  line = line.replace(/\u0000CODE(\d+)\u0000/g, (_m, i) => codeSpans[Number(i)] || '');
  return line;
}

function isTableSeparator(line) {
  return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
}

function splitTableRow(line) {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((cell) => cell.trim());
}

/**
 * Pure-JS Markdown to semantic HTML converter tailored for academic lecture transcripts.
 * Strictly escapes all raw HTML so untrusted transcript content cannot execute scripts.
 */
export function markdownToHtmlBody(markdown) {
  const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block ```
    if (trimmed.startsWith('```')) {
      const codeLines = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // closing ```
      out.push(`<pre dir="ltr"><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      out.push('<hr />');
      i++;
      continue;
    }

    // Headings # .. ####
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      out.push(`<h${level}>${renderInlineMarkdown(headingMatch[2])}</h${level}>`);
      i++;
      continue;
    }

    // Blockquote (> ...)
    if (trimmed.startsWith('>')) {
      const quoteLines = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      const isMetaCard = quoteLines.some((q) => /\*\*(Source|Duration|Date|מקור|משך|תאריך):\*\*/i.test(q));
      const cls = isMetaCard ? ' class="meta-card"' : '';
      out.push(`<blockquote${cls}>${quoteLines.map((q) => renderInlineMarkdown(q)).join('<br />')}</blockquote>`);
      continue;
    }

    // Markdown table
    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(line);
      i += 2; // skip header + separator
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      const thead = `<thead><tr>${headers.map((h) => `<th>${renderInlineMarkdown(h)}</th>`).join('')}</tr></thead>`;
      const tbody = rows.length
        ? `<tbody>${rows.map((r) => `<tr>${headers.map((_h, idx) => `<td>${renderInlineMarkdown(r[idx] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody>`
        : '';
      out.push(`<div class="table-wrap"><table>${thead}${tbody}</table></div>`);
      continue;
    }

    // Unordered list (- or *)
    if (/^\s*[-*+]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        const m = lines[i].match(/^(\s*)[-*+]\s+(.*)$/);
        const nested = m[1].length >= 2;
        items.push(`<li${nested ? ' class="nested"' : ''}>${renderInlineMarkdown(m[2])}</li>`);
        i++;
      }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // Ordered list (1. )
    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        const m = lines[i].match(/^\s*\d+\.\s+(.*)$/);
        items.push(`<li>${renderInlineMarkdown(m[1])}</li>`);
        i++;
      }
      out.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    // Paragraph (collect consecutive plain lines)
    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('>') &&
      !/^(#{1,4})\s+/.test(lines[i].trim()) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim()) &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    const isSpeakerPara = paraLines.length > 0 && /^\*\*\[\d{1,2}:\d{2}/.test(paraLines[0]);
    const pCls = isSpeakerPara ? ' class="turn-block"' : '';
    out.push(`<p${pCls}>${paraLines.map((l) => renderInlineMarkdown(l)).join('<br />')}</p>`);
  }

  return out.join('\n');
}

export function buildPrintableHtml(markdown, title = 'Lecture Transcript') {
  const { dir, lang } = detectDocumentDirection(markdown);
  const body = markdownToHtmlBody(markdown);
  const borderSide = dir === 'rtl' ? 'border-right' : 'border-left';
  const listPadSide = dir === 'rtl' ? 'padding-right' : 'padding-left';

  return `<!DOCTYPE html>
<html lang="${lang}" dir="${dir}">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page {
      size: A4;
      margin: 18mm 16mm 18mm 16mm;
    }
    * { box-sizing: border-box; }
    body {
      font-family: "Segoe UI", "Heebo", "Rubik", "Arial", system-ui, -apple-system, sans-serif;
      color: #0f172a;
      background: #ffffff;
      font-size: 10.8pt;
      line-height: 1.65;
      margin: 0;
      padding: 0;
    }
    h1 {
      font-size: 21pt;
      font-weight: 800;
      color: #0f172a;
      margin: 0 0 10pt 0;
      padding-bottom: 8pt;
      border-bottom: 2.5pt solid #2563eb;
      line-height: 1.25;
      break-after: avoid;
    }
    h2 {
      font-size: 14.5pt;
      font-weight: 700;
      color: #1e3a8a;
      margin: 18pt 0 8pt 0;
      padding-bottom: 4pt;
      border-bottom: 1pt solid #dbeafe;
      break-after: avoid;
    }
    h3 {
      font-size: 12pt;
      font-weight: 700;
      color: #1e293b;
      margin: 13pt 0 5pt 0;
      break-after: avoid;
    }
    h4 {
      font-size: 11pt;
      font-weight: 700;
      color: #334155;
      margin: 10pt 0 4pt 0;
      break-after: avoid;
    }
    p {
      margin: 0 0 8pt 0;
      orphans: 3;
      widows: 3;
    }
    p.turn-block {
      margin: 0 0 10pt 0;
      padding: 6pt 10pt;
      background: #f8fafc;
      ${borderSide}: 2.5pt solid #93c5fd;
      border-radius: 4pt;
      break-inside: avoid;
    }
    .speaker-turn {
      display: inline-flex;
      align-items: center;
      gap: 5pt;
      margin-bottom: 2pt;
    }
    .ts {
      display: inline-block;
      font-family: Consolas, "Courier New", monospace;
      font-size: 8.5pt;
      font-weight: 700;
      color: #1d4ed8;
      background: #dbeafe;
      padding: 1pt 5pt;
      border-radius: 4pt;
    }
    .speaker-name {
      color: #0f172a;
    }
    blockquote {
      margin: 10pt 0 14pt 0;
      padding: 9pt 12pt;
      background: #f8fafc;
      ${borderSide}: 3.5pt solid #3b82f6;
      border-radius: 5pt;
      color: #334155;
      font-size: 9.8pt;
      break-inside: avoid;
    }
    blockquote.meta-card {
      background: #eff6ff;
      ${borderSide}: 4pt solid #2563eb;
      color: #1e3a8a;
      font-size: 9.5pt;
    }
    ul, ol {
      margin: 4pt 0 10pt 0;
      ${listPadSide}: 18pt;
    }
    li {
      margin-bottom: 4pt;
    }
    li.nested {
      margin-top: 2pt;
      list-style-type: circle;
      ${listPadSide}: 6pt;
    }
    hr {
      border: none;
      border-top: 1pt solid #cbd5e1;
      margin: 14pt 0;
    }
    code {
      font-family: Consolas, "Courier New", monospace;
      font-size: 9.2pt;
      background: #f1f5f9;
      color: #0f172a;
      padding: 1pt 4pt;
      border-radius: 3pt;
      border: 0.5pt solid #e2e8f0;
    }
    pre {
      background: #f8fafc;
      border: 1pt solid #cbd5e1;
      border-radius: 6pt;
      padding: 9pt 11pt;
      overflow-x: auto;
      font-size: 9pt;
      line-height: 1.45;
      break-inside: avoid;
    }
    pre code {
      background: none;
      border: none;
      padding: 0;
    }
    .table-wrap {
      margin: 10pt 0 14pt 0;
      break-inside: avoid;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 9.5pt;
    }
    th, td {
      border: 0.8pt solid #cbd5e1;
      padding: 6pt 8pt;
      text-align: start;
    }
    th {
      background: #eff6ff;
      color: #1e3a8a;
      font-weight: 700;
    }
    tr:nth-child(even) td {
      background: #f8fafc;
    }
  </style>
</head>
<body>
${body}
</body>
</html>`;
}

export function findHeadlessBrowser(platform = process.platform, existsFn = fs.existsSync) {
  const candidates = [];
  if (platform === 'win32') {
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const local = process.env.LOCALAPPDATA || '';
    candidates.push(
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      local ? path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe') : '',
      path.join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
      local ? path.join(local, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe') : '',
    );
  } else if (platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    );
  } else {
    candidates.push(
      '/usr/bin/google-chrome',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/usr/bin/microsoft-edge',
    );
  }

  for (const candidate of candidates) {
    if (candidate && existsFn(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function getOutputPdfPath(mdPath) {
  const resolved = path.resolve(mdPath);
  const dir = path.dirname(resolved);
  const base = path.basename(resolved, path.extname(resolved));
  return path.join(dir, `${base}.pdf`);
}

export async function convertMarkdownFileToPdf(
  mdPath,
  {
    outputPdfPath = null,
    browserPath = null,
    execFileImpl = execFileAsync,
  } = {},
) {
  const resolvedMd = path.resolve(mdPath);
  if (!fs.existsSync(resolvedMd)) {
    throw new Error(`Markdown file not found: ${resolvedMd}`);
  }

  const browser = browserPath || findHeadlessBrowser();
  if (!browser) {
    throw new Error('Microsoft Edge or Google Chrome is required to generate PDFs, but neither was found.');
  }

  const markdown = fs.readFileSync(resolvedMd, 'utf8');
  const title = path.basename(resolvedMd, path.extname(resolvedMd));
  const pdfPath = path.resolve(outputPdfPath || getOutputPdfPath(resolvedMd));
  const html = buildPrintableHtml(markdown, title);

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lecture-pdf-'));
  const htmlPath = path.join(tempDir, 'transcript.html');
  const tempPdfPath = path.join(tempDir, 'output.pdf');
  const profileDir = path.join(tempDir, 'profile');

  try {
    fs.writeFileSync(htmlPath, html, 'utf8');
    fs.mkdirSync(path.dirname(pdfPath), { recursive: true });

    const fileUrl = pathToFileURL(htmlPath).href;
    const args = [
      '--headless',
      '--disable-gpu',
      '--disable-extensions',
      '--no-first-run',
      '--no-default-browser-check',
      '--no-pdf-header-footer',
      `--user-data-dir=${profileDir}`,
      `--print-to-pdf=${tempPdfPath}`,
      fileUrl,
    ];

    await execFileImpl(browser, args, { timeout: 60_000 });

    if (!fs.existsSync(tempPdfPath) || fs.statSync(tempPdfPath).size < 100) {
      throw new Error(`PDF generation did not produce a valid file for "${path.basename(resolvedMd)}".`);
    }

    const tmpFinalPdf = `${pdfPath}.tmp`;
    fs.copyFileSync(tempPdfPath, tmpFinalPdf);
    fs.renameSync(tmpFinalPdf, pdfPath);

    return { mdPath: resolvedMd, pdfPath };
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore temp cleanup errors
    }
  }
}

export async function convertMarkdownFilesToPdf(mdPaths, options = {}) {
  const results = [];
  for (const mdPath of mdPaths) {
    try {
      const converted = await convertMarkdownFileToPdf(mdPath, options);
      results.push({ ok: true, ...converted });
    } catch (err) {
      results.push({
        ok: false,
        mdPath: path.resolve(mdPath),
        error: err?.message || String(err),
      });
    }
  }
  return results;
}
