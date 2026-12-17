import test from 'node:test';
import assert from 'node:assert/strict';
import { GeminiTranscriber, formatTimestamp, buildLectureMarkdown } from '../src/transcriber.js';

test('formatTimestamp formats mm:ss and hh:mm:ss correctly', () => {
  assert.equal(formatTimestamp(0), '00:00');
  assert.equal(formatTimestamp(65), '01:05');
  assert.equal(formatTimestamp(3661), '01:01:01');
});

test('GeminiTranscriber uses gemini-transcribe-1 via Interactions API, tracks token usage, and summarizes', async () => {
  const uploadedFiles = [];
  const deletedFiles = [];
  const interactionCalls = [];
  const summaryCalls = [];

  const mockClient = {
    files: {
      async upload({ file, config }) {
        const name = `files/mock-${uploadedFiles.length + 1}`;
        uploadedFiles.push({ file, mimeType: config.mimeType, name });
        return { name, uri: `https://example.test/${name}`, mimeType: config.mimeType, state: 'PROCESSING' };
      },
      async get({ name }) {
        return { name, uri: `https://example.test/${name}`, mimeType: 'audio/aac', state: 'ACTIVE' };
      },
      async delete({ name }) {
        deletedFiles.push(name);
      },
    },
    interactions: {
      async create(params) {
        interactionCalls.push(params);
        if (interactionCalls.length === 1) {
          return {
            outputs: [{ type: 'text', text: 'שלום לכולם, היום נלמד על שיווי משקל נאש.' }],
            usage: { total_input_tokens: 15000, total_output_tokens: 1200 },
          };
        }
        return {
          output_text: 'כעת נוכיח את משפט צרמלו.',
          usage: { total_input_tokens: 14000, total_output_tokens: 1100 },
        };
      },
    },
    models: {
      async generateContent(params) {
        summaryCalls.push(params);
        return {
          text: '## תקציר ההרצאה\nההרצאה עוסקת בשיווי משקל נאש ובמשפט צרמלו.',
          usageMetadata: { promptTokenCount: 2500, candidatesTokenCount: 500 },
        };
      },
    },
  };

  const transcriber = new GeminiTranscriber({
    client: mockClient,
    transcribeModel: 'gemini-transcribe-1',
    summaryModel: 'gemini-flash-latest',
    transcribeMode: 'smart',
    languageCodes: ['he-IL', 'en-US'],
    customVocabulary: ['Nash equilibrium', 'Zermelo'],
  });

  const { markdown, usage } = await transcriber.transcribeAndSummarize({
    lectureTitle: 'שיעור 1',
    sourceFileName: 'שיעור 1.mp4',
    totalDurationSec: 1200,
    chunks: [
      { index: 1, path: '/tmp/chunk_01.aac', startSec: 0, endSec: 600, mimeType: 'audio/aac' },
      { index: 2, path: '/tmp/chunk_02.aac', startSec: 600, endSec: 1200, mimeType: 'audio/aac' },
    ],
  });

  assert.equal(uploadedFiles.length, 2);
  assert.deepEqual(deletedFiles, ['files/mock-1', 'files/mock-2']);
  assert.equal(interactionCalls.length, 2);
  assert.equal(interactionCalls[0].model, 'gemini-transcribe-1');
  assert.equal(summaryCalls.length, 1);
  assert.equal(summaryCalls[0].model, 'gemini-flash-latest');

  // Verify exact token tracking
  assert.equal(usage.transcribeInputTokens, 29000);
  assert.equal(usage.transcribeOutputTokens, 2300);
  assert.equal(usage.summaryInputTokens, 2500);
  assert.equal(usage.summaryOutputTokens, 500);
  assert.equal(usage.totalInputTokens, 31500);
  assert.equal(usage.totalOutputTokens, 2800);
  assert.equal(usage.totalTokens, 34300);
  assert.equal(usage.apiRequests, 3);
  assert.ok(usage.estimatedCostUsd > 0);

  assert.match(markdown, /# שיעור 1/);
  assert.match(markdown, /34,300/);
  assert.match(markdown, /## תקציר ההרצאה/);
  assert.match(markdown, /## תמלול מלא/);
  assert.match(markdown, /משפט צרמלו/);
});

test('buildLectureMarkdown formats metadata and sections cleanly', () => {
  const md = buildLectureMarkdown({
    lectureTitle: 'שיעור 2',
    sourceFileName: 'שיעור 2.mp4',
    durationSec: 5535,
    summary: '## תקציר ההרצאה\nסיכום קצר.',
    fullTranscript: '[00:00] תמלול.',
    processedAt: new Date('2026-12-15T12:00:00Z'),
  });

  assert.ok(md.includes('# שיעור 2'));
  assert.ok(md.includes('01:32:15'));
  assert.ok(md.includes('2026-12-15'));
});

test('formatDiarizedInteraction groups UTF-8 Hebrew words by speaker with timestamps', async () => {
  const { formatDiarizedInteraction } = await import('../src/transcriber.js');
  const w1 = 'שלום לכולם';
  const w2 = 'היום נלמד';
  const w3 = 'יש לי שאלה';
  const fullText = `${w1} ${w2} ${w3}`;

  const b1Start = 0;
  const b1End = Buffer.byteLength(w1, 'utf8');
  const b2Start = b1End + 1;
  const b2End = b2Start + Buffer.byteLength(w2, 'utf8');
  const b3Start = b2End + 1;
  const b3End = b3Start + Buffer.byteLength(w3, 'utf8');

  const formatted = formatDiarizedInteraction({
    outputs: [{
      type: 'text',
      text: fullText,
      annotations: [
        { start_index: b1Start, end_index: b1End, start_offset: '5s', speaker: 'spk_1' },
        { start_index: b2Start, end_index: b2End, start_offset: '8s', speaker: 'spk_1' },
        { start_index: b3Start, end_index: b3End, start_offset: '20s', speaker: 'spk_2' },
      ],
    }],
  }, 600);

  assert.match(formatted, /\*\*\[10:05\] דובר 1:\*\*\nשלום לכולם היום נלמד/);
  assert.match(formatted, /\*\*\[10:20\] דובר 2:\*\*\nיש לי שאלה/);
});

test('GeminiTranscriber diarize_smart mode requests speaker diarization and polishes output', async () => {
  const interactionCalls = [];
  const modelCalls = [];
  const mockClient = {
    files: {
      async upload() { return { name: 'files/d1', uri: 'https://example.test/d1', mimeType: 'audio/aac', state: 'ACTIVE' }; },
      async delete() {},
    },
    interactions: {
      async create(params) {
        interactionCalls.push(params);
        const text = 'שלום לכולם';
        return {
          outputs: [{
            type: 'text',
            text,
            annotations: [{ start_index: 0, end_index: Buffer.byteLength(text, 'utf8'), start_offset: '2s', speaker: 'spk_1' }],
          }],
          usage: { total_input_tokens: 1000, total_output_tokens: 100 },
        };
      },
    },
    models: {
      async generateContent(params) {
        modelCalls.push(params);
        if (modelCalls.length === 1) {
          return { text: '**[00:02] מרצה:**\nשלום לכולם!', usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 50 } };
        }
        return { text: '## תקציר ההרצאה\nפתיחה.', usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 50 } };
      },
    },
  };

  const tr = new GeminiTranscriber({ client: mockClient, transcribeMode: 'diarize_smart' });
  const { markdown } = await tr.transcribeAndSummarize({
    lectureTitle: 'שיעור דוברים',
    sourceFileName: 'שיעור דוברים.mp4',
    totalDurationSec: 60,
    chunks: [{ index: 1, path: '/tmp/c1.aac', startSec: 0, endSec: 60, mimeType: 'audio/aac' }],
  });

  assert.equal(interactionCalls[0].generation_config.transcription_config.mode.type, 'verbatim');
  assert.equal(interactionCalls[0].generation_config.transcription_config.mode.diarization_mode, 'speaker');
  assert.equal(modelCalls.length, 2); // 1 polish + 1 summary
  assert.match(markdown, /\*\*\[00:02\] מרצה:\*\*/);
});
