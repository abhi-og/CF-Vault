import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function blendPixel(buf, width, x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= width) return;
  const idx = (y * width + x) * 4;
  if (idx + 3 >= buf.length) return;
  const alpha = a / 255;
  const inv = 1 - alpha;
  buf[idx] = Math.round(buf[idx] * inv + r * alpha);
  buf[idx + 1] = Math.round(buf[idx + 1] * inv + g * alpha);
  buf[idx + 2] = Math.round(buf[idx + 2] * inv + b * alpha);
  buf[idx + 3] = Math.min(255, Math.round(buf[idx + 3] + (255 - buf[idx + 3]) * alpha));
}

function renderIcon(size) {
  const buf = Buffer.alloc(size * size * 4, 0);
  const radius = size * 0.22;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cx = Math.min(Math.max(x + 0.5, radius), size - radius);
      const cy = Math.min(Math.max(y + 0.5, radius), size - radius);
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const dist = Math.hypot(dx, dy);
      if (dist <= radius + 0.5) {
        const aa = Math.max(0, Math.min(1, radius + 0.5 - dist));
        const t = (x + y) / (2 * size);
        const r = Math.round(24 + t * 24);
        const g = Math.round(35 + t * 48);
        const b = Math.round(88 + t * 110);
        const idx = (y * size + x) * 4;
        buf[idx] = r;
        buf[idx + 1] = g;
        buf[idx + 2] = b;
        buf[idx + 3] = Math.round(255 * aa);
      }
    }
  }

  const barW = Math.max(2, Math.round(size * 0.14));
  const gap = Math.max(1, Math.round(size * 0.08));
  const startX = Math.round((size - (3 * barW + 2 * gap)) / 2);
  const baseY = Math.round(size * 0.78);

  const bars = [
    { h: Math.round(size * 0.30), color: [250, 204, 21] },
    { h: Math.round(size * 0.48), color: [56, 189, 248] },
    { h: Math.round(size * 0.38), color: [244, 63, 94] },
  ];

  bars.forEach((bar, i) => {
    const bx = startX + i * (barW + gap);
    const by = baseY - bar.h;
    for (let y = by; y < baseY; y++) {
      for (let x = bx; x < bx + barW; x++) {
        blendPixel(buf, size, x, y, bar.color[0], bar.color[1], bar.color[2], 245);
      }
    }
  });

  const starCx = size * 0.5;
  const starCy = size * 0.20;
  const starR = Math.max(1.5, size * 0.075);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x + 0.5 - starCx, y + 0.5 - starCy);
      if (d <= starR + 0.5) {
        const aa = Math.max(0, Math.min(1, starR + 0.5 - d));
        blendPixel(buf, size, x, y, 255, 255, 255, Math.round(240 * aa));
      }
    }
  }

  return encodePng(size, size, buf);
}

const outDir = path.resolve('icons');
fs.mkdirSync(outDir, { recursive: true });
for (const size of [16, 48, 128]) {
  fs.writeFileSync(path.join(outDir, `icon${size}.png`), renderIcon(size));
}
console.log('Generated icons 16, 48, 128');
