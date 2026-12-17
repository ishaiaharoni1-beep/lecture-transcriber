import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  detectDocumentDirection,
  markdownToHtmlBody,
  buildPrintableHtml,
  convertMarkdownFilesToPdf,
} from '../src/pdfExporter.js';

test('detectDocumentDirection selects RTL for Hebrew lectures and LTR for English lectures', () => {
  assert.deepEqual(
    detectDocumentDirection('# שיעור 1\n\nשלום לכולם, היום נלמד על שיווי משקל נאש ותורת המשחקים.'),
    { dir: 'rtl', lang: 'he' },
  );
  assert.deepEqual(
    detectDocumentDirection('# Lecture 1\n\nWelcome everyone, today we study Nash equilibrium.'),
    { dir: 'ltr', lang: 'en' },
  );
});

test('markdownToHtmlBody renders headings, tables, lists, speaker turns and escapes raw HTML (XSS)', () => {
  const md = [
    '# שיעור 1 – תורת המשחקים',
    '',
    '> **Source:** `שיעור 1.mp4` | **Duration:** 01:30:00',
    '',
    '## נושאים מרכזיים',
    '- **שיווי משקל נאש**',
    '  - תתי-נושא',
    '',
    '| שחקן | אסטרטגיה |',
    '| --- | --- |',
    '| A | שיתוף פעולה |',
    '',
    '**[00:05] מרצה:**',
    'שלום <script>alert(1)</script> לכולם!',
  ].join('\n');

  const html = buildPrintableHtml(md, 'שיעור 1');
  assert.ok(html.includes('lang="he" dir="rtl"'));
  assert.ok(html.includes('Content-Security-Policy'));
  assert.ok(html.includes('<h1>שיעור 1 – תורת המשחקים</h1>'));
  assert.ok(html.includes('class="meta-card"'));
  assert.ok(html.includes('<table>'));
  assert.ok(html.includes('class="speaker-turn"'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!html.includes('<script>alert(1)</script>'));
});

test('convertMarkdownFilesToPdf invokes headless browser with temp ASCII path and writes final PDF atomically', async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-exp-'));
  try {
    const md1 = path.join(tempDir, 'שיעור 1 - Transcript.md');
    const md2 = path.join(tempDir, 'Lecture 2 - Transcript.md');
    fs.writeFileSync(md1, '# שיעור 1\n\nתוכן בעברית לתמלול הרצאה מלאה.', 'utf8');
    fs.writeFileSync(md2, '# Lecture 2\n\nEnglish transcript content.', 'utf8');

    const calls = [];
    const mockExec = async (bin, args) => {
      calls.push({ bin, args });
      const pdfArg = args.find((a) => a.startsWith('--print-to-pdf='));
      assert.ok(pdfArg, 'Expected --print-to-pdf argument');
      const targetTempPdf = pdfArg.slice('--print-to-pdf='.length);
      assert.ok(args.includes('--no-pdf-header-footer'));
      // Write a fake minimal PDF payload > 100 bytes
      fs.writeFileSync(targetTempPdf, `%PDF-1.4\n${'0'.repeat(200)}\n%%EOF`);
      return { stdout: '', stderr: '' };
    };

    const results = await convertMarkdownFilesToPdf([md1, md2], {
      browserPath: '/mock/msedge',
      execFileImpl: mockExec,
    });

    assert.equal(results.length, 2);
    assert.equal(results[0].ok, true);
    assert.equal(results[1].ok, true);
    assert.equal(path.basename(results[0].pdfPath), 'שיעור 1 - Transcript.pdf');
    assert.equal(path.basename(results[1].pdfPath), 'Lecture 2 - Transcript.pdf');
    assert.equal(fs.existsSync(results[0].pdfPath), true);
    assert.equal(fs.existsSync(results[1].pdfPath), true);
    assert.equal(calls.length, 2);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
