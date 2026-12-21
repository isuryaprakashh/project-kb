// Generates public/icon-192.png and icon-512.png (navy square, lime pixel "K").
// Run once: node scripts/make-icons.mjs  (the PNGs are committed).
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const NAVY = [0x0a, 0x0f, 0x1e];
const LIME = [0xc8, 0xf1, 0x35];
const K = ['10001', '10010', '10100', '11000', '10100', '10010', '10001'];

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => (buf.reduce((c, b) => crcTable[(c ^ b) & 0xff] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

function png(size) {
  const cell = Math.floor(size * 0.08);
  const x0 = Math.floor((size - cell * 5) / 2);
  const y0 = Math.floor((size - cell * 7) / 2);
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    const row = y * (size * 3 + 1);
    for (let x = 0; x < size; x++) {
      const cx = Math.floor((x - x0) / cell);
      const cy = Math.floor((y - y0) / cell);
      const on = x >= x0 && y >= y0 && K[cy]?.[cx] === '1';
      (on ? LIME : NAVY).forEach((v, i) => (raw[row + 1 + x * 3 + i] = v));
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const size of [192, 512]) writeFileSync(new URL(`../public/icon-${size}.png`, import.meta.url), png(size));
