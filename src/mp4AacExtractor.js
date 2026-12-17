import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import ffmpegStatic from 'ffmpeg-static';

const execFileAsync = promisify(execFile);

const SAMPLE_RATES = [
  96000, 88200, 64000, 48000, 44100, 32000,
  24000, 22050, 16000, 12000, 11025, 8000, 7350,
];

function sampleRateToIndex(sampleRate) {
  const exact = SAMPLE_RATES.indexOf(sampleRate);
  if (exact !== -1) return exact;
  let bestIdx = 3; // 48000 default
  let bestDiff = Infinity;
  for (let i = 0; i < SAMPLE_RATES.length; i++) {
    const diff = Math.abs(SAMPLE_RATES[i] - sampleRate);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function readBoxHeader(buf, offset, end) {
  if (offset + 8 > end) return null;
  let size = buf.readUInt32BE(offset);
  const type = buf.toString('ascii', offset + 4, offset + 8);
  let headerSize = 8;

  if (size === 1) {
    if (offset + 16 > end) return null;
    size = Number(buf.readBigUInt64BE(offset + 8));
    headerSize = 16;
  } else if (size === 0) {
    size = end - offset;
  }

  if (size < headerSize || offset + size > end) {
    return null;
  }

  return {
    type,
    start: offset,
    dataStart: offset + headerSize,
    end: offset + size,
    size,
  };
}

function iterBoxes(buf, start, end) {
  const boxes = [];
  let pos = start;
  while (pos + 8 <= end) {
    const box = readBoxHeader(buf, pos, end);
    if (!box) break;
    boxes.push(box);
    pos = box.end;
  }
  return boxes;
}

function findChildBox(buf, start, end, type) {
  for (const box of iterBoxes(buf, start, end)) {
    if (box.type === type) return box;
  }
  return null;
}

function parseEsdsAudioConfig(buf, start, end) {
  // Skip version(1) + flags(3)
  let pos = start + 4;
  while (pos + 2 < end) {
    const tag = buf[pos++];
    // Read variable-length descriptor size (1-4 bytes with MSB continuation bit)
    let len = 0;
    for (let i = 0; i < 4 && pos < end; i++) {
      const b = buf[pos++];
      len = (len << 7) | (b & 0x7f);
      if ((b & 0x80) === 0) break;
    }

    if (tag === 0x03) {
      // ES_Descriptor: ES_ID(2) + flags(1) + optional fields
      if (pos + 3 > end) break;
      const flags = buf[pos + 2];
      pos += 3;
      if (flags & 0x80) pos += 2; // streamDependenceFlag
      if (flags & 0x40 && pos < end) pos += 1 + buf[pos]; // URL_Flag
      if (flags & 0x20) pos += 2; // OCRstreamFlag
      continue;
    }

    if (tag === 0x04) {
      // DecoderConfigDescriptor: objectTypeIndication(1) + streamType(1) + bufferSizeDB(3) + maxBitrate(4) + avgBitrate(4) = 13 bytes
      pos += 13;
      continue;
    }

    if (tag === 0x05) {
      // DecoderSpecificInfo -> AudioSpecificConfig
      if (pos + 2 <= end) {
        const b0 = buf[pos];
        const b1 = buf[pos + 1];
        const audioObjectType = (b0 >> 3) & 0x1f;
        const freqIdx = ((b0 & 0x07) << 1) | ((b1 >> 7) & 0x01);
        const channelConfig = (b1 >> 3) & 0x0f;
        return {
          profile: Math.max(0, audioObjectType - 1),
          freqIdx: freqIdx < SAMPLE_RATES.length ? freqIdx : 3,
          channelConfig: channelConfig || 2,
        };
      }
      break;
    }

    pos += len;
  }
  return null;
}

function parseStsdMp4a(buf, stsdBox, fallbackTimescale) {
  // stsd: version(1) + flags(3) + entryCount(4)
  const entriesStart = stsdBox.dataStart + 8;
  const mp4a = findChildBox(buf, entriesStart, stsdBox.end, 'mp4a');
  if (!mp4a) return null;

  // AudioSampleEntry fields: 6 reserved + 2 dataRefIdx + 8 reserved + 2 channelCount + 2 sampleSize + 4 preDefined/reserved + 4 sampleRate(16.16) = 28 bytes
  const channelCount = mp4a.dataStart + 18 <= mp4a.end ? buf.readUInt16BE(mp4a.dataStart + 16) : 2;
  const sampleRateFixed = mp4a.dataStart + 28 <= mp4a.end ? buf.readUInt32BE(mp4a.dataStart + 24) : 0;
  const sampleRate = (sampleRateFixed >>> 16) || fallbackTimescale || 48000;

  let aacConfig = null;
  const childStart = mp4a.dataStart + 28;
  if (childStart < mp4a.end) {
    const esds = findChildBox(buf, childStart, mp4a.end, 'esds');
    if (esds) {
      aacConfig = parseEsdsAudioConfig(buf, esds.dataStart, esds.end);
    } else {
      const wave = findChildBox(buf, childStart, mp4a.end, 'wave');
      if (wave) {
        const waveEsds = findChildBox(buf, wave.dataStart, wave.end, 'esds');
        if (waveEsds) {
          aacConfig = parseEsdsAudioConfig(buf, waveEsds.dataStart, waveEsds.end);
        }
      }
    }
  }

  return aacConfig || {
    profile: 1, // AAC-LC
    freqIdx: sampleRateToIndex(sampleRate),
    channelConfig: channelCount || 2,
  };
}

function buildAdtsHeader(frameLength, profile, freqIdx, channelConfig) {
  const fullLength = frameLength + 7;
  const header = Buffer.alloc(7);
  header[0] = 0xff;
  header[1] = 0xf1; // MPEG-4, Layer 0, no CRC
  header[2] = ((profile & 0x03) << 6) | ((freqIdx & 0x0f) << 2) | ((channelConfig >> 2) & 0x01);
  header[3] = ((channelConfig & 0x03) << 6) | ((fullLength >> 11) & 0x03);
  header[4] = (fullLength >> 3) & 0xff;
  header[5] = ((fullLength & 0x07) << 5) | 0x1f;
  header[6] = 0xfc;
  return header;
}

const MAX_MOOV_BYTES = 128 * 1024 * 1024; // 128 MB
const MAX_SAMPLE_COUNT = 20_000_000;
const MAX_SAMPLE_BYTES = 16 * 1024 * 1024; // 16 MB
const MAX_BOX_ITERATIONS = 100_000;

function findMoovBoxInFile(fd, fileSize) {
  let pos = 0;
  let iterations = 0;
  const headerBuf = Buffer.alloc(16);
  while (pos + 8 <= fileSize && iterations < MAX_BOX_ITERATIONS) {
    iterations++;
    const bytesRead = fs.readSync(fd, headerBuf, 0, Math.min(16, fileSize - pos), pos);
    if (bytesRead < 8) break;
    let size = headerBuf.readUInt32BE(0);
    const type = headerBuf.toString('ascii', 4, 8);
    let headerSize = 8;

    if (size === 1) {
      if (bytesRead < 16) break;
      const bigSize = headerBuf.readBigUInt64BE(8);
      if (bigSize > BigInt(fileSize - pos)) break;
      size = Number(bigSize);
      headerSize = 16;
    } else if (size === 0) {
      size = fileSize - pos;
    }

    if (size < headerSize || pos + size > fileSize) break;
    if (type === 'moov') {
      return { offset: pos + headerSize, length: size - headerSize };
    }
    const nextPos = pos + size;
    if (nextPos <= pos) break;
    pos = nextPos;
  }
  return null;
}

function parseAudioTrackFromMoov(moovBuf) {
  const traks = iterBoxes(moovBuf, 0, moovBuf.length).filter((b) => b.type === 'trak');

  for (const trak of traks) {
    const mdia = findChildBox(moovBuf, trak.dataStart, trak.end, 'mdia');
    if (!mdia) continue;

    const hdlr = findChildBox(moovBuf, mdia.dataStart, mdia.end, 'hdlr');
    if (!hdlr || hdlr.dataStart + 12 > hdlr.end) continue;
    const handlerType = moovBuf.toString('ascii', hdlr.dataStart + 8, hdlr.dataStart + 12);
    if (handlerType !== 'soun') continue;

    const mdhd = findChildBox(moovBuf, mdia.dataStart, mdia.end, 'mdhd');
    if (!mdhd || mdhd.dataStart + 20 > mdhd.end) continue;
    const mdhdVersion = moovBuf[mdhd.dataStart];
    if (mdhdVersion !== 0 && mdhd.dataStart + 32 > mdhd.end) continue;
    const timescale = mdhdVersion === 0
      ? moovBuf.readUInt32BE(mdhd.dataStart + 12)
      : moovBuf.readUInt32BE(mdhd.dataStart + 20);
    const durationUnits = mdhdVersion === 0
      ? moovBuf.readUInt32BE(mdhd.dataStart + 16)
      : Number(moovBuf.readBigUInt64BE(mdhd.dataStart + 24));
    if (timescale <= 0) continue;

    const minf = findChildBox(moovBuf, mdia.dataStart, mdia.end, 'minf');
    if (!minf) continue;
    const stbl = findChildBox(moovBuf, minf.dataStart, minf.end, 'stbl');
    if (!stbl) continue;

    const stsd = findChildBox(moovBuf, stbl.dataStart, stbl.end, 'stsd');
    const stsz = findChildBox(moovBuf, stbl.dataStart, stbl.end, 'stsz');
    const stsc = findChildBox(moovBuf, stbl.dataStart, stbl.end, 'stsc');
    const stts = findChildBox(moovBuf, stbl.dataStart, stbl.end, 'stts');
    const stco = findChildBox(moovBuf, stbl.dataStart, stbl.end, 'stco');
    const co64 = findChildBox(moovBuf, stbl.dataStart, stbl.end, 'co64');

    if (!stsd || !stsz || !stsc || !stts || (!stco && !co64)) continue;

    const aacConfig = parseStsdMp4a(moovBuf, stsd, timescale);
    if (!aacConfig) continue;

    // Parse stsz with strict bounds validation
    if (stsz.dataStart + 12 > stsz.end) continue;
    const fixedSampleSize = moovBuf.readUInt32BE(stsz.dataStart + 4);
    const sampleCount = moovBuf.readUInt32BE(stsz.dataStart + 8);
    if (sampleCount === 0 || sampleCount > MAX_SAMPLE_COUNT) continue;
    if (fixedSampleSize === 0 && stsz.dataStart + 12 + sampleCount * 4 > stsz.end) continue;

    const sampleSizes = new Uint32Array(sampleCount);
    if (fixedSampleSize > 0) {
      sampleSizes.fill(fixedSampleSize);
    } else {
      let off = stsz.dataStart + 12;
      for (let i = 0; i < sampleCount; i++) {
        sampleSizes[i] = moovBuf.readUInt32BE(off);
        off += 4;
      }
    }

    // Parse stco / co64 with strict bounds validation
    const chunkOffsets = [];
    if (stco) {
      if (stco.dataStart + 8 > stco.end) continue;
      const count = moovBuf.readUInt32BE(stco.dataStart + 4);
      if (stco.dataStart + 8 + count * 4 > stco.end) continue;
      let off = stco.dataStart + 8;
      for (let i = 0; i < count; i++) {
        chunkOffsets.push(moovBuf.readUInt32BE(off));
        off += 4;
      }
    } else {
      if (co64.dataStart + 8 > co64.end) continue;
      const count = moovBuf.readUInt32BE(co64.dataStart + 4);
      if (co64.dataStart + 8 + count * 8 > co64.end) continue;
      let off = co64.dataStart + 8;
      for (let i = 0; i < count; i++) {
        chunkOffsets.push(Number(moovBuf.readBigUInt64BE(off)));
        off += 8;
      }
    }

    // Parse stsc with strict bounds validation
    if (stsc.dataStart + 8 > stsc.end) continue;
    const stscCount = moovBuf.readUInt32BE(stsc.dataStart + 4);
    if (stsc.dataStart + 8 + stscCount * 12 > stsc.end) continue;
    const stscEntries = [];
    let stscOff = stsc.dataStart + 8;
    for (let i = 0; i < stscCount; i++) {
      stscEntries.push({
        firstChunk: moovBuf.readUInt32BE(stscOff),
        samplesPerChunk: moovBuf.readUInt32BE(stscOff + 4),
      });
      stscOff += 12;
    }

    // Parse stts with strict bounds validation
    if (stts.dataStart + 8 > stts.end) continue;
    const sttsCount = moovBuf.readUInt32BE(stts.dataStart + 4);
    if (stts.dataStart + 8 + sttsCount * 8 > stts.end) continue;
    const sttsEntries = [];
    let sttsOff = stts.dataStart + 8;
    for (let i = 0; i < sttsCount; i++) {
      sttsEntries.push({
        count: moovBuf.readUInt32BE(sttsOff),
        delta: moovBuf.readUInt32BE(sttsOff + 4),
      });
      sttsOff += 8;
    }

    return {
      timescale,
      durationSec: timescale > 0 ? durationUnits / timescale : 0,
      aacConfig,
      sampleSizes,
      chunkOffsets,
      stscEntries,
      sttsEntries,
    };
  }

  return null;
}

/**
 * Extract AAC audio from an MP4/M4V/MOV file into ADTS .aac chunks using pure Node.js.
 * Returns null if the file is not an MP4 with an AAC track or has invalid bounds.
 */
export function extractMp4AacChunks(videoPath, outputDir, chunkMinutes = 10) {
  const fd = fs.openSync(videoPath, 'r');
  let outFd = null;
  try {
    const { size: fileSize } = fs.fstatSync(fd);
    const moovInfo = findMoovBoxInFile(fd, fileSize);
    if (!moovInfo || moovInfo.length <= 0 || moovInfo.length > MAX_MOOV_BYTES) return null;

    const moovBuf = Buffer.alloc(moovInfo.length);
    const moovBytesRead = fs.readSync(fd, moovBuf, 0, moovInfo.length, moovInfo.offset);
    if (moovBytesRead < moovInfo.length) return null;

    const track = parseAudioTrackFromMoov(moovBuf);
    if (!track || track.sampleSizes.length === 0) return null;

    fs.mkdirSync(outputDir, { recursive: true });

    const { timescale, aacConfig, sampleSizes, chunkOffsets, stscEntries, sttsEntries } = track;
    const totalSamples = sampleSizes.length;
    const chunkDurationSec = chunkMinutes * 60;

    // Build per-sample timestamps from stts
    const sampleStartSec = new Float64Array(totalSamples);
    let currentTimeUnits = 0;
    let sIdx = 0;
    for (const entry of sttsEntries) {
      const limit = Math.min(entry.count, totalSamples - sIdx);
      for (let i = 0; i < limit; i++) {
        sampleStartSec[sIdx] = currentTimeUnits / timescale;
        currentTimeUnits += entry.delta;
        sIdx++;
      }
      if (sIdx >= totalSamples) break;
    }
    const totalDurationSec = Math.max(track.durationSec, currentTimeUnits / timescale);

    // Map each sample to its byte offset in the file via stsc + stco/co64
    const sampleOffsets = new Array(totalSamples);
    let sampleCursor = 0;
    for (let entryIdx = 0; entryIdx < stscEntries.length; entryIdx++) {
      const entry = stscEntries[entryIdx];
      if (entry.firstChunk < 1) continue;
      const nextFirstChunk = entryIdx + 1 < stscEntries.length
        ? Math.min(stscEntries[entryIdx + 1].firstChunk, chunkOffsets.length + 1)
        : chunkOffsets.length + 1;

      for (let chunkNum = entry.firstChunk; chunkNum < nextFirstChunk && sampleCursor < totalSamples; chunkNum++) {
        let offset = chunkOffsets[chunkNum - 1];
        if (offset === undefined || offset < 0 || offset >= fileSize) break;
        for (let k = 0; k < entry.samplesPerChunk && sampleCursor < totalSamples; k++) {
          sampleOffsets[sampleCursor] = offset;
          offset += sampleSizes[sampleCursor];
          sampleCursor++;
        }
      }
    }

    const chunks = [];
    let chunkIndex = 1;
    let currentChunkStartSec = 0;
    let currentOutPath = null;

    const openNewChunk = (startSec) => {
      const padded = String(chunkIndex).padStart(2, '0');
      currentOutPath = path.join(outputDir, `chunk_${padded}.aac`);
      outFd = fs.openSync(currentOutPath, 'w');
      currentChunkStartSec = startSec;
    };

    const closeCurrentChunk = (endSec) => {
      if (outFd !== null) {
        fs.closeSync(outFd);
        outFd = null;
        chunks.push({
          index: chunkIndex,
          path: currentOutPath,
          startSec: currentChunkStartSec,
          endSec,
          mimeType: 'audio/aac',
        });
        chunkIndex++;
      }
    };

    openNewChunk(0);

    for (let i = 0; i < totalSamples; i++) {
      const sampleTime = sampleStartSec[i];
      if (i > 0 && sampleTime - currentChunkStartSec >= chunkDurationSec) {
        closeCurrentChunk(sampleTime);
        openNewChunk(sampleTime);
      }

      const len = sampleSizes[i];
      const offset = sampleOffsets[i];
      if (len === 0 || len > MAX_SAMPLE_BYTES || offset === undefined || offset < 0 || offset + len > fileSize) {
        continue;
      }

      // Zero-initialized buffer + strict bytesRead verification prevents heap memory disclosure
      const sampleBuf = Buffer.alloc(len);
      const bytesRead = fs.readSync(fd, sampleBuf, 0, len, offset);
      if (bytesRead !== len) continue;
      const adts = buildAdtsHeader(len, aacConfig.profile, aacConfig.freqIdx, aacConfig.channelConfig);
      fs.writeSync(outFd, adts);
      fs.writeSync(outFd, sampleBuf);
    }

    closeCurrentChunk(totalDurationSec);

    return {
      chunks,
      totalDurationSec,
      method: 'pure-js-aac',
    };
  } finally {
    if (outFd !== null) {
      try {
        fs.closeSync(outFd);
      } catch {
        // Ignore close failure
      }
    }
    fs.closeSync(fd);
  }
}

/**
 * Fallback audio extraction and chunking via bundled ffmpeg-static for non-MP4/non-AAC videos.
 */
export async function extractWithFfmpeg(videoPath, outputDir, chunkMinutes = 10) {
  const ffmpegBin = ffmpegStatic && fs.existsSync(ffmpegStatic) ? ffmpegStatic : 'ffmpeg';
  const resolvedVideo = path.resolve(videoPath);

  fs.mkdirSync(outputDir, { recursive: true });
  const segmentSec = chunkMinutes * 60;
  const pattern = path.join(outputDir, 'chunk_%02d.mp3');

  await execFileAsync(ffmpegBin, [
    '-y',
    '-protocol_whitelist', 'file',
    '-i', resolvedVideo,
    '-vn',
    '-ac', '1',
    '-ar', '16000',
    '-b:a', '48k',
    '-f', 'segment',
    '-segment_time', String(segmentSec),
    '-reset_timestamps', '1',
    pattern,
  ]);

  const files = fs.readdirSync(outputDir)
    .filter((f) => f.startsWith('chunk_') && f.endsWith('.mp3'))
    .sort();

  const chunks = files.map((file, idx) => ({
    index: idx + 1,
    path: path.join(outputDir, file),
    startSec: idx * segmentSec,
    endSec: (idx + 1) * segmentSec,
    mimeType: 'audio/mpeg',
  }));

  return {
    chunks,
    totalDurationSec: chunks.length * segmentSec,
    method: 'ffmpeg',
  };
}

const AUDIO_MIME_BY_EXT = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.opus': 'audio/opus',
  '.m4a': 'audio/m4a',
  '.wma': 'audio/x-ms-wma',
};

const DIRECT_AUDIO_MAX_BYTES = 20 * 1024 * 1024; // 20 MB

/**
 * Extract audio chunks from any supported video or audio file:
 * - MP4/M4V/MOV/M4A: fast pure-JS MP4->AAC extraction first
 * - Audio files (.mp3/.wav/.aac/.ogg/.flac/.opus): direct pass-through if <= 20MB, or ffmpeg chunking if large
 * - Other video/audio formats: fallback to ffmpeg-static
 */
export async function extractAudioChunks(videoPath, outputDir, chunkMinutes = 10, logger = null) {
  const ext = path.extname(videoPath).toLowerCase();

  if (ext === '.mp4' || ext === '.m4v' || ext === '.mov' || ext === '.m4a') {
    try {
      const result = extractMp4AacChunks(videoPath, outputDir, chunkMinutes);
      if (result && result.chunks.length > 0) {
        logger?.info(`Extracted ${result.chunks.length} AAC chunk(s) using pure-JS MP4 extractor.`);
        return result;
      }
    } catch (err) {
      logger?.warn(`Pure-JS MP4 extractor could not parse ${path.basename(videoPath)} (${err.message}); falling back.`);
    }
  }

  // Native audio files that Gemini Transcribe 1 accepts directly
  if (AUDIO_MIME_BY_EXT[ext] && ext !== '.wma') {
    const stat = fs.statSync(videoPath);
    if (stat.size <= DIRECT_AUDIO_MAX_BYTES) {
      fs.mkdirSync(outputDir, { recursive: true });
      const copiedPath = path.join(outputDir, `chunk_01${ext}`);
      fs.copyFileSync(videoPath, copiedPath);
      logger?.info(`Using audio file "${path.basename(videoPath)}" directly (${(stat.size / (1024 * 1024)).toFixed(1)} MB).`);
      return {
        chunks: [{
          index: 1,
          path: copiedPath,
          startSec: 0,
          endSec: 0,
          mimeType: AUDIO_MIME_BY_EXT[ext],
        }],
        totalDurationSec: 0,
        method: 'direct-audio',
      };
    }

    // Large audio file: try chunking with ffmpeg, fall back to direct pass-through if ffmpeg isn't available
    try {
      logger?.info(`Splitting large audio file "${path.basename(videoPath)}" with ffmpeg...`);
      return await extractWithFfmpeg(videoPath, outputDir, chunkMinutes);
    } catch (err) {
      logger?.warn(`ffmpeg unavailable for large audio (${err.message}); sending audio directly.`);
      fs.mkdirSync(outputDir, { recursive: true });
      const copiedPath = path.join(outputDir, `chunk_01${ext}`);
      fs.copyFileSync(videoPath, copiedPath);
      return {
        chunks: [{
          index: 1,
          path: copiedPath,
          startSec: 0,
          endSec: 0,
          mimeType: AUDIO_MIME_BY_EXT[ext],
        }],
        totalDurationSec: 0,
        method: 'direct-audio',
      };
    }
  }

  logger?.info(`Extracting audio with ffmpeg-static for ${path.basename(videoPath)}...`);
  return extractWithFfmpeg(videoPath, outputDir, chunkMinutes);
}
