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

let cachedIdlePng = null;
let cachedActiveKey = '';
let cachedActivePng = null;

/**
 * Generates a crisp 128x128 RGBA PNG of the blue waveform app icon
 * using only Node's built-in zlib (zero external dependencies).
 * When state is 'processing' or 'paused', draws a live circular progress ring around the icon.
 */
export function getAppIconPng(state = 'idle', percent = 0) {
  const isActive = state === 'processing' || state === 'paused';
  const clamped = Math.max(2, Math.min(100, Number(percent) || 0));
  const bucket = isActive ? Math.round(clamped / 2) * 2 : -1;

  if (!isActive && cachedIdlePng) return cachedIdlePng;
  const activeKey = `${state}:${bucket}`;
  if (isActive && cachedActiveKey === activeKey && cachedActivePng) return cachedActivePng;

  const size = 128;
  const cx = size / 2;
  const cy = size / 2;
  const raw = Buffer.alloc(size * (1 + size * 4));

  const idleBars = [
    { x: 24, y: 50, w: 14, h: 28, r: 6 },
    { x: 46, y: 26, w: 14, h: 76, r: 6 },
    { x: 68, y: 38, w: 14, h: 52, r: 6 },
    { x: 90, y: 54, w: 14, h: 20, r: 6 },
  ];

  const activeBars = [
    { x: 38, y: 55, w: 9, h: 18, r: 4 },
    { x: 52, y: 40, w: 9, h: 48, r: 4 },
    { x: 66, y: 48, w: 9, h: 32, r: 4 },
    { x: 80, y: 58, w: 9, h: 12, r: 4 },
  ];

  // Progress arc angle in [0, 2*PI] clockwise from 12 o'clock
  const maxAngle = (Math.max(2, bucket) / 100) * Math.PI * 2;
  const arcR = state === 'paused' ? 245 : 34;
  const arcG = state === 'paused' ? 158 : 197;
  const arcB = state === 'paused' ? 11 : 94;

  // Ring geometry: radius 55, half-thickness 6.5 (outer 61.5, inner 48.5), inner blue circle radius 42
  const ringMid = 55;
  const ringHalf = 6.5;
  const ringInner = ringMid - ringHalf;
  const ringOuter = ringMid + ringHalf;
  const innerCircleR = 42;

  // Rounded end-cap centers for the progress arc
  const startCapX = cx;
  const startCapY = cy - ringMid;
  const endTheta = -Math.PI / 2 + maxAngle;
  const endCapX = cx + ringMid * Math.cos(endTheta);
  const endCapY = cy + ringMid * Math.sin(endTheta);

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // PNG filter type: None
    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;

      for (let sy = 0; sy < 2; sy++) {
        for (let sx = 0; sx < 2; sx++) {
          const sampleX = x + (sx + 0.5) * 0.5;
          const sampleY = y + (sy + 0.5) * 0.5;

          if (!isActive) {
            if (insideRoundedRect(sampleX, sampleY, 4, 4, 120, 120, 28)) {
              let inBar = false;
              for (const b of idleBars) {
                if (insideRoundedRect(sampleX, sampleY, b.x, b.y, b.w, b.h, b.r)) {
                  inBar = true;
                  break;
                }
              }
              if (inBar) {
                sumR += 255; sumG += 255; sumB += 255; sumA += 1;
              } else {
                const t = y / size;
                sumR += 59 * (1 - t) + 37 * t;
                sumG += 130 * (1 - t) + 99 * t;
                sumB += 246 * (1 - t) + 235 * t;
                sumA += 1;
              }
            }
          } else {
            const dx = sampleX - cx;
            const dy = sampleY - cy;
            const dist = Math.hypot(dx, dy);

            if (dist <= innerCircleR) {
              let inBar = false;
              for (const b of activeBars) {
                if (insideRoundedRect(sampleX, sampleY, b.x, b.y, b.w, b.h, b.r)) {
                  inBar = true;
                  break;
                }
              }
              if (inBar) {
                sumR += 255; sumG += 255; sumB += 255; sumA += 1;
              } else {
                const t = Math.max(0, Math.min(1, (sampleY - (cy - innerCircleR)) / (innerCircleR * 2)));
                sumR += 59 * (1 - t) + 37 * t;
                sumG += 130 * (1 - t) + 99 * t;
                sumB += 246 * (1 - t) + 235 * t;
                sumA += 1;
              }
            } else {
              // Check rounded caps of active arc first
              const inStartCap = Math.hypot(sampleX - startCapX, sampleY - startCapY) <= ringHalf;
              const inEndCap = Math.hypot(sampleX - endCapX, sampleY - endCapY) <= ringHalf;
              const inRingBand = dist >= ringInner && dist <= ringOuter;

              let inArc = inStartCap || inEndCap;
              if (!inArc && inRingBand) {
                let angle = Math.atan2(dy, dx) + Math.PI / 2;
                if (angle < 0) angle += Math.PI * 2;
                if (angle <= maxAngle) inArc = true;
              }

              if (inArc) {
                sumR += arcR; sumG += arcG; sumB += arcB; sumA += 1;
              } else if (inRingBand) {
                // Subtle slate track behind remaining arc
                sumR += 161 * 0.45; sumG += 161 * 0.45; sumB += 170 * 0.45; sumA += 0.45;
              }
            }
          }
        }
      }

      if (sumA <= 0) {
        raw[px] = 0; raw[px + 1] = 0; raw[px + 2] = 0; raw[px + 3] = 0;
      } else {
        raw[px] = Math.min(255, Math.round(sumR / sumA));
        raw[px + 1] = Math.min(255, Math.round(sumG / sumA));
        raw[px + 2] = Math.min(255, Math.round(sumB / sumA));
        raw[px + 3] = Math.min(255, Math.round((sumA / 4) * 255));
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
  const compressed = zlib.deflateSync(raw, { level: 6 });

  const png = Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);

  if (!isActive) {
    cachedIdlePng = png;
  } else {
    cachedActiveKey = activeKey;
    cachedActivePng = png;
  }
  return png;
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

