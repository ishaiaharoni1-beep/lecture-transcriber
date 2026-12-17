import zlib from 'node:zlib';

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function insideRoundedRect(x, y, rx, ry, rw, rh, radius) {
  const cx = Math.max(rx + radius, Math.min(x, rx + rw - radius));
  const cy = Math.max(ry + radius, Math.min(y, ry + rh - radius));
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= radius * radius;
}

let cachedPng = null;

/**
 * Generates a crisp 128x128 RGBA PNG of the blue rounded-square waveform app icon
 * using only Node's built-in zlib (zero external dependencies).
 * Used for /icon.png and Chromium/Edge --app standalone window + Windows taskbar icon.
 */
export function getAppIconPng() {
  if (cachedPng) return cachedPng;

  const size = 128;
  const raw = Buffer.alloc(size * (1 + size * 4));

  // 4 centered white waveform bars scaled to 128x128
  const bars = [
    { x: 24, y: 50, w: 14, h: 28, r: 6 },
    { x: 46, y: 26, w: 14, h: 76, r: 6 },
    { x: 68, y: 38, w: 14, h: 52, r: 6 },
    { x: 90, y: 54, w: 14, h: 20, r: 6 },
  ];

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // PNG filter type: None
    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      // Supersample 2x2 for smooth anti-aliased rounded corners
      let bgHits = 0;
      let fgHits = 0;
      for (let sy = 0; sy < 2; sy++) {
        for (let sx = 0; sx < 2; sx++) {
          const sampleX = x + (sx + 0.5) * 0.5;
          const sampleY = y + (sy + 0.5) * 0.5;
          if (insideRoundedRect(sampleX, sampleY, 4, 4, 120, 120, 28)) {
            bgHits++;
            for (const b of bars) {
              if (insideRoundedRect(sampleX, sampleY, b.x, b.y, b.w, b.h, b.r)) {
                fgHits++;
                break;
              }
            }
          }
        }
      }

      if (bgHits === 0) {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0;
      } else {
        const fgRatio = fgHits / bgHits;
        // Studio blue (#2563EB -> #3B82F6 subtle vertical depth) blended with crisp white bars
        const t = y / size;
        const bgR = Math.round(59 * (1 - t) + 37 * t);
        const bgG = Math.round(130 * (1 - t) + 99 * t);
        const bgB = Math.round(246 * (1 - t) + 235 * t);

        raw[px] = Math.round(bgR * (1 - fgRatio) + 255 * fgRatio);
        raw[px + 1] = Math.round(bgG * (1 - fgRatio) + 255 * fgRatio);
        raw[px + 2] = Math.round(bgB * (1 - fgRatio) + 255 * fgRatio);
        raw[px + 3] = Math.round((bgHits / 4) * 255);
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const compressed = zlib.deflateSync(raw, { level: 9 });

  cachedPng = Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
  return cachedPng;
}

let cachedIco = null;

/**
 * Wraps the 128x128 PNG icon inside a standard Windows ICO container (Vista+ PNG-in-ICO).
 * Used for /favicon.ico and Windows .lnk shortcuts.
 */
export function getAppIconIco() {
  if (cachedIco) return cachedIco;
  const png = getAppIconPng();
  const header = Buffer.alloc(22);
  // ICONDIR (6 bytes)
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = 1 (ICO)
  header.writeUInt16LE(1, 4); // count = 1 image
  // ICONDIRENTRY (16 bytes)
  header[6] = 128; // width
  header[7] = 128; // height
  header[8] = 0; // color count
  header[9] = 0; // reserved
  header.writeUInt16LE(1, 10); // color planes
  header.writeUInt16LE(32, 12); // bits per pixel
  header.writeUInt32LE(png.length, 14); // PNG byte length
  header.writeUInt32LE(22, 18); // offset to image data
  cachedIco = Buffer.concat([header, png]);
  return cachedIco;
}

