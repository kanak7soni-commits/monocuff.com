// Procedural woven cloth. Coordinates are in millimetres on the cloth: u runs across the
// warp (weft direction), v runs along the warp. The shader is scale aware: given the pixel
// footprint it blends from yarn-level detail (close-ups, swatches) to a correctly averaged
// colour with heather/slub/streak variation (whole-garment views), so the perceived colour
// always equals the configured hex.

import { ihash1, vnoise1, fbm, gnoise, hexToLin, smoothstep, clamp, lum } from './util.mjs';
import { KNITS, createKnit } from './knit.mjs';

export const FABRICS = {
  oxford: {
    label: 'Oxford',
    pu: 0.62, pv: 0.42, pairs: true, weave: 'plain',
    ww: 0.94, wf: 0.92,
    weft: '#F4F3EF', yarnDyed: true,
    warpTone: 0.035, warpBand: 0.018, weftTone: 0.008, weftBand: 0.003,
    heather: 0.42, twill: 0,
    slub: 0.14, slubThresh: 0.6, slubLen: 5,
    mottle: 0.014, mottleScale: 12,
    kAcross: 0.42, kAlong: 0.4, fib: 0.12, fibSpacing: 0.05, twist: 0.42,
    wander: 0.04,
    sheen: 0.02, rough: 9,
    gapDark: 0.42,
  },
  poplin: {
    label: 'Poplin',
    pu: 0.17, pv: 0.27, pairs: false, weave: 'plain',
    ww: 0.98, wf: 0.74,
    weft: null, yarnDyed: false,
    warpTone: 0.012, warpBand: 0.007, weftTone: 0.008, weftBand: 0.004,
    heather: 0.03, twill: 0,
    slub: 0.0, slubThresh: 0.9, slubLen: 3,
    mottle: 0.006, mottleScale: 14,
    kAcross: 0.3, kAlong: 0.42, fib: 0.08, fibSpacing: 0.03, twist: 0.5,
    wander: 0.02,
    sheen: 0.085, rough: 7,
    gapDark: 0.55,
  },
  linen: {
    label: 'Cotton-linen',
    pu: 0.52, pv: 0.55, pairs: false, weave: 'plain',
    ww: 0.8, wf: 0.82,
    weft: null, yarnDyed: false,
    warpTone: 0.06, warpBand: 0.025, weftTone: 0.04, weftBand: 0.012,
    heather: 0.1, twill: 0,
    slub: 0.62, slubThresh: 0.5, slubLen: 7,
    mottle: 0.03, mottleScale: 16,
    kAcross: 0.5, kAlong: 0.38, fib: 0.2, fibSpacing: 0.06, twist: 0.25,
    wander: 0.13,
    sheen: 0.03, rough: 5,
    gapDark: 0.35,
  },
  denim: {
    label: 'Denim',
    pu: 0.3, pv: 0.36, pairs: false, weave: 'twill31',
    ww: 0.96, wf: 0.9,
    weft: '#E6E0D2', yarnDyed: true,
    warpTone: 0.12, warpBand: 0.09, weftTone: 0.012, weftBand: 0.005,
    heather: 0.3, twill: 0.2, minWarp: 0.3,
    slub: 0.26, slubThresh: 0.55, slubLen: 8,
    mottle: 0.045, mottleScale: 22,
    kAcross: 0.42, kAlong: 0.45, fib: 0.16, fibSpacing: 0.045, twist: 0.35,
    wander: 0.05,
    sheen: 0.03, rough: 6,
    gapDark: 0.4,
  },
  chambray: {
    label: 'Chambray',
    pu: 0.25, pv: 0.28, pairs: false, weave: 'plain',
    ww: 0.9, wf: 0.86,
    weft: '#F1F0EB', yarnDyed: true,
    warpTone: 0.06, warpBand: 0.035, weftTone: 0.012, weftBand: 0.005,
    heather: 0.5, twill: 0,
    slub: 0.32, slubThresh: 0.55, slubLen: 5,
    mottle: 0.03, mottleScale: 9,
    kAcross: 0.38, kAlong: 0.38, fib: 0.14, fibSpacing: 0.05, twist: 0.4,
    wander: 0.06,
    sheen: 0.022, rough: 8,
    gapDark: 0.4,
  },
};
FABRICS['cotton-linen'] = FABRICS.linen;

function patternOf(weave) {
  if (weave === 'twill31') return (i, j) => (((i + j) % 4) + 4) % 4 !== 0; // warp over 3, under 1; diagonal rises to the right
  return (i, j) => ((i + j) & 1) === 0;
}

// Base weave evaluation, no colour. Returns code in R: 0 gap, 1 warp, 2 weft; R.shade; R.idx (yarn index)
function makeWeave(F, seed) {
  const pat = patternOf(F.weave);
  const cosT = Math.cos(F.twist), sinT = Math.sin(F.twist);
  const runMax = F.weave === 'twill31' ? 4 : 2;
  const sW = seed ^ 0x1234, sF = seed ^ 0x5678;
  function slubW(i, along) {
    if (F.slub <= 0) return 0;
    const n = vnoise1(along / F.slubLen + i * 7.31, sW + 3) * 0.5 + 0.5;
    return F.slub * Math.max(0, n - F.slubThresh) / (1 - F.slubThresh);
  }
  function slubF(j, along) {
    if (F.slub <= 0) return 0;
    const n = vnoise1(along / F.slubLen + j * 5.17, sF + 3) * 0.5 + 0.5;
    return F.slub * 1.2 * Math.max(0, n - F.slubThresh) / (1 - F.slubThresh);
  }
  const R = { code: 0, shade: 1, idx: 0, along: 0 };
  function evalAt(u, v, lu, lv, fibFade) {
    // yarn wander (irregular spacing)
    let uu = u / F.pu, vv = v / F.pv;
    if (F.wander > 0) {
      uu += F.wander * vnoise1(v / 2.3 + Math.floor(uu) * 0.37, sW);
      vv += F.wander * vnoise1(u / 2.1 + Math.floor(vv) * 0.41, sF);
    }
    const i = Math.floor(uu), j = Math.floor(vv);
    const a = uu - i, b = vv - j;
    const warpTop = pat(i, j);
    const ww = Math.min(1.12, F.ww * (1 + slubW(i, v)));
    const wf = Math.min(1.12, F.wf * (1 + slubF(j, u)));
    const ca = (a - 0.5) / (ww * 0.5);
    const cb = (b - 0.5) / (wf * 0.5);
    const inWarp = ca > -1 && ca < 1;
    const inWeft = cb > -1 && cb < 1;
    let code;
    if (warpTop) code = inWarp ? 1 : inWeft ? 2 : 0;
    else code = inWeft ? 2 : inWarp ? 1 : 0;
    if (code === 0) {
      R.code = 0;
      R.shade = F.gapDark;
      R.idx = i;
      return R;
    }
    let across, t, idx, nAcrossU, nAcrossV, nAlongU, nAlongV, q;
    if (code === 1) {
      // warp visible: float run along j
      idx = i;
      let c = ca;
      if (F.pairs) {
        // two sub-yarns acting as one
        c = c < 0 ? (c + 0.5) * 2 : (c - 0.5) * 2;
      }
      across = c;
      if (warpTop) {
        let j0 = j, j1 = j;
        for (let k = 0; k < runMax && pat(i, j0 - 1); k++) j0--;
        for (let k = 0; k < runMax && pat(i, j1 + 1); k++) j1++;
        t = (vv - j0) / (j1 - j0 + 1);
      } else {
        t = 0.5; // seen beside a weft float: in a valley
      }
      nAcrossU = 1; nAcrossV = 0; nAlongU = 0; nAlongV = 1;
      q = (u * cosT - v * sinT) / F.fibSpacing;
    } else {
      idx = j;
      across = cb;
      if (!warpTop) {
        let i0 = i, i1 = i;
        for (let k = 0; k < runMax && !pat(i0 - 1, j); k++) i0--;
        for (let k = 0; k < runMax && !pat(i1 + 1, j); k++) i1++;
        t = (uu - i0) / (i1 - i0 + 1);
      } else {
        t = 0.5;
      }
      nAcrossU = 0; nAcrossV = 1; nAlongU = 1; nAlongV = 0;
      q = (v * cosT - u * sinT) / F.fibSpacing;
    }
    // floats are rice shaped: the yarn narrows where it dives under its neighbour
    const tc = clamp(t, 0, 1);
    const taper = 0.8 + 0.2 * Math.sin(Math.PI * tc);
    if (Math.abs(across) > taper) {
      R.code = 0;
      R.shade = F.gapDark * (1.05 - 0.25 * (Math.abs(across) - taper) / (1 - taper + 1e-6));
      R.idx = idx;
      return R;
    }
    across /= taper;
    const prof = Math.sqrt(Math.max(0, 1 - across * across));
    const dip = Math.sin(Math.PI * tc);
    // normal tilt in cloth plane
    const tA = across * F.kAcross; // positive across -> faces +axis
    const tL = -Math.cos(Math.PI * t) * F.kAlong;
    const nu = tA * nAcrossU + tL * nAlongU;
    const nv = tA * nAcrossV + tL * nAlongV;
    let sh = 1 - (nu * lu + nv * lv); // light vector points TO the light; tilt toward light brightens
    sh *= 0.62 + 0.38 * prof * (0.55 + 0.45 * dip);
    if (code === 2 && warpTop) sh *= 0.8;
    if (code === 1 && !warpTop) sh *= 0.8;
    if (fibFade > 0) sh *= 1 + F.fib * 1.6 * fibFade * (0.65 * vnoise1(q, seed + idx * 3 + code) + 0.35 * vnoise1(q * 2.7 + across * 3, seed + idx * 5 + code));
    R.code = code;
    R.shade = sh;
    R.idx = idx;
    return R;
  }
  return { evalAt, slubW, slubF };
}

// calibration cache per fabric kind
const CAL = new Map();
function calibrate(kind, F) {
  if (CAL.has(kind)) return CAL.get(kind);
  const W = makeWeave(F, 777);
  let A = 0, B = 0, G = 0, n = 0;
  const lu = -0.55, lv = -0.62;
  const N = 220;
  const span = 12; // mm
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = ((x + 0.5) / N) * span + 3.1, v = ((y + 0.37) / N) * span + 1.7;
      const r = W.evalAt(u, v, lu, lv, 0);
      if (r.code === 1) A += r.shade;
      else if (r.code === 2) B += r.shade;
      else G += r.shade;
      n++;
    }
  }
  const out = { A: A / n, B: B / n, G: G / n };
  CAL.set(kind, out);
  return out;
}

// Stripe helpers (mm). Stripe occupies [0,width) of every spacing (period).
function stripeInt(x, w, P) {
  const k = Math.floor(x / P);
  return k * w + Math.min(x - k * P, w);
}
function stripeCov(x, halfw, w, P) {
  if (halfw < 1e-4) {
    const m = x - Math.floor(x / P) * P;
    return m < w ? 1 : 0;
  }
  return (stripeInt(x + halfw, w, P) - stripeInt(x - halfw, w, P)) / (2 * halfw);
}

// Solve yarn colours so that the average of the woven face equals the target colour. The weft
// starts as its own colour (white for yarn-dyed cloth); if the target is too dark for that, the
// weft is tinted towards the target only as far as needed to keep the warp at least minWarp of
// the target (so a dark indigo stays indigo, a stripe stays its colour).
function solveYarns(target, weftBase, A2, B2, minWarp = 0.4) {
  const at = (t) => {
    const weft = weftBase.map((w, c) => target[c] + (w - target[c]) * t);
    const warp = target.map((x, c) => (x - B2 * weft[c]) / A2);
    return { warp, weft };
  };
  const ok = (r) => r.warp.every((w, c) => w >= minWarp * target[c] - 1e-7);
  let lo = 0, hi = 1;
  if (ok(at(1))) lo = 1;
  else for (let k = 0; k < 32; k++) {
    const m = (lo + hi) / 2;
    if (ok(at(m))) lo = m;
    else hi = m;
  }
  const r = at(lo);
  for (let c = 0; c < 3; c++) {
    if (r.warp[c] > 1) {
      r.warp[c] = 1;
      r.weft[c] = Math.min(1, (target[c] - A2) / B2);
    }
  }
  return r;
}

/**
 * createFabric({ kind, colour, stripe: {colour, width, spacing} | null, seed })
 * returns { sample(u, v, f, dux, dvx, duy, dvy, lu, lv, out), sheen, rough, kind, mean }
 * out: [r, g, b, shade] linear albedo and micro shading (already folded into rgb).
 * A knitted kind (jersey and a T-shirt's trims) comes from knit.mjs; weight is its g per m2.
 */
export function createFabric({ kind, colour, stripe = null, seed = 1, weight }) {
  if (KNITS[kind]) return createKnit({ kind, colour, stripe, seed, weight });
  const F0 = FABRICS[kind];
  if (!F0) throw new Error(`Unknown fabric "${kind}"`);
  const F = { ...F0 };
  const target = hexToLin(colour);
  const L = lum(target);
  // light wash denim: more weft and more streak
  if (kind === 'denim' && L > 0.12) {
    F.warpTone *= 1.25;
    F.mottle *= 1.4;
  }
  const cal = calibrate(kind === 'cotton-linen' ? 'linen' : kind, F0);
  const gapMix = 0.5 * F.gapDark; // gaps show a dark mix of both yarns
  const A2 = cal.A + gapMix * cal.G, B2 = cal.B + gapMix * cal.G;
  let weftBase;
  if (F.yarnDyed) {
    weftBase = hexToLin(F.weft);
    // a white or near-white shirt is woven white on white
    if (L > 0.78) weftBase = [target[0] * 1.01, target[1] * 1.01, target[2] * 1.01];
  } else {
    // piece dyed: weft a hair lighter than warp
    weftBase = [target[0] * 1.03, target[1] * 1.03, target[2] * 1.03];
  }
  const ground = solveYarns(target, weftBase, A2, B2, F.minWarp ?? 0.4);
  const kMic = 1; // calibration already includes the micro shading mean
  let stripeY = null, sw = 0, sp = 0;
  if (stripe) {
    const st = hexToLin(stripe.colour);
    stripeY = solveYarns(st, ground.weft, A2, B2, 0.45);
    sw = stripe.width;
    sp = stripe.spacing;
  }
  const weftC = ground.weft;
  const W = makeWeave(F, seed);
  // yarn detail fades in once the finest yarn spans about 1.5 px
  const minP = Math.min(F.pu, F.pv) * (F.pairs ? 0.5 : 1);
  const sTone = seed ^ 0xabc, sW = seed ^ 0x1357, sF = seed ^ 0x2468, sH = seed ^ 0x9bd;
  const pu = F.pu, pv = F.pv;
  // band-limited noise: features smaller than the pixel footprint are averaged away
  const bl1 = (x, scale, f, s0) => {
    const sc = Math.max(scale, f * 2);
    return vnoise1(x / sc, s0) * Math.sqrt(scale / sc);
  };
  const bl2 = (x, y, sx, sy, f, s0) => {
    const ax = Math.max(sx, f * 2), ay = Math.max(sy, f * 2);
    return gnoise(x / ax, y / ay, s0) * Math.sqrt((sx * sy) / (ax * ay));
  };
  // twill lines: perpendicular spacing of the diagonal (mm)
  const twP = F.weave === 'twill31' ? (4 * pu * pv) / Math.hypot(pu, pv) : 0;

  function yarnToneWarp(i, v) {
    return F.warpTone * (ihash1(i, sTone) * 2 - 1) * 1.2 + F.warpBand * vnoise1(i / 6 + 0.5, sW + 2) + 0.5 * F.warpTone * vnoise1(v / 23 + i * 0.13, sTone + i * 7);
  }
  function yarnToneWeft(j, u) {
    return F.weftTone * (ihash1(j, sTone + 99) * 2 - 1) * 1.2 + F.weftBand * vnoise1(j / 6 + 0.5, sF + 2) + 0.5 * F.weftTone * vnoise1(u / 19 + j * 0.11, sTone + 5 + j * 3);
  }

  function sample(u, v, f, dux, dvx, duy, dvy, lu, lv, out) {
    // ---------- macro terms (band limited, so the averaged colour stays the target)
    const mott = 1 + F.mottle * fbm(u / F.mottleScale, v / F.mottleScale, seed + 11, 3);
    const fade = smoothstep(1.5, 3.0, minP / f);
    let wt = 0, ft = 0, dl = 0;
    if (fade < 0.999) {
      // macro terms (band limited, so the averaged colour stays the target); once the yarns
      // themselves are drawn they carry this variation
      const along = 0.6 + 0.4 * vnoise1(v / 45 + u * 0.011, sW + 1);
      wt = F.warpTone * bl1(u + 0.4 * vnoise1(v / 50, sW + 9), pu * 1.1, f, sW) * along + F.warpBand * bl1(u, pu * 6, f, sW + 2) * (0.55 + 0.45 * vnoise1(v / 80 + u * 0.003, sW + 3));
      ft = F.weftTone * bl1(v + 0.4 * vnoise1(u / 50, sF + 9), pv * 1.1, f, sF) * (0.6 + 0.4 * vnoise1(u / 40 + v * 0.01, sF + 1)) + F.weftBand * bl1(v, pv * 6, f, sF + 2);
      dl = F.heather * bl2(u, v, pu * 0.9, pv * 0.9, f, sH);
      if (F.slub > 0) {
        const n1 = bl2(u, v, pu * 0.9, F.slubLen, f, sW + 17), n2 = bl2(u, v, F.slubLen, pv * 0.9, f, sF + 17);
        const th = (F.slubThresh - 0.5) * 0.8;
        dl += F.slub * (Math.max(0, n1 - th) - Math.max(0, n2 - th)) * 1.4;
      }
      if (twP > 0) {
        const per = twP / f;
        const att = smoothstep(2.2, 4.5, per);
        if (att > 0) dl += F.twill * att * Math.cos((2 * Math.PI * (u / pu + v / pv)) / 4);
      }
    }
    // stripe coverage (filtered across the footprint)
    let sc = 0;
    if (stripeY) {
      const halfw = 0.5 * Math.max(Math.abs(dux) + Math.abs(duy), 1e-4) * 0.85;
      sc = stripeCov(u, halfw, sw, sp);
    }
    let r, g, b;
    {
      const kw = A2 * (1 + dl), kf = B2 - A2 * dl;
      let wr = ground.warp[0], wg = ground.warp[1], wb = ground.warp[2];
      if (stripeY && sc > 0) {
        wr += (stripeY.warp[0] - wr) * sc;
        wg += (stripeY.warp[1] - wg) * sc;
        wb += (stripeY.warp[2] - wb) * sc;
      }
      let fr0 = weftC[0], fg0 = weftC[1], fb0 = weftC[2];
      if (stripeY && sc > 0) {
        fr0 += (stripeY.weft[0] - fr0) * sc;
        fg0 += (stripeY.weft[1] - fg0) * sc;
        fb0 += (stripeY.weft[2] - fb0) * sc;
      }
      const tw = 1 + wt, tf = 1 + ft;
      r = (kw * wr * tw + kf * fr0 * tf) * mott;
      g = (kw * wg * tw + kf * fg0 * tf) * mott;
      b = (kw * wb * tw + kf * fb0 * tf) * mott;
    }
    if (fade > 0.002) {
      // yarn-level detail, supersampled while it fades in
      // two diagonal samples while the yarns are small on screen, one once they are large
      const ns = fade < 0.999 || f > minP * 0.3 ? 2 : 1;
      const fibFade = smoothstep(1.4, 3.2, F.fibSpacing / f);
      let dr = 0, dg = 0, db = 0;
      for (let sy = 0; sy < 1; sy++) {
        for (let sx = 0; sx < ns; sx++) {
          const ox = ns === 1 ? 0 : sx ? 0.25 : -0.25, oy = ns === 1 ? 0 : sx ? 0.25 : -0.25;
          const uu = u + dux * ox + duy * oy, vv = v + dvx * ox + dvy * oy;
          const res = W.evalAt(uu, vv, lu, lv, fibFade);
          let cr, cg, cb;
          if (res.code === 1) {
            const ii = res.idx;
            let wr = ground.warp[0], wg = ground.warp[1], wb = ground.warp[2];
            if (stripeY) {
              const ucent = (ii + 0.5) * pu;
              const inS = ucent - Math.floor(ucent / sp) * sp < sw;
              if (inS) { wr = stripeY.warp[0]; wg = stripeY.warp[1]; wb = stripeY.warp[2]; }
            }
            const t = 1 + yarnToneWarp(ii, vv);
            cr = wr * t; cg = wg * t; cb = wb * t;
          } else if (res.code === 2) {
            const t = 1 + yarnToneWeft(res.idx, uu);
            let fr0 = weftC[0], fg0 = weftC[1], fb0 = weftC[2];
            if (stripeY && uu - Math.floor(uu / sp) * sp < sw) { fr0 = stripeY.weft[0]; fg0 = stripeY.weft[1]; fb0 = stripeY.weft[2]; }
            cr = fr0 * t; cg = fg0 * t; cb = fb0 * t;
          } else {
            let wr = ground.warp[0], wg = ground.warp[1], wb = ground.warp[2];
            if (stripeY && sc > 0.5) { wr = stripeY.warp[0]; wg = stripeY.warp[1]; wb = stripeY.warp[2]; }
            cr = 0.5 * (wr + weftC[0]); cg = 0.5 * (wg + weftC[1]); cb = 0.5 * (wb + weftC[2]);
          }
          dr += cr * res.shade;
          dg += cg * res.shade;
          db += cb * res.shade;
        }
      }
      const inv = (mott * kMic) / ns;
      dr *= inv; dg *= inv; db *= inv;
      // a lens and soft light keep yarns gentle until they are large on screen
      const kd = fade * (0.3 + 0.7 * smoothstep(4, 12, minP / f));
      r += (dr - r) * kd;
      g += (dg - g) * kd;
      b += (db - b) * kd;
    }
    out[0] = r;
    out[1] = g;
    out[2] = b;
    return out;
  }
  return {
    kind,
    sample,
    sheen: F.sheen,
    rough: F.rough,
    mean: target,
    warp: ground.warp,
    weft: weftC,
    label: F.label,
  };
}
