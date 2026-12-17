import fs from 'node:fs';
import { convertMarkdownFilesToPdf } from './src/pdfExporter.js';

let files = [];
const args = process.argv.slice(2);
if (args[0] === '--list-file' && args[1]) {
  const raw = fs.readFileSync(args[1], 'utf8').replace(/^\uFEFF/, '');
  const parsed = JSON.parse(raw);
  const arr = Array.isArray(parsed) ? parsed : (typeof parsed === 'string' ? [parsed] : []);
  files = arr.filter((f) => typeof f === 'string' && f.trim());
} else {
  files = args.filter(Boolean);
}

if (files.length === 0) {
  console.error(JSON.stringify({ ok: false, error: 'No Markdown files specified.' }));
  process.exit(1);
}

const results = await convertMarkdownFilesToPdf(files);
const allOk = results.every((r) => r.ok);
console.log(JSON.stringify({ ok: allOk, results }));
process.exit(allOk ? 0 : 1);
