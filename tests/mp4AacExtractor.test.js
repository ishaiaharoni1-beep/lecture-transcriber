import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { extractMp4AacChunks } from '../src/mp4AacExtractor.js';

function makeBox(type, ...payloads) {
  const body = Buffer.concat(payloads);
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + body.length, 0);
  header.write(type, 4, 4, 'ascii');
  return Buffer.concat([header, body]);
}

function buildMinimalMp4WithAac(sampleCount = 6, sampleDelta = 48000 * 30) {
  // timescale=48000, each sample = 30s => 6 samples = 180s (3 minutes)
  const timescale = 48000;
  const totalDuration = sampleCount * sampleDelta;

  const samplePayloads = [];
  for (let i = 0; i < sampleCount; i++) {
    const b = Buffer.alloc(16, 0x10 + i);
    samplePayloads.push(b);
  }
  const mdatPayload = Buffer.concat(samplePayloads);

  const ftyp = makeBox('ftyp', Buffer.from('isom\x00\x00\x02\x00isommp41', 'binary'));

  // Build esds with AudioSpecificConfig: AAC-LC (objectType=2), 48kHz (freqIdx=3), stereo (chan=2)
  // b0 = (2 << 3) | (3 >> 1) = 0x11, b1 = ((3 & 1) << 7) | (2 << 3) = 0x90
  const esdsPayload = Buffer.from([
    0x00, 0x00, 0x00, 0x00, // version + flags
    0x03, 0x19, 0x00, 0x01, 0x00, // ES_Descriptor
    0x04, 0x11, 0x40, 0x15, 0x00, 0x00, 0x00, 0x00, 0x01, 0xf4, 0x00, 0x00, 0x01, 0xf4, 0x00, // DecoderConfig
    0x05, 0x02, 0x11, 0x90, // DecoderSpecificInfo (AudioSpecificConfig)
  ]);
  const esds = makeBox('esds', esdsPayload);

  // mp4a AudioSampleEntry (28 bytes) + esds
  const mp4aHeader = Buffer.alloc(28);
  mp4aHeader.writeUInt16BE(1, 6); // data_reference_index
  mp4aHeader.writeUInt16BE(2, 16); // channelcount
  mp4aHeader.writeUInt16BE(16, 18); // samplesize
  mp4aHeader.writeUInt32BE((timescale << 16) >>> 0, 24); // samplerate 16.16
  const mp4a = makeBox('mp4a', mp4aHeader, esds);

  const stsdHeader = Buffer.alloc(8);
  stsdHeader.writeUInt32BE(1, 4); // entry_count
  const stsd = makeBox('stsd', stsdHeader, mp4a);

  const sttsBody = Buffer.alloc(16);
  sttsBody.writeUInt32BE(1, 4); // entry_count
  sttsBody.writeUInt32BE(sampleCount, 8);
  sttsBody.writeUInt32BE(sampleDelta, 12);
  const stts = makeBox('stts', sttsBody);

  const stscBody = Buffer.alloc(20);
  stscBody.writeUInt32BE(1, 4); // entry_count
  stscBody.writeUInt32BE(1, 8); // first_chunk
  stscBody.writeUInt32BE(sampleCount, 12); // samples_per_chunk
  stscBody.writeUInt32BE(1, 16); // sample_desc_index
  const stsc = makeBox('stsc', stscBody);

  const stszBody = Buffer.alloc(12 + sampleCount * 4);
  stszBody.writeUInt32BE(0, 4); // variable sample size
  stszBody.writeUInt32BE(sampleCount, 8);
  for (let i = 0; i < sampleCount; i++) {
    stszBody.writeUInt32BE(samplePayloads[i].length, 12 + i * 4);
  }
  const stsz = makeBox('stsz', stszBody);

  // Placeholder stco (we'll patch offset after we know moov size)
  const stcoBody = Buffer.alloc(12);
  stcoBody.writeUInt32BE(1, 4); // entry_count
  const stcoPlaceholder = makeBox('stco', stcoBody);

  const mdhdBody = Buffer.alloc(24);
  mdhdBody.writeUInt32BE(timescale, 12);
  mdhdBody.writeUInt32BE(totalDuration, 16);
  const mdhd = makeBox('mdhd', mdhdBody);

  const hdlrBody = Buffer.alloc(24);
  hdlrBody.write('soun', 8, 4, 'ascii');
  const hdlr = makeBox('hdlr', hdlrBody);

  const buildMoov = (stcoBox) => {
    const stbl = makeBox('stbl', stsd, stts, stsc, stsz, stcoBox);
    const minf = makeBox('minf', stbl);
    const mdia = makeBox('mdia', mdhd, hdlr, minf);
    const trak = makeBox('trak', mdia);
    return makeBox('moov', trak);
  };

  const moovSize = buildMoov(stcoPlaceholder).length;
  const mdatDataOffset = ftyp.length + moovSize + 8;

  stcoBody.writeUInt32BE(mdatDataOffset, 8);
  const stco = makeBox('stco', stcoBody);
  const moov = buildMoov(stco);
  const mdat = makeBox('mdat', mdatPayload);

  return Buffer.concat([ftyp, moov, mdat]);
}

test('extractMp4AacChunks splits MP4 AAC audio into valid ADTS chunks', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp4-test-'));
  try {
    const mp4Path = path.join(tempDir, 'lecture_01.mp4');
    const outDir = path.join(tempDir, 'chunks');
    // 6 samples * 30s = 180s (3 minutes) -> with chunkMinutes=1 should produce 3 chunks
    fs.writeFileSync(mp4Path, buildMinimalMp4WithAac(6, 48000 * 30));

    const result = extractMp4AacChunks(mp4Path, outDir, 1);
    assert.ok(result, 'Expected extractor to parse MP4');
    assert.equal(result.method, 'pure-js-aac');
    assert.equal(result.totalDurationSec, 180);
    assert.equal(result.chunks.length, 3);

    // Check ADTS headers and payloads of first chunk
    const chunk1Buf = fs.readFileSync(result.chunks[0].path);
    // 2 samples per chunk * (7-byte ADTS header + 16-byte payload) = 46 bytes
    assert.equal(chunk1Buf.length, 46);
    assert.equal(chunk1Buf[0], 0xff);
    assert.equal(chunk1Buf[1], 0xf1);
    // Verify frame length encoded in ADTS header equals 7 + 16 = 23
    const frameLen = ((chunk1Buf[3] & 0x03) << 11) | (chunk1Buf[4] << 3) | ((chunk1Buf[5] & 0xe0) >> 5);
    assert.equal(frameLen, 23);
    // Verify payload bytes of sample 0
    assert.equal(chunk1Buf[7], 0x10);
    // Verify payload bytes of sample 1
    assert.equal(chunk1Buf[23 + 7], 0x11);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
