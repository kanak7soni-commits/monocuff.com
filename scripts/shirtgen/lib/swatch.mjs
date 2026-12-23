// Fabric swatch: a square macro of the cloth (default 1200 px across 45 mm) in the light of the
// garment views: soft daylight from the upper left, a loose ripple in the cloth, yarn-level
// weave from the fabric shader, stray surface fibres and a fine luminance grain.

import { createFabric } from './fabric.mjs';
import { fbm, ihash, rng, hashStr, blur } from './util.mjs';
import { rasterMask } from './raster.mjs';
import { LIGHT } from './render.mjs';

export async function renderSwatch({ fabric, colour, stripe = null, size = 1200, spanMM = 60, seed = 1 }) {
  const W = size, H = size, N = W * H;
  const f = spanMM / size; // mm per pixel
  const fab = createFabric({ kind: fabric, colour, stripe, seed });
  const r = rng(hashStr(`swatch:${fabric}:${colour}:${seed}`));
  // ---- relief (mm): slow ripple plus one soft diagonal fold
  const Hm = new Float32Array(N);
  const amp = fabric === 'linen' ? 0.9 : fabric === 'denim' ? 0.55 : 0.7;
  const fa = r.range(-0.5, -0.2), fx0 = r.range(0.25, 0.4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = x * f, v = y * f;
      let h = amp * fbm(u / 22, v / 22, seed + 5, 3);
      // a soft fold running from the top right to the lower middle
      const d = (x / W - fx0 - (y / H) * fa) * spanMM;
      h += 0.9 * Math.exp(-(d * d) / 18);
      Hm[y * W + x] = h;
    }
  }
  const img = new Float32Array(N * 3);
  const o = [0, 0, 0];
  const lu = LIGHT[0], lv = LIGHT[1];
  const fs = f / 2;
  const FILL = [0.766, 0, 0.643];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      let cr = 0, cg = 0, cb = 0;
      for (let sy = 0; sy < 2; sy++) for (let sx = 0; sx < 2; sx++) {
        const u = (x + 0.25 + sx * 0.5) * f, v = (y + 0.25 + sy * 0.5) * f;
        fab.sample(u + 37, v + 53, fs, fs, 0, 0, fs, lu, lv, o);
        cr += o[0]; cg += o[1]; cb += o[2];
      }
      // relief shading (normal from the height field, mm per mm)
      const xm = x > 0 ? i - 1 : i, xp = x < W - 1 ? i + 1 : i, ym = y > 0 ? i - W : i, yp = y < H - 1 ? i + W : i;
      const hx = (Hm[xp] - Hm[xm]) / ((xp - xm || 1) * f), hy = (Hm[yp] - Hm[ym]) / (((yp - ym) / W || 1) * f);
      const inv = 1 / Math.sqrt(hx * hx + hy * hy + 1);
      const nx = -hx * inv, ny = -hy * inv, nz = inv;
      const key = Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]);
      const fill = Math.max(0, nx * FILL[0] + ny * FILL[1] + nz * FILL[2]);
      const flat = 0.3 + LIGHT[2] + 0.34 * FILL[2];
      // a gentle fall-off across the frame, brighter towards the light
      const fall = 1.03 - 0.06 * ((x / W) * 0.55 + (y / H) * 0.45);
      const li = ((0.3 + key + 0.34 * fill) / flat) * fall;
      img[i * 3] = (cr / 4) * li;
      img[i * 3 + 1] = (cg / 4) * li;
      img[i * 3 + 2] = (cb / 4) * li;
    }
  }
  // ---- a touch of lens softness
  for (let k = 0; k < 3; k++) {
    const ch = new Float32Array(N);
    for (let i = 0; i < N; i++) ch[i] = img[i * 3 + k];
    const b = blur(ch, W, H, 0.65);
    for (let i = 0; i < N; i++) img[i * 3 + k] = b[i];
  }
  // ---- stray fibres on the surface: short curved hairs that catch the light
  const hairs = [];
  const nh = fabric === 'linen' ? 900 : fabric === 'denim' ? 700 : fabric === 'oxford' || fabric === 'chambray' ? 650 : 380;
  for (let k = 0; k < nh; k++) {
    const x = r.range(0, W), y = r.range(0, H);
    const len = r.range(0.25, 1.6) / f;
    const a = r.range(0, Math.PI);
    const bend = r.range(-0.35, 0.35) * len;
    const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len;
    const mx = (x + x2) / 2 - Math.sin(a) * bend, my = (y + y2) / 2 + Math.cos(a) * bend;
    hairs.push(`<path d="M${x.toFixed(1)} ${y.toFixed(1)} Q${mx.toFixed(1)} ${my.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}" stroke-opacity="${r.range(0.25, 0.7).toFixed(2)}" stroke-width="${r.range(0.45, 0.9).toFixed(2)}"/>`);
  }
  const view = { W, H, s: 1, ox: 0, oy: 0 };
  const hm = await rasterMask(view, `<g fill="none" stroke="#fff" stroke-linecap="round">${hairs.join('')}</g>`);
  const hairCol = fab.mean.map((c, k) => Math.min(1, (0.55 * c + 0.45 * fab.weft[k]) * 1.12 + 0.01));
  for (let i = 0; i < N; i++) {
    const a = hm.data[i] * 0.55;
    // fine luminance grain (about 1%)
    const gr = 1 + (ihash(i % W, (i / W) | 0, seed + 77) - 0.5) * 0.035;
    for (let k = 0; k < 3; k++) {
      const c = img[i * 3 + k];
      img[i * 3 + k] = (c + (hairCol[k] * (c / Math.max(1e-4, fab.mean[k])) ** 0.3 - c) * a) * gr;
    }
  }
  return { img, W, H };
}

