'use strict';

// Gera os PNGs de ícone (bandeja + app) sem dependências externas —
// escreve PNG RGBA na mão (zlib nativo do Node). Rode com: npm run icons.
// Substitua build/icon.png por arte definitiva quando quiser.

const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function png(size, draw) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filtro none
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = draw(x, y, size);
      const o = rowStart + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// círculo preenchido com borda suave (anti-alias simples)
function disc(color, bg) {
  return (x, y, size) => {
    const cx = (size - 1) / 2, cy = (size - 1) / 2;
    const r = size * 0.40;
    const d = Math.hypot(x - cx, y - cy);
    const edge = Math.max(0, Math.min(1, (r + 0.8 - d)));
    if (edge <= 0) return bg;
    const [cr, cg, cb] = color;
    if (!bg[3]) return [cr, cg, cb, Math.round(255 * edge)];
    const t = edge;
    return [
      Math.round(cr * t + bg[0] * (1 - t)),
      Math.round(cg * t + bg[1] * (1 - t)),
      Math.round(cb * t + bg[2] * (1 - t)),
      255,
    ];
  };
}

const dir = __dirname;
const CYAN = [86, 199, 214];
const RED = [239, 95, 95];
const TRANSP = [0, 0, 0, 0];
const DARK = [18, 25, 38, 255];

fs.writeFileSync(path.join(dir, 'tray-idle.png'), png(32, disc(CYAN, TRANSP)));
fs.writeFileSync(path.join(dir, 'tray-rec.png'), png(32, disc(RED, TRANSP)));

// ícone do app 512x512: fundo escuro arredondado + disco ciano
fs.writeFileSync(path.join(dir, 'icon.png'), png(512, (x, y, size) => {
  const rr = size * 0.22; // raio do canto
  const inX = Math.min(x, size - 1 - x), inY = Math.min(y, size - 1 - y);
  let inside = true;
  if (inX < rr && inY < rr) inside = Math.hypot(rr - inX, rr - inY) <= rr;
  if (!inside) return TRANSP;
  return disc(CYAN, DARK)(x, y, size);
}));

console.log('Ícones gerados em build/: tray-idle.png, tray-rec.png, icon.png');
