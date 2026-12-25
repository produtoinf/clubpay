'use strict';
const zlib = require('node:zlib');
const LETTERS = require('./letters.json'); // contornos da Geist 700 (SIL OFL) em polígonos, 1000 unidades por em

/** Gera um PNG RGBA de cor sólida com cantos arredondados (ícone padrão quando não há logotipo). */
function solidPng(width, height, hex, radius = Math.round(Math.min(width, height) * 0.22)) {
  const [r, g, b] = hexToRgb(hex);
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      const i = row + 1 + x * 4;
      raw[i] = r; raw[i + 1] = g; raw[i + 2] = b;
      raw[i + 3] = insideRounded(x + 0.5, y + 0.5, width, height, radius) ? 255 : 0;
    }
  }
  return encodePng(width, height, raw);
}

function encodePng(width, height, raw) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Logo padrão de quem ainda não enviou foto: a inicial da loja, nas cores do cartão. */
const letterCache = new Map();
function letterPng(size, name, bg, fg) {
  const ch = (String(name || '').normalize('NFD').toUpperCase().match(/[A-Z0-9]/) || [])[0];
  if (!ch) return solidPng(size, size, bg);
  const key = [size, ch, bg, fg].join('|');
  if (letterCache.has(key)) return letterCache.get(key);
  const polys = LETTERS[ch];
  const xs = polys.flatMap((p) => p.filter((_, i) => i % 2 === 0)), ys = polys.flatMap((p) => p.filter((_, i) => i % 2 === 1));
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const k = (size * 0.46) / 710; // altura da maiúscula
  const ox = size / 2 - ((minX + maxX) / 2) * k, oy = size / 2 + ((minY + maxY) / 2) * k;
  const N = 4; // 4 linhas por pixel e cobertura exata na horizontal: borda lisa
  const cover = new Float64Array(size * size);
  for (let sy = 0; sy < size * N; sy++) {
    const y = (sy + 0.5) / N, cuts = [];
    for (const p of polys) {
      for (let i = 0; i < p.length; i += 2) {
        const j = (i + 2) % p.length;
        const y1 = oy - p[i + 1] * k, y2 = oy - p[j + 1] * k;
        if ((y1 <= y) !== (y2 <= y)) cuts.push(ox + (p[i] + ((y - y1) / (y2 - y1)) * (p[j] - p[i])) * k);
      }
    }
    cuts.sort((a, b) => a - b);
    const row = Math.floor(sy / N) * size;
    for (let c = 0; c + 1 < cuts.length; c += 2) {
      for (let x = Math.max(0, Math.floor(cuts[c])); x < Math.min(size, cuts[c + 1]); x++) {
        cover[row + x] += Math.max(0, Math.min(x + 1, cuts[c + 1]) - Math.max(x, cuts[c])) / N;
      }
    }
  }
  const back = hexToRgb(bg), front = hexToRgb(fg), radius = Math.round(size * 0.22);
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * (size * 4 + 1) + 1 + x * 4, a = Math.min(1, cover[y * size + x]);
      for (let n = 0; n < 3; n++) raw[i + n] = Math.round(back[n] + (front[n] - back[n]) * a);
      raw[i + 3] = insideRounded(x + 0.5, y + 0.5, size, size, radius) ? 255 : 0;
    }
  }
  const png = encodePng(size, size, raw);
  if (letterCache.size >= 200) letterCache.delete(letterCache.keys().next().value);
  letterCache.set(key, png);
  return png;
}

function insideRounded(x, y, w, h, r) {
  const cx = x < r ? r : x > w - r ? w - r : x;
  const cy = y < r ? r : y > h - r ? h - r : y;
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
  return Buffer.concat([len, td, crc]);
}

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [31, 42, 68];
}
const rgbCss = (hex) => `rgb(${hexToRgb(hex).join(', ')})`;

/** ZIP mínimo (método "stored"), suficiente para .pkpass. */
function zip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data } of files) {
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = zlib.crc32(data) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8); local.writeUInt16LE(0, 10); local.writeUInt16LE(0x21, 12);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26); local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(0, 10); central.writeUInt16LE(0, 12); central.writeUInt16LE(0x21, 14);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28); central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

module.exports = { solidPng, letterPng, encodePng, hexToRgb, rgbCss, zip };
