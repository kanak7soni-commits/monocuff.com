// Small deterministic maths kit: hashing, PRNG, noise, colour, blur.
// Everything here is pure and seeded; nothing reads the clock or Math.random.

export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// FNV-1a string hash -> uint32
export function hashStr(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// integer hash of up to three ints -> [0,1)
export function ihash(x, y, s) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul((y | 0) + 0x5bd1e995, 0x165667b1) ^ Math.imul((s | 0) + 0x68e31da4, 0x9e3779b9);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
export function ihash1(x, s) {
  let h = Math.imul(x | 0, 0x9e3779b1) ^ Math.imul((s | 0) + 0x7f4a7c15, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// mulberry32 PRNG
export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.range = (lo, hi) => lo + (hi - lo) * next();
  next.int = (lo, hi) => lo + Math.floor((hi - lo + 1) * next());
  next.sign = () => (next() < 0.5 ? -1 : 1);
  next.gauss = () => {
    let s = 0;
    for (let i = 0; i < 4; i++) s += next();
    return (s - 2) * 1.732;
  };
  return next;
}

// ---- gradient noise (Perlin style, 2D), output roughly in [-1,1]
const GX = new Float32Array(16), GY = new Float32Array(16);
for (let i = 0; i < 16; i++) {
  const a = (i / 16) * Math.PI * 2 + 0.17;
  GX[i] = Math.cos(a);
  GY[i] = Math.sin(a);
}
function gidx(x, y, s) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul((y | 0) + 0x5bd1e995, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b9);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return h & 15;
}
export function gnoise(x, y, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
  const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
  let g = gidx(xi, yi, s);
  const n00 = GX[g] * xf + GY[g] * yf;
  g = gidx(xi + 1, yi, s);
  const n10 = GX[g] * (xf - 1) + GY[g] * yf;
  g = gidx(xi, yi + 1, s);
  const n01 = GX[g] * xf + GY[g] * (yf - 1);
  g = gidx(xi + 1, yi + 1, s);
  const n11 = GX[g] * (xf - 1) + GY[g] * (yf - 1);
  const a = n00 + (n10 - n00) * u;
  const b = n01 + (n11 - n01) * u;
  return (a + (b - a) * v) * 1.41;
}
export function fbm(x, y, s, oct = 4, lac = 2.03, gain = 0.5) {
  let sum = 0, amp = 1, norm = 0;
  for (let o = 0; o < oct; o++) {
    sum += amp * gnoise(x, y, s + o * 131);
    norm += amp;
    amp *= gain;
    x = x * lac + 17.3;
    y = y * lac - 9.1;
  }
  return sum / norm;
}
// value noise 1D (smooth), [-1,1]
export function vnoise1(x, s = 0) {
  const xi = Math.floor(x), xf = x - xi;
  const u = xf * xf * (3 - 2 * xf);
  return (ihash1(xi, s) + (ihash1(xi + 1, s) - ihash1(xi, s)) * u) * 2 - 1;
}
export function fbm1(x, s, oct = 3) {
  let sum = 0, amp = 1, norm = 0;
  for (let o = 0; o < oct; o++) {
    sum += amp * vnoise1(x, s + o * 71);
    norm += amp;
    amp *= 0.5;
    x *= 2.11;
  }
  return sum / norm;
}

// ---- colour
export function hexToRgb(hex) {
  let h = String(hex).trim().replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) throw new Error(`Bad colour: ${hex}`);
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}
export const s2l = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
export const l2s = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
export const hexToLin = (hex) => hexToRgb(hex).map(s2l);
export function linToHex(rgb) {
  return '#' + rgb.map((c) => Math.round(clamp(l2s(clamp(c))) * 255).toString(16).padStart(2, '0')).join('');
}
export const lum = (lin) => 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
export const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const mul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

// sRGB encode lookup for 0..1 linear values (4096 steps), returns 0..255 float
const ENC_N = 8192;
const ENC = new Float32Array(ENC_N + 1);
for (let i = 0; i <= ENC_N; i++) ENC[i] = l2s(i / ENC_N) * 255;
export function encode8(lin) {
  if (lin <= 0) return 0;
  if (lin >= 1) return 255;
  const f = lin * ENC_N, i = f | 0, t = f - i;
  return ENC[i] + (ENC[i + 1] - ENC[i]) * t;
}

// ---- blur (approximate gaussian via 3 box passes), in place on Float32Array w*h
function boxesForGauss(sigma, n = 3) {
  const wIdeal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(wIdeal);
  if (wl % 2 === 0) wl--;
  const wu = wl + 2;
  const mIdeal = (12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4);
  const m = Math.round(mIdeal);
  const sizes = [];
  for (let i = 0; i < n; i++) sizes.push(i < m ? wl : wu);
  return sizes;
}
function boxH(src, dst, w, h, r) {
  const iarr = 1 / (r + r + 1);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let ti = row, li = row, ri = row + r;
    const fv = src[row], lv = src[row + w - 1];
    let val = (r + 1) * fv;
    for (let j = 0; j < r; j++) val += src[row + Math.min(j, w - 1)];
    for (let j = 0; j <= r; j++) {
      val += src[Math.min(ri, row + w - 1)] - fv;
      ri++;
      dst[ti++] = val * iarr;
    }
    for (let j = r + 1; j < w - r; j++) {
      val += src[ri++] - src[li++];
      dst[ti++] = val * iarr;
    }
    for (let j = Math.max(w - r, r + 1); j < w; j++) {
      val += lv - src[li++];
      dst[ti++] = val * iarr;
    }
  }
}
// vertical box pass, row by row with running column sums (cache friendly); edges replicate
function boxV(src, dst, w, h, r) {
  const iarr = 1 / (r + r + 1);
  const acc = new Float64Array(w);
  for (let x = 0; x < w; x++) acc[x] = (r + 1) * src[x];
  for (let j = 1; j <= r; j++) {
    const row = Math.min(j, h - 1) * w;
    for (let x = 0; x < w; x++) acc[x] += src[row + x];
  }
  for (let y = 0; y < h; y++) {
    const o = y * w;
    for (let x = 0; x < w; x++) dst[o + x] = acc[x] * iarr;
    const add = Math.min(y + r + 1, h - 1) * w, sub = Math.max(y - r, 0) * w;
    for (let x = 0; x < w; x++) acc[x] += src[add + x] - src[sub + x];
  }
}
// Gaussian blur of a w*h float image, returns a new array (src untouched)
export function blur(src, w, h, sigma) {
  const out = new Float32Array(src);
  if (!(sigma > 0.3)) return out;
  const tmp = new Float32Array(src.length);
  const boxes = boxesForGauss(sigma, 3);
  for (const b of boxes) {
    const r = (b - 1) >> 1;
    if (r < 1) continue;
    const rr = Math.min(r, Math.floor((Math.min(w, h) - 1) / 2));
    boxH(out, tmp, w, h, rr);
    boxV(tmp, out, w, h, rr);
  }
  return out;
}
// Gaussian blur for large sigmas: box-downsample, blur, bilinear upsample (same result to the
// eye, a fraction of the work); small sigmas fall through to blur()
export function blurFast(src, w, h, sigma) {
  const f = Math.floor(sigma / 3);
  if (f < 2) return blur(src, w, h, sigma);
  const wl = Math.ceil(w / f), hl = Math.ceil(h / f);
  const low = new Float32Array(wl * hl);
  for (let y = 0; y < h; y++) {
    const ro = ((y / f) | 0) * wl, so = y * w;
    for (let x = 0; x < w; x++) low[ro + ((x / f) | 0)] += src[so + x];
  }
  for (let cy = 0; cy < hl; cy++) {
    const ch = Math.min(f, h - cy * f);
    for (let cx = 0; cx < wl; cx++) low[cy * wl + cx] /= ch * Math.min(f, w - cx * f);
  }
  const b = blur(low, wl, hl, Math.sqrt(Math.max(0.1, (sigma * sigma) / (f * f) - 1 / 12)));
  const out = new Float32Array(w * h);
  const inv = 1 / f;
  for (let y = 0; y < h; y++) {
    let ly = (y + 0.5) * inv - 0.5;
    if (ly < 0) ly = 0;
    let j = ly | 0;
    if (j > hl - 2) j = Math.max(0, hl - 2);
    const fy = Math.min(1, ly - j);
    const r0 = j * wl, r1 = Math.min(hl - 1, j + 1) * wl;
    for (let x = 0; x < w; x++) {
      let lx = (x + 0.5) * inv - 0.5;
      if (lx < 0) lx = 0;
      let i = lx | 0;
      if (i > wl - 2) i = Math.max(0, wl - 2);
      const fx = Math.min(1, lx - i);
      const i1 = Math.min(wl - 1, i + 1);
      const a0 = b[r0 + i] + (b[r0 + i1] - b[r0 + i]) * fx;
      const a1 = b[r1 + i] + (b[r1 + i1] - b[r1 + i]) * fx;
      out[y * w + x] = a0 + (a1 - a0) * fy;
    }
  }
  return out;
}
// anisotropic: separate sigmas
export function blurXY(src, w, h, sx, sy) {
  const out = new Float32Array(src);
  const tmp = new Float32Array(src.length);
  const bx = sx > 0.3 ? boxesForGauss(sx, 3) : [];
  const by = sy > 0.3 ? boxesForGauss(sy, 3) : [];
  for (let k = 0; k < 3; k++) {
    if (bx[k]) {
      const r = Math.min((bx[k] - 1) >> 1, Math.floor((w - 1) / 2));
      if (r >= 1) {
        boxH(out, tmp, w, h, r);
        out.set(tmp);
      }
    }
    if (by[k]) {
      const r = Math.min((by[k] - 1) >> 1, Math.floor((h - 1) / 2));
      if (r >= 1) {
        boxV(out, tmp, w, h, r);
        out.set(tmp);
      }
    }
  }
  return out;
}

export function slugify(s) {
  return String(s)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
