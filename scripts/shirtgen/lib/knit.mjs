// Procedural knitted cloth and the trims of a T-shirt. Coordinates are in millimetres on the
// cloth, as in fabric.mjs: u runs across the wales (the columns of stitches), v down them, so a
// yarn-dyed stripe, which is knitted a course at a time, changes with v. Like the woven cloths
// it is scale aware: whole-garment views get the averaged colour with a little yarn variation,
// close-ups and swatches resolve the stitches, and the average always equals the colour's hex.

import { ihash1, vnoise1, fbm, gnoise, hexToLin, smoothstep, clamp, lum } from './util.mjs';

export const KNITS = {
  // single jersey from the right side: wales of small V-shaped stitches
  jersey: {
    label: 'Cotton jersey', stitch: 'face',
    pw: 0.76, pc: 0.54, rise: 1.45,
    waleTone: 0.012, courseTone: 0.007, heather: 0.05, mottle: 0.007, mottleScale: 15,
    yarnTone: 0.05, fibre: 0.16, wander: 0.05,
  },
  // the same cloth from the wrong side (seen inside the neck): rows of small half-moon loops
  'jersey-back': {
    label: 'Cotton jersey, wrong side', stitch: 'loops',
    pw: 0.74, pc: 0.52, rise: 0,
    waleTone: 0.006, courseTone: 0.014, heather: 0.06, mottle: 0.007, mottleScale: 15,
    yarnTone: 0.05, fibre: 0.12, wander: 0.05,
  },
  // 1 x 1 rib: raised wales of stitches with a furrow between them
  rib: {
    label: 'Rib', stitch: 'rib',
    pw: 1.5, pc: 0.55, rise: 1.2,
    waleTone: 0.012, courseTone: 0.004, heather: 0.04, mottle: 0.006, mottleScale: 12,
    yarnTone: 0.04, fibre: 0.12, wander: 0.025,
  },
  // the back neck tape: a narrow cotton herringbone, u along the tape
  tape: {
    label: 'Herringbone tape', stitch: 'herringbone',
    pw: 0.95, pc: 3.5, rise: 0,
    waleTone: 0.01, courseTone: 0, heather: 0.03, mottle: 0.004, mottleScale: 9,
    yarnTone: 0.03, fibre: 0.08, wander: 0.02,
  },
  // the woven neck label: a close satin, plain
  label: {
    label: 'Woven label', stitch: 'satin',
    pw: 0.8, pc: 0.62, rise: 0,
    waleTone: 0.004, courseTone: 0.012, heather: 0.02, mottle: 0.004, mottleScale: 9,
    yarnTone: 0.03, fibre: 0.05, wander: 0,
  },
};

const TAU = Math.PI * 2;

// One point of the knitted surface: R.shade (light on the yarn, before calibration) and R.course
// (which row of stitches it belongs to, for stripes). lu, lv point to the light on the cloth.
function makeStitch(F, seed) {
  const { pw, pc, rise } = F;
  const sW = seed ^ 0x1f3d, sC = seed ^ 0x2b71;
  const R = { shade: 1, course: 0, wale: 0 };
  // a V stitch: its two legs rise from the middle of the wale (m = 0) to its edges (m = 1), and
  // consecutive legs lie on each other like tiles, so q counts the courses along the wale
  const eu0 = (2 * rise) / pw, ev0 = 1 / pc, en = Math.hypot(eu0, ev0) || 1;
  const eu = eu0 / en, ev = ev0 / en; // unit vector across a leg, on the right-hand side
  function leg(side, m, y, lu, lv, fibre) {
    const q = y + rise * m;
    const j = Math.floor(q), c = 2 * (q - j) - 1; // c: -1 to 1 across the leg
    // the leg is roundest half way up and dives under its neighbours at both ends, like a grain
    // of rice; between two wales lies a furrow
    const belly = Math.sin(Math.PI * (0.1 + 0.78 * m));
    const w = c / (0.74 + 0.24 * belly);
    const prof = w * w < 1 ? Math.sqrt(1 - w * w) : 0;
    let sh = 1 + 0.6 * clamp(w, -1, 1) * (side * eu * lu + ev * lv) - 0.36 * Math.cos(Math.PI * (0.06 + 0.88 * m)) * (side * ev * lu - eu * lv);
    sh *= 0.5 + 0.5 * prof * (0.42 + 0.58 * belly);
    sh *= 1 - 0.42 * smoothstep(0.74, 1, m) - 0.08 * (1 - smoothstep(0, 0.16, m));
    if (fibre > 0) sh *= 1 + F.fibre * fibre * (vnoise1(c * 4.1 + m * 2.3 + j * 9.7, seed + side) + 0.5 * vnoise1(m * 11 + c * 7 + j * 5.3, seed + 7));
    R.course = j;
    return sh;
  }
  function evalAt(u, v, lu, lv, fibre) {
    let x = u / pw, y = v / pc;
    if (F.wander > 0) {
      // the wales and courses of a soft cloth are never quite straight; the small wales of the
      // jersey stray one by one, wider ones only together, or cracks would show between them
      if (F.stitch === 'face' || F.stitch === 'loops') x += F.wander * vnoise1(v / 2.9 + Math.floor(x) * 0.71, sW);
      x += F.wander * 1.2 * gnoise(u / 5, v / 4, sW + 1);
      y += F.wander * 2.6 * gnoise(u / 4, v / 5, sC);
    }
    const i = Math.floor(x), a = 2 * (x - i) - 1; // a: -1 to 1 across the wale
    const side = a < 0 ? -1 : 1, m = Math.abs(a);
    R.wale = i;
    if (F.stitch === 'face') {
      R.shade = leg(side, m, y, lu, lv, fibre);
    } else if (F.stitch === 'rib') {
      // the raised wale takes two thirds of the pitch; the furrow lies in its shade
      const k = m / 0.68;
      const round = Math.sin(Math.PI * Math.min(1, m)) * side;
      let sh = 1 + 0.46 * round * lu;
      sh *= 0.62 + 0.38 * smoothstep(1.02, 0.6, m);
      if (k < 1) sh *= 0.8 + 0.2 * leg(side, k, y, lu, lv, fibre) * 1.35;
      R.course = Math.floor(y);
      R.shade = sh;
    } else if (F.stitch === 'loops') {
      // the wrong side: each course is a row of arcs, up and down by turns
      const s = Math.sin(TAU * x);
      const q = y + 0.3 * s;
      const j = Math.floor(q), c = 2 * (q - j) - 1;
      const slope = 0.3 * Math.cos(TAU * x);
      R.shade = (1 + 0.5 * c * (lv + slope * lu)) * (0.62 + 0.38 * Math.sqrt(Math.max(0, 1 - c * c))) * (0.9 + 0.1 * Math.cos(2 * TAU * x));
      R.course = j;
    } else if (F.stitch === 'herringbone') {
      // fine twill lines that turn back at every column
      const col = Math.floor(y), t = y - col;
      const dir = col & 1 ? 1 : -1;
      const ph = x + dir * t * 2.6;
      const c = 2 * (ph - Math.floor(ph)) - 1;
      R.shade = (1 + 0.32 * c * lu) * (0.78 + 0.22 * Math.sqrt(1 - c * c)) * (0.86 + 0.14 * smoothstep(0, 0.12, Math.min(t, 1 - t)));
      R.course = Math.floor(ph);
    } else {
      // satin: long floats across the label with a fine line between the picks
      const j = Math.floor(y), c = 2 * (y - j) - 1;
      R.shade = (1 + 0.3 * c * lv) * (0.8 + 0.2 * Math.sqrt(1 - c * c)) * (1 + 0.05 * vnoise1(x * 0.8 + j * 3.7, sW));
      R.course = j;
    }
    return R;
  }
  return evalAt;
}

// mean light on the stitches, so that they average to the colour itself
const CAL = new Map();
function calibrate(kind, F) {
  if (CAL.has(kind)) return CAL.get(kind);
  const at = makeStitch({ ...F, wander: 0 }, 777);
  const N = 240, su = F.pw * 8, sv = F.pc * 8;
  let sum = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) sum += at(((x + 0.5) / N) * su, ((y + 0.5) / N) * sv, -0.612, -0.354, 0).shade;
  const mean = sum / (N * N);
  CAL.set(kind, mean);
  return mean;
}

// stripes round the body: the stripe takes [0, width) of every repeat, filtered over the pixel
const stripeSum = (x, w, P) => {
  const k = Math.floor(x / P);
  return k * w + Math.min(x - k * P, w);
};
const stripeCover = (x, half, w, P) => (stripeSum(x + half, w, P) - stripeSum(x - half, w, P)) / (2 * half);
const inStripe = (x, w, P) => x - Math.floor(x / P) * P < w;

// a cloth is never as white as paper: near-whites keep a little room for the light on their folds
const cloth = (c) => (c > 0.8 ? 0.8 + (c - 0.8) * 0.45 : c);

/**
 * createKnit({ kind, colour, stripe: {colour, width, spacing} | null, seed, weight })
 * returns the same shape as createFabric: { sample(u, v, f, dux, dvx, duy, dvy, lu, lv, out), … }.
 * weight is the jersey's in g per square metre: a heavier cloth has a thicker yarn and bigger
 * stitches. The rest is for the garment's light (render.mjs): depth and bloom make the slopes of a
 * dark colour read, so that black keeps its folds; fuzz is the light on the cotton's surface
 * fibres where the cloth turns away.
 */
export function createKnit({ kind, colour, stripe = null, seed = 1, weight = 180 }) {
  const F0 = KNITS[kind];
  const gauge = kind === 'tape' || kind === 'label' ? 1 : Math.sqrt(weight / 180);
  const F = { ...F0, pw: F0.pw * gauge, pc: F0.pc * gauge };
  const mean = hexToLin(colour).map(cloth);
  const L = lum(mean);
  const band = stripe ? hexToLin(stripe.colour).map(cloth) : null;
  const sw = stripe ? stripe.width : 0, sp = stripe ? stripe.spacing : 1;
  const stitchAt = makeStitch(F, seed);
  const cal = 1 / calibrate(kind, F0);
  const { pw, pc } = F;
  const sA = seed ^ 0x51a7, sB = seed ^ 0x6c39, sH = seed ^ 0x733d;
  // band-limited noise, as in fabric.mjs: what is smaller than a pixel is averaged away
  const bl1 = (x, scale, f, s0) => {
    const sc = Math.max(scale, f * 2);
    return vnoise1(x / sc, s0) * Math.sqrt(scale / sc);
  };
  const bl2 = (x, y, sx, sy, f, s0) => {
    const ax = Math.max(sx, f * 2), ay = Math.max(sy, f * 2);
    return gnoise(x / ax, y / ay, s0) * Math.sqrt((sx * sy) / (ax * ay));
  };

  function sample(u, v, f, dux, dvx, duy, dvy, lu, lv, out) {
    const px = pw / f; // pixels per wale
    const fade = smoothstep(1.7, 3.4, px);
    // a soft light keeps the stitches gentle until they are large on screen
    const kd = fade * (0.34 + 0.66 * smoothstep(5, 13, px));
    // slow variation: cloudy dye, wales and courses a shade apart, a little heather
    let t = 1 + F.mottle * fbm(u / F.mottleScale, v / F.mottleScale, seed + 11, 3);
    t += F.waleTone * bl1(u, pw * 1.3, f, sA) * (0.6 + 0.4 * vnoise1(v / 38 + u * 0.013, sA + 1)) * (1 - 0.6 * kd);
    t += F.courseTone * bl1(v, pc * 2.4, f, sB) * (0.6 + 0.4 * vnoise1(u / 31 + v * 0.011, sB + 1));
    t += F.heather * bl2(u, v, pw, pc * 1.7, f, sH) * (1 - 0.7 * kd);
    let r = mean[0], g = mean[1], b = mean[2];
    if (band) {
      const half = 0.5 * Math.max(Math.abs(dvx) + Math.abs(dvy), 1e-4) * 0.85;
      const sc = stripeCover(v, half, sw, sp);
      r += (band[0] - r) * sc;
      g += (band[1] - g) * sc;
      b += (band[2] - b) * sc;
    }
    if (kd > 0.003) {
      // the stitches themselves, supersampled while they are small on screen
      const n = px < 7 ? 3 : px < 14 ? 2 : 1;
      const fibre = smoothstep(9, 22, px);
      let dr = 0, dg = 0, db = 0;
      for (let sy = 0; sy < n; sy++) for (let sx = 0; sx < n; sx++) {
        const ox = (sx + 0.5) / n - 0.5, oy = (sy + 0.5) / n - 0.5;
        const uu = u + dux * ox + duy * oy, vv = v + dvx * ox + dvy * oy;
        const R = stitchAt(uu, vv, lu, lv, fibre);
        const sh = R.shade * cal * (1 + F.yarnTone * (0.6 * vnoise1(uu / 3.3 + R.course * 7.7, sB + 5) + 0.4 * (2 * ihash1(R.course * 131 + R.wale, sA + 9) - 1)));
        // a stripe changes at a course, so its edge follows the stitches
        if (band && inStripe((R.course + 0.5 - 0.5 * F.rise) * pc, sw, sp)) {
          dr += band[0] * sh; dg += band[1] * sh; db += band[2] * sh;
        } else {
          dr += mean[0] * sh; dg += mean[1] * sh; db += mean[2] * sh;
        }
      }
      const inv = 1 / (n * n);
      r += (dr * inv - r) * kd;
      g += (dg * inv - g) * kd;
      b += (db * inv - b) * kd;
    }
    out[0] = r * t;
    out[1] = g * t;
    out[2] = b * t;
    return out;
  }
  const dark = 1 - smoothstep(0.02, 0.3, L);
  return {
    kind,
    knit: true,
    sample,
    sheen: 0.01,
    rough: 4,
    mean,
    warp: mean,
    weft: mean.map((c) => clamp(c * 1.04 + 0.004)),
    label: F.label,
    depth: 1 + 0.4 * dark,
    fuzz: 0.012 + 0.014 * dark,
    bloom: 0.055 * dark,
  };
}
