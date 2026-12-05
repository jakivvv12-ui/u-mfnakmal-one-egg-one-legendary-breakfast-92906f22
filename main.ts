import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const W = 1024;
const H = 1024;
const buf = new Uint8Array(W * H * 4);

type RGBA = [number, number, number, number];

function setPx(x: number, y: number, c: RGBA) {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 4;
  const a = c[3] / 255;
  buf[i] = Math.round(c[0] * a + buf[i] * (1 - a));
  buf[i + 1] = Math.round(c[1] * a + buf[i + 1] * (1 - a));
  buf[i + 2] = Math.round(c[2] * a + buf[i + 2] * (1 - a));
  buf[i + 3] = 255;
}

function fillAll(c: RGBA) {
  for (let i = 0; i < W * H; i++) {
    buf[i * 4] = c[0];
    buf[i * 4 + 1] = c[1];
    buf[i * 4 + 2] = c[2];
    buf[i * 4 + 3] = 255;
  }
}

// Deterministic PRNG (mulberry32) so both runs are byte-identical.
let seed = 92906;
function rnd() {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function disc(cx: number, cy: number, r: number, c: RGBA, soft = 0) {
  const r2 = r * r;
  const x0 = Math.floor(cx - r - soft);
  const x1 = Math.ceil(cx + r + soft);
  const y0 = Math.floor(cy - r - soft);
  const y1 = Math.ceil(cy + r + soft);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d2 = (x - cx) * (x - cx) + (y - cy) * (y - cy);
      if (d2 <= r2) setPx(x, y, c);
      else if (soft > 0) {
        const d = Math.sqrt(d2) - r;
        if (d < soft) setPx(x, y, [c[0], c[1], c[2], Math.round(c[3] * (1 - d / soft))]);
      }
    }
  }
}

function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGBA, soft = 0) {
  const x0 = Math.floor(cx - rx - soft);
  const x1 = Math.ceil(cx + rx + soft);
  const y0 = Math.floor(cy - ry - soft);
  const y1 = Math.ceil(cy + ry + soft);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const q = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
      if (q <= 1) setPx(x, y, c);
      else if (soft > 0 && q < 1.6) {
        const d = (Math.sqrt(q) - 1) * Math.min(rx, ry);
        if (d < soft) setPx(x, y, [c[0], c[1], c[2], Math.round(c[3] * (1 - d / soft))]);
      }
    }
  }
}

function roundRect(x: number, y: number, w: number, h: number, r: number, c: RGBA) {
  for (let yy = Math.floor(y); yy < y + h; yy++) {
    for (let xx = Math.floor(x); xx < x + w; xx++) {
      const dx = Math.max(x + r - xx, 0, xx - (x + w - r - 1));
      const dy = Math.max(y + r - yy, 0, yy - (y + h - r - 1));
      if (dx * dx + dy * dy <= r * r) setPx(xx, yy, c);
    }
  }
}

function line(x0: number, y0: number, x1: number, y1: number, wdt: number, c: RGBA) {
  const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0));
  for (let s = 0; s <= steps; s++) {
    const t = steps === 0 ? 0 : s / steps;
    disc(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, wdt, c, 1);
  }
}

// --- PNG encoder (no dependencies) ---
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crcData = new Uint8Array(4 + data.length);
  crcData.set(out.subarray(4, 8), 0);
  crcData.set(data, 4);
  dv.setUint32(8 + data.length, crc32(crcData));
  return out;
}

// --- The plate: one egg stretched into a legendary skillet breakfast ---
function drawScene() {
  // Warm dark wooden table, top-down.
  fillAll([62, 40, 26, 255]);
  for (let p = 0; p < 5; p++) {
    const y0 = p * 205;
    for (let y = y0; y < y0 + 205 && y < H; y++) {
      for (let x = 0; x < W; x++) {
        const grain = Math.sin((x * 0.7 + y * 3.1 + p * 40) * 0.05) * 6 + Math.sin(x * 0.013 + y * 0.11) * 3;
        const edge = y - y0 < 3 || y0 + 205 - y < 3 ? -18 : 0;
        setPx(x, y, [74 + grain + edge, 48 + grain * 0.7 + edge, 30 + grain * 0.5 + edge, 255]);
      }
    }
  }
  // Soft vignette light from upper left.
  for (let y = 0; y < H; y += 2) {
    for (let x = 0; x < W; x += 2) {
      const d = Math.hypot(x - 340, y - 300) / 1100;
      const l = Math.max(0, 26 * (1 - d));
      if (l > 1) {
        disc(x, y, 2, [255, 230, 190, Math.round(l)], 0);
      }
    }
  }

  const CX = 512;
  const CY = 500;

  // Cast-iron skillet: shadow, body, rim, handle.
  ellipse(CX + 16, CY + 26, 352, 340, [20, 12, 8, 160], 30);
  roundRect(CX + 300, CY - 34, 190, 68, 30, [38, 36, 38, 255]);
  disc(CX + 468, CY, 16, [20, 12, 8, 255]);
  disc(CX, CY, 348, [44, 42, 46, 255]);
  disc(CX, CY, 348, [70, 66, 72, 120], 6);
  disc(CX, CY, 318, [30, 29, 32, 255]);
  // Rim highlight arc.
  for (let a = Math.PI * 0.9; a < Math.PI * 1.75; a += 0.004) {
    disc(CX + Math.cos(a) * 332, CY + Math.sin(a) * 332, 5, [150, 144, 150, 140], 3);
  }

  // Spiced tomato-pepper sauce: layered reds with texture and oil sheen.
  disc(CX, CY, 300, [168, 52, 30, 255]);
  for (let i = 0; i < 800; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * 288;
    const x = CX + Math.cos(a) * r;
    const y = CY + Math.sin(a) * r;
    const tone = rnd();
    const c: RGBA =
      tone < 0.4 ? [188, 64, 34, 150] : tone < 0.7 ? [150, 44, 26, 150] : tone < 0.9 ? [204, 86, 40, 130] : [226, 120, 52, 110];
    disc(x, y, 3 + rnd() * 9, c, 4);
  }
  // Pepper and onion pieces in the sauce.
  for (let i = 0; i < 90; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 60 + Math.sqrt(rnd()) * 225;
    const x = CX + Math.cos(a) * r;
    const y = CY + Math.sin(a) * r;
    if (Math.hypot(x - CX, y - CY) < 120) continue;
    const c: RGBA = rnd() < 0.55 ? [96, 140, 52, 220] : [238, 220, 180, 210];
    line(x, y, x + (rnd() - 0.5) * 34, y + (rnd() - 0.5) * 34, 3.2, c);
  }
  // Olive-oil gloss pools.
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 130 + rnd() * 150;
    ellipse(CX + Math.cos(a) * r, CY + Math.sin(a) * r, 12 + rnd() * 22, 6 + rnd() * 10, [255, 190, 90, 70], 6);
  }

  // The one egg: an irregular set white cradling a glossy yolk.
  const EX = CX - 8;
  const EY = CY + 6;
  for (let a = 0; a < Math.PI * 2; a += 0.01) {
    const wobble = 1 + 0.16 * Math.sin(a * 3 + 1.2) + 0.1 * Math.sin(a * 5);
    disc(EX + Math.cos(a) * 118 * wobble, EY + Math.sin(a) * 104 * wobble, 26, [246, 240, 226, 255], 8);
  }
  disc(EX, EY, 118, [250, 245, 232, 255], 10);
  for (let i = 0; i < 120; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * 112;
    disc(EX + Math.cos(a) * r, EY + Math.sin(a) * r * 0.92, 4 + rnd() * 8, [238, 230, 208, 90], 5);
  }
  // Crispy lacy edge hints.
  for (let a = 0; a < Math.PI * 2; a += 0.015) {
    const wobble = 1 + 0.16 * Math.sin(a * 3 + 1.2) + 0.1 * Math.sin(a * 5);
    disc(EX + Math.cos(a) * 130 * wobble, EY + Math.sin(a) * 114 * wobble, 3, [210, 156, 84, 110], 2);
  }
  // Yolk: deep orange, domed, with a bright highlight.
  disc(EX, EY + 4, 62, [232, 128, 18, 255], 4);
  disc(EX, EY, 58, [245, 150, 24, 255], 4);
  disc(EX - 6, EY - 6, 44, [250, 168, 34, 255], 6);
  ellipse(EX - 18, EY - 20, 20, 12, [255, 224, 150, 230], 6);
  disc(EX - 24, EY - 26, 6, [255, 250, 230, 255], 3);

  // Fresh herbs and chili flakes over the whole pan.
  for (let i = 0; i < 70; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * 282;
    const x = CX + Math.cos(a) * r;
    const y = CY + Math.sin(a) * r;
    const ang = rnd() * Math.PI * 2;
    const len = 6 + rnd() * 9;
    const c: RGBA = rnd() < 0.5 ? [58, 128, 52, 230] : [84, 160, 66, 220];
    line(x, y, x + Math.cos(ang) * len, y + Math.sin(ang) * len, 2.2, c);
  }
  for (let i = 0; i < 160; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * 285;
    disc(CX + Math.cos(a) * r, CY + Math.sin(a) * r, 2.2, [120, 26, 18, 230], 1);
  }
  // Flaky salt sparkle on the yolk.
  for (let i = 0; i < 24; i++) {
    const a = rnd() * Math.PI * 2;
    const r = rnd() * 46;
    disc(EX + Math.cos(a) * r, EY + Math.sin(a) * r, 1.8, [255, 255, 250, 240], 1);
  }

  // Torn crusty bread for scooping, lower left.
  const bread = (x: number, y: number, ang: number) => {
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    for (let v = -52; v <= 52; v += 1) {
      for (let u = -86; u <= 86; u += 1) {
        const q = (u / 86) ** 2 + (v / 52) ** 2;
        if (q > 1) continue;
        const px = x + u * ca - v * sa;
        const py = y + u * sa + v * ca;
        const crust = q > 0.72;
        setPx(Math.round(px), Math.round(py), crust ? [168, 104, 52, 255] : [240, 214, 160, 255]);
      }
    }
    for (let i = 0; i < 60; i++) {
      const u = (rnd() - 0.5) * 130;
      const v = (rnd() - 0.5) * 70;
      disc(x + u * ca - v * sa, y + u * sa + v * ca, 2.4, [222, 190, 130, 160], 2);
    }
  };
  ellipse(240, 852, 150, 66, [20, 12, 8, 120], 18);
  bread(228, 838, -0.5);
  bread(330, 884, -0.15);
  // A smear of sauce on one slice.
  disc(300, 872, 16, [186, 62, 32, 200], 6);
  disc(322, 884, 10, [186, 62, 32, 170], 5);

  // A small glass of tea, upper right corner.
  ellipse(872, 150, 66, 60, [20, 12, 8, 110], 14);
  disc(868, 142, 58, [120, 52, 20, 255]);
  disc(868, 142, 50, [160, 78, 28, 255]);
  ellipse(850, 126, 18, 10, [255, 214, 150, 160], 6);
  disc(868, 142, 58, [240, 230, 210, 60], 4);

  // Steam wisps rising from the hot pan.
  for (let s = 0; s < 3; s++) {
    const bx = CX - 90 + s * 90;
    for (let t = 0; t < 1; t += 0.02) {
      const x = bx + Math.sin(t * 9 + s * 2) * 22 * t;
      const y = CY - 60 - t * 210;
      disc(x, y, 7 + t * 16, [255, 252, 246, Math.round(46 * (1 - t))], 10);
    }
  }
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function encodePng(): Uint8Array {
  const raw = new Uint8Array(H * (1 + W * 4));
  const stride = W * 4;
  for (let y = 0; y < H; y++) {
    const row = buf.subarray(y * stride, (y + 1) * stride);
    const prev = y > 0 ? buf.subarray((y - 1) * stride, y * stride) : null;
    let bestType = 0;
    let bestScore = Infinity;
    let bestData: Uint8Array | null = null;
    for (const type of [0, 1, 2, 4]) {
      const fd = new Uint8Array(stride);
      let score = 0;
      for (let i = 0; i < stride; i++) {
        const left = i >= 4 ? row[i - 4] : 0;
        const up = prev ? prev[i] : 0;
        const upLeft = prev && i >= 4 ? prev[i - 4] : 0;
        let v = row[i];
        if (type === 1) v = (row[i] - left) & 0xff;
        else if (type === 2) v = (row[i] - up) & 0xff;
        else if (type === 4) v = (row[i] - paeth(left, up, upLeft)) & 0xff;
        fd[i] = v;
        score += v < 128 ? v : 256 - v;
      }
      if (score < bestScore) {
        bestScore = score;
        bestType = type;
        bestData = fd;
      }
    }
    raw[y * (1 + stride)] = bestType;
    raw.set(bestData as Uint8Array, y * (1 + stride) + 1);
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, W);
  dv.setUint32(4, H);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const parts = [sig, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", new Uint8Array(0))];
  const total = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

drawScene();
// Gentle posterize: keeps the painted look, cuts PNG entropy hard.
for (let i = 0; i < buf.length; i += 4) {
  buf[i] = Math.min(252, Math.round(buf[i] / 4) * 4);
  buf[i + 1] = Math.min(252, Math.round(buf[i + 1] / 4) * 4);
  buf[i + 2] = Math.min(252, Math.round(buf[i + 2] / 4) * 4);
}
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
mkdirSync(outDir, { recursive: true });
writeFileSync(`${outDir}/entry.png`, encodePng());
