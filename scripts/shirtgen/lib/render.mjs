// Render a garment scene into a linear-light RGB image.
// Cloth pieces, folds, seams and stitching are SVG (rasterised by librsvg via sharp); the cloth,
// the height field, light, shadows, buttonholes and buttons are computed per pixel here.

import { rasterMask, regionFor } from './raster.mjs';
import { createFabric } from './fabric.mjs';
import { blur, blurFast, clamp, smoothstep, hexToLin, linToHex, encode8, fbm, gnoise, lum, ihash, hashStr } from './util.mjs';
import { bboxOf, polyToD, polyLength, resample } from './geom.mjs';
import { NECK_LABEL } from './label.mjs';

// key light: soft daylight from the upper left (10 o'clock, 45 degrees); fill from the right
const norm3 = (v) => {
  const n = Math.hypot(v[0], v[1], v[2]);
  return v.map((x) => x / n);
};
export const LIGHT = norm3([-0.612, -0.354, 0.707]);
const FILL = norm3([0.766, 0.0, 0.643]);
const HALF = norm3([LIGHT[0], LIGHT[1], LIGHT[2] + 1]);
const KA = 0.3, KK = 1.0, KF = 0.34, WRAP = 0.3;
const lam = (ndl) => Math.max(0, (ndl + WRAP) / (1 + WRAP));
const FLAT = KA + KK * lam(LIGHT[2]) + KF * lam(FILL[2]);

const DEFS = `
<linearGradient id="gCav" gradientUnits="userSpaceOnUse" x1="0" y1="-0.6" x2="0" y2="5.2"><stop offset="0" stop-color="#fff"/><stop offset="0.5" stop-color="#fff" stop-opacity="0.7"/><stop offset="1" stop-color="#fff" stop-opacity="0.25"/></linearGradient>
<linearGradient id="gCavV" gradientUnits="userSpaceOnUse" x1="0" y1="-0.6" x2="0" y2="18"><stop offset="0" stop-color="#fff"/><stop offset="0.45" stop-color="#fff" stop-opacity="0.55"/><stop offset="1" stop-color="#fff" stop-opacity="0.1"/></linearGradient>
<linearGradient id="gNeck" gradientUnits="userSpaceOnUse" x1="0" y1="-1" x2="0" y2="8"><stop offset="0" stop-color="#fff" stop-opacity="0.75"/><stop offset="0.4" stop-color="#fff" stop-opacity="0.5"/><stop offset="1" stop-color="#fff" stop-opacity="0.2"/></linearGradient>
`;

export function defaultStitch(colLin, fabric) {
  if (fabric === 'denim') return hexToLin('#B8803E');
  const L = lum(colLin);
  // on jersey the stitches sink into the cloth, so the thread needs less contrast of its own
  if (fabric === 'jersey') return colLin.map((c) => (L > 0.1 ? c * 0.86 : c * 1.7 + 0.012));
  if (L > 0.55) return colLin.map((c) => c * 0.84);
  if (L > 0.1) return colLin.map((c) => c * 0.8);
  return colLin.map((c) => Math.min(1, c * 1.45 + 0.01));
}
// the neck tape: a tone darker than a light cloth, a tone lighter than a dark one
const tapeTone = (hex) => {
  const c = hexToLin(hex), L = lum(c);
  return linToHex(L > 0.1 ? c.map((x) => x * 0.86) : c.map((x) => x * 1.6 + 0.006));
};
export function defaultButton(colLin, fabric) {
  const L = lum(colLin);
  if (fabric === 'denim') return L > 0.12 ? hexToLin('#E9E4DA') : hexToLin('#DDD6C8');
  if (L > 0.22) return hexToLin('#F3F1EC');
  // dark cloth: a tonal button a little lighter and less saturated than the cloth
  const g = lum(colLin);
  return colLin.map((c) => 0.6 * c + 0.4 * g + 0.012);
}

// bilinear upsample of a low-res layer into a full-res array, optionally masked
function upsampleAdd(dst, W, H, low, wl, hl, f, k, clip, box) {
  const x0 = box ? box.x0 : 0, x1 = box ? box.x1 : W, y0 = box ? box.y0 : 0, y1 = box ? box.y1 : H;
  const inv = 1 / f;
  for (let y = y0; y < y1; y++) {
    let ly = (y + 0.5) * inv - 0.5;
    if (ly < 0) ly = 0;
    let j = ly | 0;
    if (j > hl - 2) j = Math.max(0, hl - 2);
    const fy = Math.min(1, ly - j);
    const r0 = j * wl, r1 = Math.min(hl - 1, j + 1) * wl;
    for (let x = x0; x < x1; x++) {
      let lx = (x + 0.5) * inv - 0.5;
      if (lx < 0) lx = 0;
      let i = lx | 0;
      if (i > wl - 2) i = Math.max(0, wl - 2);
      const fx = Math.min(1, lx - i);
      const i1 = Math.min(wl - 1, i + 1);
      const a = low[r0 + i] + (low[r0 + i1] - low[r0 + i]) * fx;
      const b = low[r1 + i] + (low[r1 + i1] - low[r1 + i]) * fx;
      const v = a + (b - a) * fy;
      if (v === 0) continue;
      const p = y * W + x;
      dst[p] += clip ? k * v * clip[p] : k * v;
    }
  }
}
// bounding box of non-zero samples of a low-res layer, mapped to full-res pixels (padded)
function lowBox(low, wl, hl, f, W, H, padPx) {
  let x0 = wl, y0 = hl, x1 = -1, y1 = -1;
  for (let y = 0; y < hl; y++) for (let x = 0; x < wl; x++) if (low[y * wl + x] > 1e-4) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  return { x0: Math.max(0, x0 * f - padPx), y0: Math.max(0, y0 * f - padPx), x1: Math.min(W, (x1 + 1) * f + padPx), y1: Math.min(H, (y1 + 1) * f + padPx) };
}
async function lowLayer(view, body, sigmaCm, defs = DEFS) {
  const sp = sigmaCm * view.s;
  // at most 6 px per sample: coarser cells show as facets once the heights are lit
  const f = Math.max(1, Math.min(6, Math.floor(sp / 2.2)));
  const r = await rasterMask(view, body, null, defs, f);
  const b = blur(r.data, r.w, r.h, sp / f);
  return { low: b, wl: r.w, hl: r.h, f };
}

// For cloth sewn along a curve (a neck rib, a tape): each pixel's place on the strip, as the arc
// length where its wale leaves the curve (cm) and its distance to the left of the curve (cm),
// with the directions in which the two grow. The wales stand square to the curve, or lean by
// lean(arc length), the tangent of the angle.
function alongCurve({ along: pts, lean }, view, R, m) {
  const cs = resample(pts, 0.1), n = cs.length;
  const step = polyLength(cs) / (n - 1);
  // the direction at every point, so that the wales fan out evenly instead of jumping at each
  const dir = cs.map((_, k) => {
    const a = cs[Math.max(0, k - 1)], b = cs[Math.min(n - 1, k + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  });
  const past = (k, x, y) => (x - cs[k][0]) * dir[k][0] + (y - cs[k][1]) * dir[k][1];
  const [s, d, sx, sy, tx, ty] = Array.from({ length: 6 }, () => new Float32Array(m.length));
  const px = 1 / view.s;
  for (let y = 0, i = 0; y < R.h; y++) {
    const wy = view.oy + (R.y + y + 0.5) * px;
    for (let x = 0; x < R.w; x++, i++) {
      if (m[i] <= 0) continue;
      const wx = view.ox + (R.x + x + 0.5) * px;
      // the nearest of every eighth point, then step to the two points the pixel lies between
      let k = 0, best = Infinity;
      for (let j = 0; j < n; j += 8) {
        const q = (cs[j][0] - wx) ** 2 + (cs[j][1] - wy) ** 2;
        if (q < best) { best = q; k = j; }
      }
      k = Math.min(k, n - 2);
      while (k > 0 && past(k, wx, wy) < 0) k--;
      while (k < n - 2 && past(k + 1, wx, wy) > 0) k++;
      const da = past(k, wx, wy), db = -past(k + 1, wx, wy), t = da / (da + db || 1e-9);
      const [ax, ay] = dir[k], [bx, by] = dir[k + 1];
      const ux = ax + (bx - ax) * t, uy = ay + (by - ay) * t, l = Math.hypot(ux, uy);
      s[i] = (k + t) * step;
      tx[i] = sx[i] = ux / l;
      ty[i] = sy[i] = uy / l;
      d[i] = (wx - cs[k][0] - (cs[k + 1][0] - cs[k][0]) * t) * ty[i] - (wy - cs[k][1] - (cs[k + 1][1] - cs[k][1]) * t) * tx[i];
      if (lean) {
        const q = lean(s[i] - d[i] * lean(s[i]));
        s[i] -= d[i] * q;
        sx[i] = tx[i] - q * ty[i];
        sy[i] = ty[i] + q * tx[i];
      }
    }
  }
  return { s, d, sx, sy, tx, ty };
}

// How far each covered sample lies from the garment's edge, in samples (two passes of parabolas,
// after Felzenszwalb and Huttenlocher). The pillow of a knitted garment is built on it: unlike a
// blurred silhouette, it keeps its shape in the corners of a hem.
function edgeDistance(cover, w, h) {
  const n = Math.max(w, h), FAR = 1e9;
  const f = new Float64Array(n), z = new Float64Array(n + 1), v = new Int32Array(n);
  const sq = new Float64Array(w * h);
  for (let i = 0; i < sq.length; i++) sq[i] = cover[i] > 0.5 ? FAR : 0;
  const pass = (from, step, len) => {
    for (let q = 0; q < len; q++) f[q] = sq[from + q * step];
    let k = 0;
    v[0] = 0;
    z[0] = -Infinity;
    z[1] = Infinity;
    for (let q = 1; q < len; q++) {
      const cross = () => (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * (q - v[k]));
      let c = cross();
      while (c <= z[k]) {
        k--;
        c = cross();
      }
      v[++k] = q;
      z[k] = c;
      z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      sq[from + q * step] = (q - v[k]) ** 2 + f[v[k]];
    }
  };
  for (let x = 0; x < w; x++) pass(x, w, h);
  for (let y = 0; y < h; y++) pass(y * w, 1, w);
  return Float32Array.from(sq, Math.sqrt);
}

export async function renderView(scene, view, o) {
  const { W, H, s } = view;
  const N = W * H;
  const T0 = performance.now();
  const T = {};
  const lap = (k) => (T[k] = Math.round(performance.now() - T0));
  const st = scene.style;
  const seed = (o.seed >>> 0) || 1;
  const mainLin = hexToLin(o.colour);
  const stripe = st.stripe && o.stripeColour ? { colour: o.stripeColour, width: st.stripe.width, spacing: st.stripe.spacing } : null;
  const fab = createFabric({ kind: st.fabric, colour: o.colour, stripe, seed, weight: st.weight });
  // a T-shirt's other cloths: its own jersey from the wrong side, the rib in the ground colour, a
  // tape a tone away from it, and the brand's woven neck label (design/brand/logo-label.svg)
  const labelHex = o.labelColour || NECK_LABEL.ground;
  const other = new Map();
  const clothOf = (kind) => {
    if (!other.has(kind)) {
      const colour = kind === 'label' ? labelHex : kind === 'tape' ? tapeTone(o.colour) : o.colour;
      other.set(kind, createFabric({ kind, colour, stripe: kind === 'jersey-back' ? stripe : null, seed, weight: st.weight }));
    }
    return other.get(kind);
  };
  const threadLin = o.stitchColour ? hexToLin(o.stitchColour) : defaultStitch(mainLin, st.fabric);
  const btnLin = o.buttonColour ? hexToLin(o.buttonColour) : defaultButton(mainLin, st.fabric);
  const btnThread = o.buttonThread ? hexToLin(o.buttonThread) : (st.fabric === 'denim' ? threadLin : threadLin.map((c, i) => c * 0.7 + btnLin[i] * 0.3));
  // the brand's thread on the product: the cuff button is sewn in madras green (design/brand/motifs.md)
  const cuffThread = hexToLin(o.cuffThread || '#1A6047');
  const bgLin = hexToLin(o.background || '#E1E5E2');
  const shadowK = o.shadow ?? 1;
  const px = 1 / s; // cm per pixel

  // ---------------- panel masks
  const panels = scene.panels.slice().sort((a, b) => a.z - b.z || (a.id < b.id ? -1 : 1));
  const masks = new Map();
  await Promise.all(
    panels.map(async (p) => {
      const bb = bboxOf([p.pts]);
      const soft = p.h ? p.h.soft * s : 0;
      const region = regionFor(view, bb, Math.ceil(3 + 3 * soft));
      if (!region) return;
      const r = await rasterMask(view, `<path d="${p.d}" fill="#fff"/>`, region);
      masks.set(p.id, { region, m: r.data });
    }),
  );
  lap('masks');
  const fullCache = new Map();
  const fullMask = (id) => {
    if (fullCache.has(id)) return fullCache.get(id);
    if (id === 'sleeve*') {
      const parts = [...masks.keys()].filter((k) => k.startsWith('sleeve')).map((k) => fullMask(k)).filter(Boolean);
      let u = null;
      if (parts.length === 1) u = parts[0];
      else if (parts.length) {
        u = new Float32Array(N);
        for (const q of parts) for (let i = 0; i < N; i++) if (q[i] > u[i]) u[i] = q[i];
      }
      fullCache.set(id, u);
      return u;
    }
    const e = masks.get(id);
    let out = null;
    if (e) {
      out = new Float32Array(N);
      const { region: R, m } = e;
      for (let y = 0; y < R.h; y++) out.set(m.subarray(y * R.w, (y + 1) * R.w), (R.y + y) * W + R.x);
    }
    fullCache.set(id, out);
    return out;
  };

  // ---------------- albedo composite (top panel first), coverage and base silhouette
  const Ar = new Float32Array(N), Ag = new Float32Array(N), Ab = new Float32Array(N);
  const Tm = new Float32Array(N).fill(1);
  const sheenW = new Float32Array(N);
  const baseA = new Float32Array(N);
  const out3 = [0, 0, 0];
  const fmm = 10 / s; // mm per pixel
  const reverseMix = st.fabric === 'denim' ? 0.5 : st.fabric === 'chambray' ? 0.2 : st.fabric === 'oxford' ? 0.08 : 0;
  const driftSeed = (seed % 9973) + 11;
  // cloth is never ruler straight: a slow drift of the weave, sampled on an 8 px grid
  const DG = 8, dgw = Math.ceil(W / DG) + 2, dgh = Math.ceil(H / DG) + 2;
  const drift = new Float32Array(dgw * dgh);
  for (let j = 0; j < dgh; j++) for (let i = 0; i < dgw; i++) drift[j * dgw + i] = 0.42 * fbm((view.ox + i * DG * px) / 13, (view.oy + j * DG * px) / 13, driftSeed, 2);
  // a model may say how its cloth has moved where it lies (scene.lay, cm): the pattern moves with it
  const layX = scene.lay ? new Float32Array(dgw * dgh) : null, layY = scene.lay ? new Float32Array(dgw * dgh) : null;
  if (scene.lay) for (let j = 0; j < dgh; j++) for (let i = 0; i < dgw; i++) [layX[j * dgw + i], layY[j * dgw + i]] = scene.lay(view.ox + i * DG * px, view.oy + j * DG * px);
  for (let pi = panels.length - 1; pi >= 0; pi--) {
    const p = panels[pi];
    const e = masks.get(p.id);
    if (!e) continue;
    const { region: R, m } = e;
    const cloth = p.cloth ? clothOf(p.cloth) : fab;
    const fr = p.frame;
    const along = fr.along ? alongCurve(fr, view, R, m) : null;
    const ca = Math.cos(fr.ang || 0), sa = Math.sin(fr.ang || 0);
    const pseed = hashStr(p.id) % 997;
    // every piece starts at its own place in the cloth, unless the model matches its pattern
    const offU = (p.match ? 0 : (pseed % 37) * 3.1) + (p.shift ? p.shift[0] : 0), offV = (p.match ? 0 : (pseed % 53) * 7.7) + (p.shift ? p.shift[1] : 0);
    // a piece may stand proud only where it is seen, not through what covers it
    const seen = p.h?.seen ? (e.seen = new Float32Array(m.length)) : null;
    const lx = LIGHT[0], ly = LIGHT[1];
    for (let y = 0; y < R.h; y++) {
      const gy = R.y + y;
      const wy = view.oy + (gy + 0.5) * px;
      const gy0 = gy / DG;
      let gi = gy * W + R.x, li = y * R.w;
      for (let x = 0; x < R.w; x++, gi++, li++) {
        const mv = m[li];
        if (mv <= 0) continue;
        if (p.base) baseA[gi] = baseA[gi] + mv * (1 - baseA[gi]);
        const tm = Tm[gi];
        if (tm < 0.002) continue;
        const wgt = tm * mv;
        if (seen) seen[li] = wgt;
        const wx = view.ox + (R.x + x + 0.5) * px;
        let u, v, dux, dvx, duy, dvy, lu, lv;
        if (along) {
          const tx = along.tx[li], ty = along.ty[li], sx = along.sx[li], sy = along.sy[li];
          u = along.s[li] * 10;
          v = along.d[li] * 10;
          dux = sx * fmm; duy = sy * fmm; dvx = ty * fmm; dvy = -tx * fmm;
          lu = (lx * sx + ly * sy) / Math.hypot(sx, sy);
          lv = lx * ty - ly * tx;
        } else if (fr.polar) {
          const dx = wx - fr.cx, dy = wy - fr.cy;
          const rr = Math.hypot(dx, dy) + 1e-6;
          const phi = Math.atan2(dx, -dy);
          u = phi * fr.r0 * 10;
          v = rr * 10;
          const cphi = Math.cos(phi), sphi = Math.sin(phi);
          const gk = fr.r0 / rr;
          dux = cphi * gk * fmm; duy = sphi * gk * fmm;
          dvx = sphi * fmm; dvy = -cphi * fmm;
          lu = lx * cphi + ly * sphi;
          lv = lx * sphi - ly * cphi;
        } else {
          let ddx = wx - fr.ox, ddy = wy - fr.oy;
          if (layX) {
            const gx = (R.x + x) / DG, ix = gx | 0, iy = gy0 | 0, tx = gx - ix, ty = gy0 - iy;
            const q = iy * dgw + ix;
            const at = (g) => (g[q] + (g[q + 1] - g[q]) * tx) * (1 - ty) + (g[q + dgw] + (g[q + dgw + 1] - g[q + dgw]) * tx) * ty;
            ddx -= at(layX);
            ddy -= at(layY);
          }
          u = (ddx * ca + ddy * sa) * 10;
          v = (-ddx * sa + ddy * ca) * 10;
          dux = ca * fmm; duy = sa * fmm; dvx = -sa * fmm; dvy = ca * fmm;
          lu = lx * ca + ly * sa;
          lv = -lx * sa + ly * ca;
        }
        {
          const gx = (R.x + x) / DG, gy = gy0;
          const ix = gx | 0, iy = gy | 0, tx = gx - ix, ty = gy - iy;
          const q = iy * dgw + ix;
          const d0 = drift[q] + (drift[q + 1] - drift[q]) * tx, d1 = drift[q + dgw] + (drift[q + dgw + 1] - drift[q + dgw]) * tx;
          u += d0 + (d1 - d0) * ty;
        }
        cloth.sample(u + offU, v + offV, fmm, dux, dvx, duy, dvy, lu, lv, out3);
        let cr = out3[0], cg = out3[1], cb = out3[2];
        if (p.reverse && reverseMix > 0) {
          cr += (fab.weft[0] - cr) * reverseMix;
          cg += (fab.weft[1] - cg) * reverseMix;
          cb += (fab.weft[2] - cb) * reverseMix;
        }
        const tint = p.tint;
        Ar[gi] += wgt * cr * tint;
        Ag[gi] += wgt * cg * tint;
        Ab[gi] += wgt * cb * tint;
        sheenW[gi] += wgt * p.sheen;
        Tm[gi] = tm - wgt;
      }
    }
  }
  lap('cloth');

  // ---------------- height field (cm)
  const Hf = new Float32Array(N);
  const heavy = st.weight >= 220; // a heavier jersey lies a little higher and rounder
  const thick = { denim: 0.62, linen: 0.5, oxford: 0.55, chambray: 0.5, poplin: 0.46, jersey: heavy ? 0.56 : 0.48 }[st.fabric] ?? 0.5;
  const edgeR = { denim: 1.0, linen: 0.75, oxford: 0.85, chambray: 0.75, poplin: 0.7, jersey: heavy ? 0.95 : 0.8 }[st.fabric] ?? 0.8;
  {
    // the laid garment is a soft pillow: rounded at the silhouette, flat inside
    const sp = edgeR * s;
    const f = Math.max(1, Math.min(4, Math.floor(sp / (fab.knit ? 6 : 3))));
    const wl = Math.ceil(W / f), hl = Math.ceil(H / f);
    const low = new Float32Array(wl * hl);
    for (let y = 0; y < H; y++) {
      const ro = ((y / f) | 0) * wl;
      for (let x = 0; x < W; x++) low[ro + ((x / f) | 0)] += baseA[y * W + x];
    }
    const k = 1 / (f * f);
    for (let i = 0; i < low.length; i++) low[i] *= k;
    let b;
    if (fab.knit) {
      const soft = (0.22 * s) / f, full = (1.6 * sp) / f;
      b = blur(edgeDistance(low, wl, hl), wl, hl, soft);
      for (let i = 0; i < b.length; i++) b[i] = 1 - Math.pow(1 - clamp((b[i] - 0.4 * soft) / full), 2.2);
    } else {
      b = blur(low, wl, hl, sp / f);
      for (let i = 0; i < b.length; i++) {
        const c = clamp((b[i] - 0.5) * 2);
        b[i] = 1 - (1 - c) * (1 - c);
      }
    }
    upsampleAdd(Hf, W, H, b, wl, hl, f, thick, baseA, null);
  }
  // raised pieces (collar, cuffs, pocket, placket...)
  for (const p of panels) {
    if (!p.h) continue;
    const e = masks.get(p.id);
    if (!e) continue;
    const { region: R, m, seen } = e;
    const b = blurFast(m, R.w, R.h, Math.abs(p.h.soft) * s);
    const t = p.h.t;
    for (let y = 0; y < R.h; y++) {
      let gi = (R.y + y) * W + R.x, li = y * R.w;
      for (let x = 0; x < R.w; x++, gi++, li++) {
        const v = b[li];
        if (v <= 0.5) continue;
        const c = (v - 0.5) * 2;
        Hf[gi] += t * (1 - (1 - c) * (1 - c)) * (seen ? seen[li] : 1);
      }
    }
  }
  lap('pillow');
  // folds, collar roll, pleats: grouped by blur and clip, rasterised at low resolution
  // blur snapped to a geometric ladder and both sleeves sharing one clip, so the many strokes
  // rasterise in a few layers
  const snap = (b) => Math.exp(Math.round(Math.log(b / 0.06) / 0.25) * 0.25) * 0.06;
  const groups = new Map();
  for (const h of scene.heights) {
    const clip = h.clip && h.clip.startsWith('sleeve') ? 'sleeve*' : h.clip;
    const blurQ = snap(h.blur);
    const key = `${blurQ.toFixed(4)}|${clip || ''}|${h.amp > 0 ? 1 : -1}`;
    if (!groups.has(key)) groups.set(key, { blur: blurQ, clip, items: [] });
    groups.get(key).items.push(h);
  }
  const glist = [...groups.values()];
  await Promise.all(
    glist.map(async (g) => {
      const maxA = Math.max(...g.items.map((i) => Math.abs(i.amp)));
      g.k = Math.sign(g.items[0].amp) * maxA;
      const body = g.items.map((i) => `<g opacity="${(Math.abs(i.amp) / maxA).toFixed(4)}">${i.body}</g>`).join('');
      Object.assign(g, await lowLayer(view, body, g.blur));
    }),
  );
  for (const g of glist) {
    const clip = g.clip ? fullMask(g.clip) : null;
    if (g.clip && !clip) continue;
    const box = lowBox(g.low, g.wl, g.hl, g.f, W, H, g.f * 2);
    if (!box) continue;
    upsampleAdd(Hf, W, H, g.low, g.wl, g.hl, g.f, g.k, clip, box);
  }
  lap('folds');
  // slow undulation of the cloth
  {
    const sd = (seed % 1000) + 3;
    const f = 4;
    const wl = Math.ceil(W / f), hl = Math.ceil(H / f);
    const low = new Float32Array(wl * hl);
    const ampU = st.fabric === 'linen' ? 0.16 : st.fabric === 'denim' ? 0.1 : 0.12;
    for (let y = 0; y < hl; y++) {
      const wy = view.oy + (y + 0.5) * f * px;
      for (let x = 0; x < wl; x++) {
        const wx = view.ox + (x + 0.5) * f * px;
        low[y * wl + x] = fab.knit
          ? 0.17 * fbm(wx / 12, wy / 19, sd, 3) + 0.045 * gnoise(wx / 4.2, wy / 7.5, sd + 9)
          : ampU * fbm(wx / 17, wy / 17, sd, 3) + 0.03 * gnoise(wx / 4.5, wy / 4.5, sd + 9);
      }
    }
    upsampleAdd(Hf, W, H, low, wl, hl, f, 1, baseA, null);
  }
  // seams (raised) and their grooves
  if (scene.seams.length) {
    const maxA = Math.max(...scene.seams.map((q) => Math.abs(q.amp)), 1e-6);
    const body = scene.seams.map((q) => `<path d="${polyToD(q.pts, q.closed)}" fill="none" stroke="#fff" stroke-opacity="${(Math.max(0, q.amp) / maxA).toFixed(3)}" stroke-width="${q.w}" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
    const gMax = Math.max(...scene.seams.map((q) => q.groove || 0), 1e-6);
    const gbody = scene.seams.map((q) => `<path d="${polyToD(q.pts, q.closed)}" fill="none" stroke="#fff" stroke-opacity="${((q.groove || 0) / gMax).toFixed(3)}" stroke-width="0.06" stroke-linecap="round"/>`).join('');
    const [r1, r2] = await Promise.all([lowLayer(view, body, 0.1), lowLayer(view, gbody, 0.025)]);
    upsampleAdd(Hf, W, H, r1.low, r1.wl, r1.hl, r1.f, maxA, baseA, null);
    upsampleAdd(Hf, W, H, r2.low, r2.wl, r2.hl, r2.f, -gMax, baseA, null);
  }
  // top-stitching: thread on top, a slight groove under it
  let stitchM = null, labelM = null, pierceM = null;
  const dashes = (list) => list.map((q) => `<path d="${polyToD(q.pts, q.closed)}" fill="none" stroke="#fff" stroke-width="${q.w}" stroke-dasharray="${q.len} ${q.gap}" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
  if (scene.stitches.length) {
    // a woven label is sewn on in its own colour, so its stitches are kept apart
    const own = scene.stitches.filter((q) => q.thread === 'label');
    if (own.length) labelM = (await rasterMask(view, dashes(own))).data;
    const body = dashes(scene.stitches.filter((q) => !own.includes(q)));
    const lineBody = scene.stitches.map((q) => `<path d="${polyToD(q.pts, q.closed)}" fill="none" stroke="#fff" stroke-width="0.12" stroke-linecap="round"/>`).join('');
    const [sm, sl] = await Promise.all([rasterMask(view, body), lowLayer(view, lineBody, 0.05)]);
    stitchM = sm.data;
    // the needle draws a soft cloth in at the end of every stitch: a small dark dimple
    const holes = scene.stitches.filter((q) => q.pierce);
    if (holes.length) pierceM = (await rasterMask(view, holes.map((q) => `<path d="${polyToD(q.pts, q.closed)}" fill="none" stroke="#fff" stroke-width="${(q.w * 1.7).toFixed(3)}" stroke-dasharray="0.001 ${q.len + q.gap - 0.001}" stroke-dashoffset="${-(q.len + q.gap / 2)}" stroke-linecap="round"/>`).join(''))).data;
    const bs = blur(stitchM, W, H, Math.max(0.6, 0.012 * s));
    for (let i = 0; i < N; i++) Hf[i] += 0.014 * bs[i] * baseA[i];
    upsampleAdd(Hf, W, H, sl.low, sl.wl, sl.hl, sl.f, -0.022, baseA, null);
  }
  lap('details');
  // buttons and buttonholes stand proud (for shadows)
  const bumps = (cx, cy, rx, h0) => {
    const x0 = Math.max(0, Math.floor(cx - rx - 2)), x1 = Math.min(W - 1, Math.ceil(cx + rx + 2));
    const y0 = Math.max(0, Math.floor(cy - rx - 2)), y1 = Math.min(H - 1, Math.ceil(cy + rx + 2));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / rx;
      if (d < 1) Hf[y * W + x] += h0 * Math.sqrt(1 - d * d * 0.7);
    }
  };
  for (const b of scene.buttons) bumps((b.x - view.ox) * s, (b.y - view.oy) * s, b.r * s, b.lift);

  // ---------------- lighting
  const shadow = horizonShadow(Hf, W, H, s, LIGHT, 2.6);
  lap('shadow');
  const Hb1 = blurFast(Hf, W, H, 0.3 * s);
  const Hb2 = blurFast(Hf, W, H, 1.5 * s);
  const alpha = new Float32Array(N);
  for (let i = 0; i < N; i++) alpha[i] = 1 - Tm[i];
  // contact shadow on the paper: a tight one and a broad soft one, down and to the right
  const dA = await softShadow(alpha, W, H, s, 1.0, [0.45, 0.32]);
  const dB = await softShadow(alpha, W, H, s, 0.22, [0.1, 0.07]);
  const img = new Float32Array(N * 3);
  const hzF = Math.pow(HALF[2], fab.rough);
  const falloff = o.falloff ?? 0.07;
  const wearK = st.fabric === 'denim' ? (o.wear ?? 1) * (lum(mainLin) > 0.12 ? 0.75 : 0.5) : 0;
  const dither = (x, y) => (ihash(x, y, 4242) - 0.5) * 0.0016;
  const { depth = 1, fuzz = 0, bloom = 0 } = fab;
  for (let y = 0; y < H; y++) {
    const ny = y / H;
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const nx = x / W;
      // seamless paper, falling off a few per cent towards the lower right
      const t = clamp((nx * 0.55 + ny * 0.75) / 1.3);
      const gl = 1 - falloff * t * t * (3 - 2 * t);
      const a = alpha[i];
      const ds = shadowK * (0.11 * dA[i] + 0.12 * dB[i] + 0.14 * shadow[i] * (1 - a));
      const gsh = Math.max(0, 1 - ds);
      const dth = dither(x, y);
      let r = bgLin[0] * gl * gsh + dth, g = bgLin[1] * gl * gsh + dth, b = bgLin[2] * gl * gsh + dth;
      if (a > 0.0005) {
        const xm = x > 0 ? i - 1 : i, xp = x < W - 1 ? i + 1 : i;
        const ym = y > 0 ? i - W : i, yp = y < H - 1 ? i + W : i;
        const hx = ((Hf[xp] - Hf[xm]) * s) / (xp - xm || 1);
        const hy = ((Hf[yp] - Hf[ym]) * s) / ((yp - ym) / W || 1);
        const inv = 1 / Math.sqrt(hx * hx + hy * hy + 1);
        const Nx = -hx * inv, Ny = -hy * inv, Nz = inv;
        const sh = 1 - 0.5 * shadow[i];
        const key = lam(Nx * LIGHT[0] + Ny * LIGHT[1] + Nz * LIGHT[2]) * sh;
        const fill = lam(Nx * FILL[0] + Ny * FILL[1] + Nz * FILL[2]);
        const amb = 0.75 + 0.25 * Nz;
        let li = (KA * amb + KK * key + KF * fill) / FLAT;
        const c1 = Hb1[i] - Hf[i], c2 = Hb2[i] - Hf[i];
        const ao = 1 - clamp(c1 * 0.85, -0.06, 0.3) - clamp(c2 * 0.3, -0.04, 0.25);
        li *= ao;
        const l0 = li;
        // on dark jersey the light is graded harder, so its folds and seams stay readable
        if (depth > 1) li = Math.pow(li, depth);
        const ia = 1 / Math.max(a, 1e-4);
        let ar = Ar[i] * ia, ag = Ag[i] * ia, ab = Ab[i] * ia;
        if (wearK > 0) {
          // washed denim: the indigo wears towards the white weft on every ridge and seam
          const w = wearK * clamp((Hf[i] - Hb1[i]) * 4 + (Hf[i] - Hb2[i]) * 1.1, 0, 0.45);
          ar += (fab.weft[0] * 0.8 - ar) * w;
          ag += (fab.weft[1] * 0.8 - ag) * w;
          ab += (fab.weft[2] * 0.8 - ab) * w;
        }
        const ndh = Math.max(0, Nx * HALF[0] + Ny * HALF[1] + Nz * HALF[2]);
        let spec = fab.sheen * (sheenW[i] * ia) * (Math.pow(ndh, fab.rough) - hzF) * sh;
        // cotton jersey does not shine: its surface fibres catch the light where the cloth turns
        // away, and on a dark cloth they bloom a little on every slope towards the light
        if (fuzz > 0) spec = Math.max(0, spec) + fuzz * (1 - Nz) * (0.35 + 0.65 * key) + Math.max(bloom * (l0 - 1), -0.5 * Math.min(ar, ag, ab));
        const cr = (ar * li + spec) * gl, cg = (ag * li + spec) * gl, cb = (ab * li + spec) * gl;
        r += (cr - r) * a;
        g += (cg - g) * a;
        b += (cb - b) * a;
      }
      img[i * 3] = r;
      img[i * 3 + 1] = g;
      img[i * 3 + 2] = b;
    }
  }
  lap('light');
  // painted occlusion (neck opening, pleats), batched by blur
  const shadeGroups = new Map();
  for (const sh of scene.shades) {
    if (!(sh.amp > 0)) continue;
    const key = sh.blur.toFixed(3);
    if (!shadeGroups.has(key)) shadeGroups.set(key, { blur: sh.blur, items: [] });
    shadeGroups.get(key).items.push(sh);
  }
  for (const g of shadeGroups.values()) {
    const maxA = Math.max(...g.items.map((i) => i.amp));
    const body = g.items.map((i) => `<g opacity="${(i.amp / maxA).toFixed(4)}">${i.body}</g>`).join('');
    const L = await lowLayer(view, body, g.blur);
    const box = lowBox(L.low, L.wl, L.hl, L.f, W, H, L.f * 2);
    if (!box) continue;
    const tmp = new Float32Array(N);
    upsampleAdd(tmp, W, H, L.low, L.wl, L.hl, L.f, maxA, null, box);
    for (let y = box.y0; y < box.y1; y++) for (let x = box.x0; x < box.x1; x++) {
      const i = y * W + x;
      const f = 1 - tmp[i] * alpha[i];
      img[i * 3] *= f;
      img[i * 3 + 1] *= f;
      img[i * 3 + 2] *= f;
    }
  }
  if (pierceM) {
    for (let i = 0; i < N; i++) {
      const f = 1 - 0.34 * pierceM[i] * alpha[i];
      img[i * 3] *= f;
      img[i * 3 + 1] *= f;
      img[i * 3 + 2] *= f;
    }
  }
  // stitches: thread colour, lit by the height field already applied
  const sew = (mask, tl) => {
    for (let i = 0; i < N; i++) {
      const a = mask[i] * alpha[i];
      if (a <= 0.003) continue;
      const vary = 0.92 + 0.16 * ihash((i % W) >> 1, (i / W) >> 1, 7);
      // light on the thread: the lighting of the cloth under it (lit / albedo)
      const al = Math.max(alpha[i], 1e-4);
      const alb = (Ar[i] + Ag[i] + Ab[i]) / (3 * al);
      const lit = clamp((img[i * 3] + img[i * 3 + 1] + img[i * 3 + 2]) / (3 * Math.max(alb, 1e-4)), 0.45, 1.3) * vary;
      const k = 0.9 * a;
      img[i * 3] += (tl[0] * lit - img[i * 3]) * k;
      img[i * 3 + 1] += (tl[1] * lit - img[i * 3 + 1]) * k;
      img[i * 3 + 2] += (tl[2] * lit - img[i * 3 + 2]) * k;
    }
  };
  if (stitchM) sew(stitchM, threadLin);
  for (const w of scene.woven) sew((await rasterMask(view, w.body)).data, hexToLin(w.colour));
  if (labelM) sew(labelM, defaultStitch(hexToLin(labelHex), st.fabric));
  lap('shades');
  for (const h of scene.holes) drawHole(img, W, H, view, h, threadLin, mainLin);
  for (const b of scene.buttons) drawButton(img, W, H, view, b, btnLin, b.thread === 'cuff' ? cuffThread : btnThread, shadowK);
  lap('buttons');
  // outline: a darker tone of the cloth at about 55%, 1 px at 1600 px wide, so the shape reads
  // on small cards
  const ow = (o.outline ?? 0.55) * Math.min(1, W / 1600 + 0.25);
  if (ow > 0) {
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        const a = alpha[i];
        if (a < 0.02) continue;
        const e = a - Math.min(alpha[i - 1], alpha[i + 1], alpha[i - W], alpha[i + W]);
        if (e < 0.03) continue;
        const f = 1 - ow * 0.55 * Math.min(1, e * 1.2);
        img[i * 3] *= f;
        img[i * 3 + 1] *= f;
        img[i * 3 + 2] *= f;
      }
    }
  }
  T.total = Math.round(performance.now() - T0);
  return { img, alpha, timings: T };
}

// blurred, offset silhouette (cm) for the shadow on the paper
async function softShadow(alpha, W, H, s, sigmaCm, offCm) {
  const sp = sigmaCm * s;
  const f = Math.max(1, Math.min(8, Math.floor(sp / 2.5)));
  const wl = Math.ceil(W / f), hl = Math.ceil(H / f);
  const low = new Float32Array(wl * hl);
  for (let y = 0; y < H; y++) {
    const ro = ((y / f) | 0) * wl;
    for (let x = 0; x < W; x++) low[ro + ((x / f) | 0)] += alpha[y * W + x];
  }
  const k = 1 / (f * f);
  for (let i = 0; i < low.length; i++) low[i] *= k;
  const b = blur(low, wl, hl, sp / f);
  const out = new Float32Array(W * H);
  const ox = offCm[0] * s, oy = offCm[1] * s;
  // shift by sampling at (x - ox, y - oy)
  const sh = new Float32Array(wl * hl);
  const sx = Math.round(ox / f), sy = Math.round(oy / f);
  for (let y = 0; y < hl; y++) for (let x = 0; x < wl; x++) {
    const xx = x - sx, yy = y - sy;
    sh[y * wl + x] = xx >= 0 && yy >= 0 && xx < wl && yy < hl ? b[yy * wl + xx] : 0;
  }
  upsampleAdd(out, W, H, sh, wl, hl, f, 1, null, null);
  return out;
}

// soft horizon shadows from the height field (light towards the top left)
function horizonShadow(Hf, W, H, s, L, maxH) {
  const out = new Float32Array(W * H);
  const lxy = Math.hypot(L[0], L[1]);
  const dx = L[0] / lxy, dy = L[1] / lxy;
  const tanE = L[2] / lxy;
  const maxPx = Math.min(600, Math.ceil((maxH / tanE) * s * 1.2));
  const steps = [];
  for (let t = 1; t < maxPx; t = Math.max(t + 1, t * 1.16)) steps.push(t);
  const offs = steps.map((t) => [Math.round(dx * t), Math.round(dy * t), t / s]);
  const soft = 0.5;
  const B = 16;
  const bw = Math.ceil(W / B), bh = Math.ceil(H / B);
  const bmax = new Float32Array(bw * bh);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = ((y / B) | 0) * bw + ((x / B) | 0);
    const v = Hf[y * W + x];
    if (v > bmax[k]) bmax[k] = v;
  }
  const rb = Math.ceil(maxPx / B) + 1;
  const nmax = new Float32Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    let mx = 0;
    for (let yy = Math.max(0, by - rb); yy <= by; yy++) for (let xx = Math.max(0, bx - rb); xx <= bx; xx++) if (bmax[yy * bw + xx] > mx) mx = bmax[yy * bw + xx];
    nmax[by * bw + bx] = mx;
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const h0 = Hf[i];
      const nm = nmax[((y / B) | 0) * bw + ((x / B) | 0)];
      if (nm - h0 < 0.01) continue;
      let best = -1e9;
      for (let k = 0; k < offs.length; k++) {
        const o = offs[k];
        const xx = x + o[0], yy = y + o[1];
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) break;
        const sl = (Hf[yy * W + xx] - h0) / o[2];
        if (sl > best) best = sl;
        if (best > tanE + soft) break;
        if ((nm - h0) / o[2] < tanE - soft) break;
      }
      out[i] = smoothstep(tanE - soft, tanE + soft, best);
    }
  }
  return out;
}

// satin-stitched buttonhole (analytic): two bars of thread, a dark slit, bar tacks at the ends
function drawHole(img, W, H, view, h, thr, cloth) {
  const s = view.s;
  const cx = (h.x - view.ox) * s, cy = (h.y - view.oy) * s;
  const L = h.len * s, bw = 0.115 * s, slit = 0.028 * s, tack = 0.09 * s;
  const half = L / 2, hw = bw + slit / 2;
  const ca = Math.cos(h.ang), sa = Math.sin(h.ang);
  const R = half + 2;
  const x0 = Math.max(0, Math.floor(cx - R)), x1 = Math.min(W - 1, Math.ceil(cx + R));
  const y0 = Math.max(0, Math.floor(cy - R)), y1 = Math.min(H - 1, Math.ceil(cy + R));
  const pitch = 0.032 * s; // satin stitch spacing
  const SS = 3;
  const lx = LIGHT[0] * ca + LIGHT[1] * sa, ly = -LIGHT[0] * sa + LIGHT[1] * ca;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    let ar = 0, ag = 0, ab = 0, cov = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const px = x + (sx + 0.5) / SS - cx, py = y + (sy + 0.5) / SS - cy;
      const u = px * ca + py * sa, v = -px * sa + py * ca; // u along the slit
      const au = Math.abs(u), av = Math.abs(v);
      if (au > half || av > hw) continue;
      let c;
      if (au > half - tack) {
        // bar tack: stitches along the slit direction
        const ph = (v / (pitch * 0.9)) % 1;
        const rib = 0.75 + 0.25 * Math.sin(Math.PI * Math.abs(ph));
        const prof = Math.sqrt(Math.max(0, 1 - Math.pow((au - (half - tack / 2)) / (tack / 2), 2)));
        c = (0.78 + 0.18 * prof) * rib * (1 + 0.12 * Math.sign(u) * lx);
      } else if (av < slit / 2) {
        c = -1; // slit
      } else {
        const acr = (av - slit / 2) / bw; // 0 at the slit, 1 at the outer edge
        const prof = Math.sqrt(Math.max(0, 1 - Math.pow(acr * 2 - 1, 2)));
        const ph = ((u / pitch) % 1 + 1) % 1;
        const rib = 0.8 + 0.2 * Math.sin(Math.PI * ph);
        const side = Math.sign(v) * ly * (acr * 2 - 1);
        c = (0.72 + 0.24 * prof) * rib * (1 + 0.18 * side);
      }
      if (c < 0) {
        ar += cloth[0] * 0.12; ag += cloth[1] * 0.12; ab += cloth[2] * 0.12;
      } else {
        ar += thr[0] * c; ag += thr[1] * c; ab += thr[2] * c;
      }
      cov++;
    }
    if (!cov) continue;
    const n = SS * SS, a = cov / n;
    const i = (y * W + x) * 3;
    img[i] = img[i] * (1 - a) + ar / n;
    img[i + 1] = img[i + 1] * (1 - a) + ag / n;
    img[i + 2] = img[i + 2] * (1 - a) + ab / n;
  }
}

// analytic 4-hole button: rounded rim, shallow dish, holes on a square a third of the radius
// out, sewn with a thread cross; soft cast shadow on the cloth
function drawButton(img, W, H, view, b, col, thr, shadowK) {
  const s = view.s;
  const cx = (b.x - view.ox) * s, cy = (b.y - view.oy) * s, R = b.r * s;
  if (cx + R < -8 || cy + R < -8 || cx - R > W + 8 || cy - R > H + 8) return;
  // cast shadow
  const lift = b.lift * s;
  const scx = cx + 0.55 * lift, scy = cy + 0.38 * lift;
  const pen = Math.max(1.2, 0.12 * s + 0.25 * lift);
  const pad = Math.ceil(R + lift + 3 * pen);
  const x0 = Math.max(0, Math.floor(cx - pad)), x1 = Math.min(W - 1, Math.ceil(cx + pad));
  const y0 = Math.max(0, Math.floor(cy - pad)), y1 = Math.min(H - 1, Math.ceil(cy + pad));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const d = Math.hypot(x + 0.5 - scx, y + 0.5 - scy) - R * 0.98;
    const k = 1 - smoothstep(-pen, pen * 1.8, d);
    const d2 = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) - R;
    const ring = d2 > 0 ? Math.exp(-Math.pow(d2 / Math.max(0.8, 0.045 * s), 2)) * 0.22 : 0;
    const f = 1 - Math.min(0.6, (0.34 * k + ring) * Math.min(1.3, shadowK));
    const i = (y * W + x) * 3;
    img[i] *= f; img[i + 1] *= f; img[i + 2] *= f;
  }
  const ca = Math.cos(b.ang), sa = Math.sin(b.ang);
  const hD = 1 / 3, hR = 0.115, rimIn = 0.74, thrW = 0.105;
  const lim = hD * Math.SQRT2 + hR * 0.2;
  const SS = R < 12 ? 4 : R < 30 ? 3 : 2;
  const Lx = LIGHT[0], Ly = LIGHT[1], Lz = LIGHT[2];
  const xb0 = Math.max(0, Math.floor(cx - R - 1)), xb1 = Math.min(W - 1, Math.ceil(cx + R + 1));
  const yb0 = Math.max(0, Math.floor(cy - R - 1)), yb1 = Math.min(H - 1, Math.ceil(cy + R + 1));
  const lumB = lum(col);
  for (let y = yb0; y <= yb1; y++) for (let x = xb0; x <= xb1; x++) {
    let ar = 0, ag = 0, ab = 0, cov = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const px = (x + (sx + 0.5) / SS - cx) / R, py = (y + (sy + 0.5) / SS - cy) / R;
      const r = Math.hypot(px, py);
      if (r > 1) continue;
      const qx = px * ca + py * sa, qy = -px * sa + py * ca;
      // surface slope: rounded rim, dished centre, bevelled edge
      let dhdr;
      if (r > rimIn) {
        const t = (r - (rimIn + 1) / 2) / ((1 - rimIn) / 2);
        dhdr = -t * 1.1;
      } else dhdr = 0.28 * (r / rimIn);
      let nx = r > 1e-4 ? (-px / r) * dhdr * 0.6 : 0, ny = r > 1e-4 ? (-py / r) * dhdr * 0.6 : 0, nz = 1;
      if (r > 0.94) {
        const e = (r - 0.94) / 0.06;
        nx += (px / r) * e * 1.5;
        ny += (py / r) * e * 1.5;
      }
      const nl = Math.hypot(nx, ny, nz);
      nx /= nl; ny /= nl; nz /= nl;
      let cr = col[0], cg = col[1], cb = col[2];
      let gloss = 1, occl = 1;
      // the four holes
      let inHole = false, holeEdge = 0;
      for (let k = 0; k < 4; k++) {
        const hx = k & 1 ? hD : -hD, hy = k & 2 ? hD : -hD;
        const d = Math.hypot(qx - hx, qy - hy);
        if (d < hR) inHole = true;
        else if (d < hR * 1.6) holeEdge = Math.max(holeEdge, 1 - (d - hR) / (hR * 0.6));
      }
      // thread cross through the holes
      const t1 = Math.abs((qx - qy) / Math.SQRT2), t2 = Math.abs((qx + qy) / Math.SQRT2);
      const a1 = (qx + qy) / Math.SQRT2, a2 = (qx - qy) / Math.SQRT2;
      let on = 0, acr = 0, alg = 0;
      if (t2 < thrW && Math.abs(a2) < lim) { on = 2; acr = t2 / thrW; alg = a2; }
      if (t1 < thrW && Math.abs(a1) < lim) { on = 1; acr = t1 / thrW; alg = a1; }
      if (on) {
        const strands = 0.5 + 0.5 * Math.sin((alg * 70 + acr * 5) * (on === 1 ? 1 : -1));
        const prof = Math.sqrt(Math.max(0, 1 - acr * acr));
        const sideLight = (on === 1 ? (Lx + Ly) : (Lx - Ly)) * 0.5 * Math.sign((on === 1 ? qx - qy : qx + qy) || 1);
        const sh = (0.62 + 0.3 * prof + 0.12 * strands * prof - 0.18 * sideLight) * (on === 2 ? 0.9 : 1);
        cr = thr[0] * sh; cg = thr[1] * sh; cb = thr[2] * sh;
        gloss = 0.15;
        nx = 0; ny = 0; nz = 1;
      } else if (inHole) {
        cr *= 0.16; cg *= 0.16; cb *= 0.16;
        gloss = 0;
      } else if (holeEdge > 0) {
        occl = 1 - 0.25 * holeEdge;
      }
      if (!on && r < rimIn) occl *= 0.93 + 0.07 * (r / rimIn);
      const ndl = nx * Lx + ny * Ly + nz * Lz;
      const fil = Math.max(0, nx * FILL[0] + ny * FILL[1] + nz * FILL[2]);
      const dif = (0.28 + 0.95 * Math.max(0, ndl) + 0.3 * fil) / (0.28 + 0.95 * Lz + 0.3 * FILL[2]);
      const ndh = Math.max(0, nx * HALF[0] + ny * HALF[1] + nz * HALF[2]);
      const spec = gloss * (0.35 * Math.pow(ndh, 70) + 0.05 * Math.pow(ndh, 8)) * (0.6 + 0.4 * (1 - lumB));
      ar += cr * dif * occl + spec;
      ag += cg * dif * occl + spec;
      ab += cb * dif * occl + spec;
      cov++;
    }
    if (!cov) continue;
    const n = SS * SS, a = cov / n;
    const i = (y * W + x) * 3;
    img[i] = img[i] * (1 - a) + ar / n;
    img[i + 1] = img[i + 1] * (1 - a) + ag / n;
    img[i + 2] = img[i + 2] * (1 - a) + ab / n;
  }
}

// linear float RGB -> 8-bit sRGB with a soft highlight shoulder and a 3% black lift
export function toSRGB8(img, W, H, { lift = 0.003 } = {}) {
  const out = Buffer.alloc(W * H * 3);
  for (let i = 0; i < W * H * 3; i++) {
    let c = img[i];
    if (c > 0.86) c = 0.86 + 0.14 * Math.tanh((c - 0.86) / 0.14);
    c = lift + c * (1 - lift);
    out[i] = Math.round(encode8(c));
  }
  return out;
}
