import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GeminiTranscriber,
  formatTimestamp,
  buildLectureMarkdown,
  detectTranscriptLanguage,
  formatDiarizedInteraction,
  categorizeModels,
  fetchAvailableModels,
  DEFAULT_TRANSCRIBE_MODELS,
  DEFAULT_SUMMARY_MODELS,
} from '../src/transcriber.js';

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
            outputs: [{ type: 'text', text: 'Welcome everyone, today we will study Nash equilibrium.' }],
            usage: { total_input_tokens: 15000, total_output_tokens: 1200 },
          };
        }
        return {
          output_text: 'Now let us prove the main theorem.',
          usage: { total_input_tokens: 14000, total_output_tokens: 1100 },
        };
      },
    },
    models: {
      async generateContent(params) {
        summaryCalls.push(params);
        return {
          text: '## Executive Summary\nThis lecture covers Nash equilibrium and the main theorem.',
          usageMetadata: { promptTokenCount: 2500, candidatesTokenCount: 500 },
        };
      },
    },
  };

  const transcriber = new GeminiTranscriber({
    client: mockClient,
    transcribeModel: 'gemini-transcribe-1',
    summaryModel: 'gemini-3.5-flash-lite',
    transcribeMode: 'smart',
    languageCodes: ['en-US'],
    customVocabulary: ['Nash equilibrium'],
  });

  const { markdown, usage } = await transcriber.transcribeAndSummarize({
    lectureTitle: 'Lecture 1',
    sourceFileName: 'Lecture 1.mp4',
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
  assert.equal(summaryCalls[0].model, 'gemini-3.5-flash-lite');

  assert.equal(usage.transcribeInputTokens, 29000);
  assert.equal(usage.transcribeOutputTokens, 2300);
  assert.equal(usage.summaryInputTokens, 2500);
  assert.equal(usage.summaryOutputTokens, 500);
  assert.equal(usage.totalInputTokens, 31500);
  assert.equal(usage.totalOutputTokens, 2800);
  assert.equal(usage.totalTokens, 34300);
  assert.equal(usage.apiRequests, 3);
  assert.ok(usage.estimatedCostUsd > 0);

  assert.match(markdown, /# Lecture 1/);
  assert.match(markdown, /34,300/);
  assert.match(markdown, /## Executive Summary/);
  assert.match(markdown, /## Full Transcript/);
  assert.match(markdown, /### Part 1 \(00:00 – 10:00\)/);
  assert.match(markdown, /### Part 2 \(10:00 – 20:00\)/);
});

test('buildLectureMarkdown formats metadata and sections cleanly', () => {
  const md = buildLectureMarkdown({
    lectureTitle: 'Lecture 2',
    sourceFileName: 'Lecture 2.mp4',
    durationSec: 5535,
    summary: '## Executive Summary\nShort summary.',
    fullTranscript: '[00:00] Transcript.',
    processedAt: new Date('2026-12-15T12:00:00Z'),
  });

  assert.ok(md.includes('# Lecture 2'));
  assert.ok(md.includes('01:32:15'));
  assert.ok(md.includes('2026-12-15'));
});

test('formatDiarizedInteraction groups UTF-8 words by speaker with timestamps', () => {
  const w1 = 'Hello everyone';
  const w2 = 'today we learn';
  const w3 = 'I have a question';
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

  assert.match(formatted, /\*\*\[10:05\] Speaker 1:\*\*\nHello everyone today we learn/);
  assert.match(formatted, /\*\*\[10:20\] Speaker 2:\*\*\nI have a question/);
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
        const text = 'Hello everyone';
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
          return { text: '**[00:02] Lecturer:**\nHello everyone!', usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 50 } };
        }
        return { text: '## Executive Summary\nOpening remarks.', usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 50 } };
      },
    },
  };

  const tr = new GeminiTranscriber({ client: mockClient, transcribeMode: 'diarize_smart' });
  const { markdown } = await tr.transcribeAndSummarize({
    lectureTitle: 'Speaker Lecture',
    sourceFileName: 'Speaker Lecture.mp4',
    totalDurationSec: 60,
    chunks: [{ index: 1, path: '/tmp/c1.aac', startSec: 0, endSec: 60, mimeType: 'audio/aac' }],
  });

  assert.equal(interactionCalls[0].generation_config.transcription_config.mode.type, 'verbatim');
  assert.equal(interactionCalls[0].generation_config.transcription_config.mode.diarization_mode, 'speaker');
  assert.equal(modelCalls.length, 2);
  assert.match(markdown, /\*\*\[00:02\] Lecturer:\*\*/);
});

test('categorizeModels filters non-text/live models and sorts newest first', () => {
  const raw = [
    { name: 'models/gemini-transcribe-1', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-transcribe-2', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-transcribe-live-1', supportedGenerationMethods: ['bidiGenerateContent'] },
    { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-4.0-pro', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
    { name: 'models/imagen-3.0-generate-001', supportedGenerationMethods: ['predict'] },
    { name: 'models/gemini-2.5-flash-tts', supportedGenerationMethods: ['generateContent'] },
  ];

  const { transcribeModels, summaryModels } = categorizeModels(raw);
  assert.equal(transcribeModels[0], 'gemini-transcribe-2');
  assert.equal(transcribeModels[1], 'gemini-transcribe-1');
  assert.ok(!transcribeModels.includes('gemini-transcribe-live-1'));
  assert.deepEqual(summaryModels, ['gemini-4.0-pro', 'gemini-3.5-flash-lite']);
});

test('fetchAvailableModels returns live models on success and falls back on error or missing key', async () => {
  const noKey = await fetchAvailableModels('');
  assert.equal(noKey.source, 'default');
  assert.deepEqual(noKey.transcribeModels, DEFAULT_TRANSCRIBE_MODELS);
  assert.deepEqual(noKey.summaryModels, DEFAULT_SUMMARY_MODELS);

  const mockFetchOk = async () => ({
    ok: true,
    async json() {
      return {
        models: [
          { name: 'models/gemini-transcribe-2', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-4.5-flash', supportedGenerationMethods: ['generateContent'] },
        ],
      };
    },
  });
  const live = await fetchAvailableModels('test-key', mockFetchOk);
  assert.equal(live.source, 'live');
  assert.ok(live.transcribeModels.includes('gemini-transcribe-2'));
  assert.deepEqual(live.summaryModels, ['gemini-4.5-flash']);

  const mockFetchFail = async () => ({ ok: false, status: 500 });
  const fallback = await fetchAvailableModels('test-key', mockFetchFail);
  assert.equal(fallback.source, 'default');
  assert.deepEqual(fallback.summaryModels, DEFAULT_SUMMARY_MODELS);
});

test('Hebrew lectures automatically use Hebrew summary prompt and Hebrew Markdown headings', async () => {
  const heTranscript = '**[00:00] Speaker 1:**\nשלום לכולם, היום נלמד על תורת המשחקים ושיווי משקל נאש בקורס שלנו.';
  assert.equal(detectTranscriptLanguage(heTranscript), 'he');
  assert.equal(detectTranscriptLanguage('Welcome to today\'s lecture on game theory and Nash equilibrium.'), 'en');

  let capturedPrompt = '';
  const fakeAi = {
    models: {
      async generateContent({ contents }) {
        capturedPrompt = String(contents);
        return {
          text: '## תקציר מנהלים\nסיכום קצר בעברית.',
          usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 50 },
        };
      },
    },
  };

  const tr = new GeminiTranscriber({ client: fakeAi });
  const res = await tr.summarizeTranscript('שיעור 1', heTranscript);
  assert.ok(capturedPrompt.includes('בעברית בלבד'));
  assert.ok(capturedPrompt.includes('## תקציר מנהלים'));
  assert.ok(!capturedPrompt.includes('## Executive Summary'));

  const md = buildLectureMarkdown({
    lectureTitle: 'שיעור 1',
    sourceFileName: 'שיעור 1.mp4',
    durationSec: 3600,
    summary: res.text,
    fullTranscript: heTranscript,
    processedAt: new Date('2026-12-19T12:00:00Z'),
  });
  assert.ok(md.includes('## תמלול מלא'));
  assert.ok(md.includes('**קובץ מקור:**'));
  assert.ok(!md.includes('## Full Transcript'));
});

