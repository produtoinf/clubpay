'use strict';
/**
 * Imagem que aparece quando o link da loja é enviado (WhatsApp, Instagram etc.): 1200x630, nas cores do cartão,
 * com a foto da loja (ou a inicial) e a cartela. Desenhada aqui mesmo, sem dependências.
 * O nome da loja vai no título do link (og:title), não na imagem.
 */
const zlib = require('node:zlib');
const { letterPng, encodePng, hexToRgb } = require('../wallet/assets');

const W = 1200, H = 630;
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const luma = ([r, g, b]) => (0.299 * r + 0.587 * g + 0.114 * b) / 255;
const WHITE = [255, 255, 255], BLACK = [0, 0, 0];

/** Lê PNG comum (8 bits, RGB/RGBA/cinza, sem entrelaçamento). Outros formatos devolvem null. */
function decodePng(buf) {
  try {
    const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20), n = { 0: 1, 2: 3, 4: 2, 6: 4 }[buf[25]];
    if (!n || buf[24] !== 8 || buf[28] !== 0 || !w || !h || w > 2000 || h > 2000) return null;
    const idat = [];
    for (let off = 8; off + 12 <= buf.length;) {
      const len = buf.readUInt32BE(off);
      if (buf.toString('latin1', off + 4, off + 8) === 'IDAT') idat.push(buf.subarray(off + 8, off + 8 + len));
      off += 12 + len;
    }
    const stride = w * n, raw = zlib.inflateSync(Buffer.concat(idat), { maxOutputLength: (stride + 1) * h });
    if (raw.length !== (stride + 1) * h) return null;
    const px = Buffer.alloc(stride * h);
    for (let y = 0; y < h; y++) {
      const filter = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
      for (let x = 0; x < stride; x++) {
        const a = x >= n ? px[dst + x - n] : 0, b = y ? px[dst + x - stride] : 0, c = x >= n && y ? px[dst + x - stride - n] : 0;
        let add = 0;
        if (filter === 1) add = a;
        else if (filter === 2) add = b;
        else if (filter === 3) add = (a + b) >> 1;
        else if (filter === 4) {
          const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        }
        px[dst + x] = raw[src + x] + add;
      }
    }
    return { w, h, n, px };
  } catch { return null; }
}

/** Recorta no centro, reduz ou amplia para size×size e põe sobre fundo branco (RGB). */
function squareRgb({ w, h, n, px }, size) {
  const side = Math.min(w, h), x0 = (w - side) / 2, y0 = (h - side) / 2, k = side / size, S = Math.max(2, Math.min(6, Math.ceil(k * 2)));
  const out = new Uint8Array(size * size * 3);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sum = [0, 0, 0];
      for (let i = 0; i < S * S; i++) {
        const sx = Math.min(w - 1, Math.floor(x0 + (x + ((i % S) + 0.5) / S) * k)), sy = Math.min(h - 1, Math.floor(y0 + (y + (Math.floor(i / S) + 0.5) / S) * k));
        const o = (sy * w + sx) * n, a = n === 4 ? px[o + 3] / 255 : n === 2 ? px[o + 1] / 255 : 1;
        for (let c = 0; c < 3; c++) sum[c] += (n >= 3 ? px[o + c] : px[o]) * a + 255 * (1 - a);
      }
      for (let c = 0; c < 3; c++) out[(y * size + x) * 3 + c] = sum[c] / (S * S);
    }
  }
  return out;
}

function draw({ name, bg, fg, stamps, logo }) {
  const base = hexToRgb(bg), ink = hexToRgb(fg);
  const top = mix(base, WHITE, 0.16), bottom = mix(base, BLACK, luma(base) > 0.6 ? 0.1 : 0.3);
  const raw = Buffer.alloc((W * 4 + 1) * H, 255);
  for (let y = 0; y < H; y++) {
    const c = mix(top, bottom, y / H).map(Math.round), row = y * (W * 4 + 1);
    raw[row] = y ? 2 : 0; // filtro "Up" aplicado no fim
    for (let x = 0; x < W; x++) { const i = row + 1 + x * 4; raw[i] = c[0]; raw[i + 1] = c[1]; raw[i + 2] = c[2]; }
  }
  const put = (x, y, c, a) => {
    if (a <= 0) return;
    const i = y * (W * 4 + 1) + 1 + x * 4, k = Math.min(1, a);
    for (let n = 0; n < 3; n++) raw[i + n] = Math.round(raw[i + n] + (c[n] - raw[i + n]) * k);
  };
  /** Retângulo arredondado (círculo quando r é metade do lado). `line`: só o contorno; `soft`: borda difusa. */
  const box = (x, y, w, h, r, color, { alpha = 1, line = 0, soft = 1 } = {}) => {
    const cx = x + w / 2, cy = y + h / 2, m = Math.ceil(soft);
    for (let py = Math.max(0, Math.floor(y) - m); py < Math.min(H, y + h + m); py++) {
      for (let pxl = Math.max(0, Math.floor(x) - m); pxl < Math.min(W, x + w + m); pxl++) {
        const qx = Math.abs(pxl + 0.5 - cx) - w / 2 + r, qy = Math.abs(py + 0.5 - cy) - h / 2 + r;
        const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
        let a = Math.max(0, Math.min(1, 0.5 - d / soft));
        if (line) a = Math.min(a, Math.max(0, Math.min(1, d + line + 0.5)));
        put(pxl, py, typeof color === 'function' ? color(pxl, py) : color, a * alpha);
      }
    }
  };

  const L = 288, lx = (W - L) / 2, ly = 92, r = 64;
  box(lx - 6, ly + 14, L + 12, L + 12, r + 6, BLACK, { alpha: 0.34, soft: 60 });
  box(lx - 8, ly - 8, L + 16, L + 16, r + 8, WHITE);
  const picture = squareRgb(decodePng(logo || Buffer.alloc(0)) || decodePng(letterPng(L, name, fg, bg)), L);
  box(lx, ly, L, L, r, (x, y) => { const o = (Math.min(L - 1, Math.max(0, y - ly)) * L + Math.min(L - 1, Math.max(0, x - lx))) * 3; return [picture[o], picture[o + 1], picture[o + 2]]; });

  if (stamps) {
    const D = 84, gap = 22, n = 5, x0 = (W - (n * D + (n - 1) * gap)) / 2, y0 = 456;
    for (let i = 0; i < n; i++) {
      const x = x0 + i * (D + gap);
      if (i >= 3) { box(x, y0, D, D, D / 2, ink, { line: 4, alpha: 0.6 }); continue; }
      box(x, y0, D, D, D / 2, ink);
      // sinal de feito: distância até dois segmentos
      const pts = [[27, 43], [38, 54], [58, 31]], seg = (px1, py1, [ax, ay], [bx, by]) => {
        const t = Math.max(0, Math.min(1, ((px1 - ax) * (bx - ax) + (py1 - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
        return Math.hypot(px1 - ax - t * (bx - ax), py1 - ay - t * (by - ay));
      };
      for (let py = 20; py < 66; py++) for (let q = 18; q < 68; q++) put(x + q, y0 + py, base, 4.5 - Math.min(seg(q + 0.5, py + 0.5, pts[0], pts[1]), seg(q + 0.5, py + 0.5, pts[1], pts[2])));
    }
  } else {
    box((W - 508) / 2, 484, 508, 28, 14, ink, { alpha: 0.28 });
    box((W - 508) / 2, 484, 310, 28, 14, ink);
  }

  const line = W * 4 + 1;
  for (let y = H - 1; y > 0; y--) for (let i = 1; i < line; i++) raw[y * line + i] -= raw[(y - 1) * line + i];
  return encodePng(W, H, raw);
}

/** Cores do cartão; se a letra for quase da cor do fundo, troca por branco ou preto para dar para ler. */
function readableColors(program) {
  const bg = program.bg_color, back = luma(hexToRgb(bg));
  const clash = Math.abs(back - luma(hexToRgb(program.fg_color))) < 0.25;
  return { bg, fg: clash ? (back > 0.6 ? '#1b1410' : '#ffffff') : program.fg_color };
}

const cache = new Map();
/** Imagem da loja, guardada na memória até o programa mudar. */
function storePreview(company, program) {
  const { bg, fg } = readableColors(program);
  const key = [company.id, program.updated_at, company.name, bg, fg, program.loyalty_mode, program.logo_png ? program.logo_png.length : 0].join('|');
  let png = cache.get(key);
  if (!png) {
    png = draw({ name: company.name, bg, fg, stamps: program.loyalty_mode === 'stamps', logo: program.logo_png });
    if (cache.size >= 50) cache.delete(cache.keys().next().value);
    cache.set(key, png);
  }
  return png;
}

module.exports = { storePreview, readableColors, decodePng, W, H };
