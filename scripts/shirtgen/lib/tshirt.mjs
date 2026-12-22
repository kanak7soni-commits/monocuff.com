// T-shirt model: a crew-neck T-shirt (size M) laid flat, in centimetres, on the shirts' axes
// (x = 0 on the centre, y = 0 at the shoulder beside the neck, y down). buildTee(style, pose)
// returns the same kind of scene as the shirt model in garment.mjs, for the poses 'front',
// 'back' and 'flat' (the technical drawing: the sleeves held out and the cloth smooth).
// A T-shirt is knitted, so it has no placket, buttons, yoke or pocket: its neck is a rib band
// standing a little proud of the body, its hems are sewn with a twin needle and roll slightly,
// and its folds are round and soft.

import { Scene, sp, cub, quad, join, mir, rev, add2, lerp2, trim, lens, bez } from './scene.mjs';
import { resample, offsetPoly, polyToD, polyLength, pointAt, bboxOf, inside } from './geom.mjs';
import { rng, hashStr, smoothstep, fbm, gnoise } from './util.mjs';
import { NECK_LABEL } from './label.mjs';

// ---------------------------------------------------------------- style
export const TEE_OPTIONS = {
  neck: ['crew'],
  sleeve: ['short'],
  hem: ['straight'],
  fit: ['regular', 'relaxed'],
  fabric: ['jersey'],
  pattern: ['plain', 'stripe'],
};

export function resolveTee(s = {}) {
  const st = { ...s, garment: 't-shirt' };
  for (const k of Object.keys(TEE_OPTIONS)) {
    st[k] ??= TEE_OPTIONS[k][0];
    if (!TEE_OPTIONS[k].includes(st[k])) throw new Error(`Unknown T-shirt ${k} "${st[k]}" (expected ${TEE_OPTIONS[k].join(' | ')})`);
  }
  st.rib ??= 2;
  st.weight ??= 180;
  if (!(st.rib >= 1 && st.rib <= 3)) throw new Error('rib must be 1 to 3 (cm)');
  if (!(st.weight >= 120 && st.weight <= 320)) throw new Error('weight must be 120 to 320 (g per square metre)');
  if (st.pattern === 'stripe') {
    st.stripe = { width: 8, spacing: 24, ...(st.stripe || {}) };
    if (!(st.stripe.width > 0 && st.stripe.spacing > st.stripe.width)) throw new Error('stripe.width must be > 0 and smaller than stripe.spacing (mm)');
  } else st.stripe = null;
  return st;
}

// ---------------------------------------------------------------- measurements (cm, size M)
const FITS = {
  regular: {
    NP: [9, 0], cbNeck: 2, cfNeck: 9.5, length: 71, chest: 53.5,
    S: [23, 4.7], A: [26.55, 25.4], W: [26.35, 47], Hs: [26.55, 70.75],
    sleeveLen: 21, sleeveHem: 17.2, sleeveDeg: 37, headDeg: 24,
  },
  relaxed: {
    NP: [9, 0], cbNeck: 2, cfNeck: 9.5, length: 72, chest: 57,
    S: [26, 6.1], A: [28.3, 27.6], W: [28.1, 49], Hs: [28.25, 71.75],
    sleeveLen: 24, sleeveHem: 19.8, sleeveDeg: 52.5, headDeg: 30,
  },
};
export function teeMeasures(st) {
  const f = FITS[st.fit];
  // the names flat.mjs measures by; a T-shirt's length runs from the shoulder beside the neck
  return { ...f, rib: st.rib, cf: f.length, backDrop: 0, lengthFrom: 0, halfLen: f.sleeveLen };
}
// jersey of 220 g and more lies thicker, and folds less often and rounder
const isHeavy = (st) => st.weight >= 220;

// ---------------------------------------------------------------- shape (right half, x > 0)
const deg = (a) => (a * Math.PI) / 180;
const unit = (a) => [Math.cos(a), Math.sin(a)];
// two edges that meet, joined by a soft corner r cm from it: knitted edges have no sharp points
const soften = (a, b, r) => {
  const p = a[a.length - 1], a2 = trim(a, 0, r), b2 = trim(b, r, 0);
  return join(a2, quad(a2[a2.length - 1], p, b2[0]), b2);
};

function bodyHalf(m, back) {
  const { NP, S, A, W, Hs } = m;
  const neck = back ? cub(NP, [7.7, 1.15], [4.6, m.cbNeck], [0, m.cbNeck]) : cub(NP, [8.75, 5.0], [5.2, m.cfNeck], [0, m.cfNeck]);
  const shoulder = cub(NP, [NP[0] + 4.6, 1.42], [S[0] - 5, S[1] - 1.62], S);
  // the front armhole is hollowed a little more than the back
  const k = back ? 0.55 : 1;
  const armhole = cub(S, [S[0] - 1.5 * k, S[1] + 8.2], [A[0] - 4.4 * k - 0.6, A[1] - 2.6], A);
  const side = sp([A, [m.chest / 2, A[1] + 2.5], W, Hs], 1);
  const hem = cub(Hs, [Hs[0] - 7, Hs[1] + 0.2], [9, m.length], [0, m.length]);
  return { neck, shoulder, armhole, side, hem };
}

function sleeve(m, degDown, armhole) {
  const { S, A } = m;
  const al = deg(degDown);
  const d = unit(al), nIn = [-Math.sin(al), Math.cos(al)];
  const T = add2(S, d, m.sleeveLen), B = add2(T, nIn, m.sleeveHem);
  // the sleeve head: the top edge leaves the shoulder on its slope and rounds over into the sleeve
  const top = cub(S, add2(S, unit(deg(m.headDeg)), 6.6), add2(T, d, -8.6), T);
  const hem = cub(T, add2(lerp2(T, B, 0.3), d, 0.18), add2(lerp2(T, B, 0.7), d, 0.18), B);
  // a wide sleeve hangs with its lower corner on the body, folded over the end of the armhole; a
  // narrower one lies clear of the body from the underarm down. arm is the seam that shows
  const over = B[0] < m.W[0];
  const arm = over ? trim(armhole, 0, polyLength(armhole) * 0.2) : armhole, P = arm[arm.length - 1];
  const under = over
    ? cub(B, [B[0] - 0.5, B[1] - 5], [P[0] - 0.5, P[1] + 6], P)
    : cub(B, add2(lerp2(B, A, 0.3), nIn, 0.3), add2(lerp2(B, A, 0.72), nIn, 0.12), A);
  return { kind: 'short', top, hem, under, arm, over, T, B, d, nIn, al, ang: -(Math.PI / 2 - al) };
}

// The rib band, folded over at the shoulder. Its wales stand square to the seam at the centre
// and lean with the fold at the shoulder, so the band turns over along one of them. Given the
// right half of the seam (shoulder to centre), returns the right half of the band's free edge
// and the lean of the wales along the whole seam, from the left shoulder to the right.
const FOLD = deg(25); // slope of the fold above the shoulder
function ribBand(seamRight, w) {
  const seam = resample(mir(seamRight), 0.12), n = seam.length, L = polyLength(seam);
  const dir = (i) => {
    const a = seam[Math.max(0, i - 1)], b = seam[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  };
  const [tx, ty] = dir(0), f = [Math.cos(FOLD), -Math.sin(FOLD)];
  const phi0 = Math.atan2(f[0] * tx + f[1] * ty, f[0] * ty - f[1] * tx);
  const phi = (s) => phi0 * (1 - smoothstep(0, 0.45, s / L));
  const edge = seam.map((p, i) => {
    const [x, y] = dir(i), a = phi((i / (n - 1)) * L), c = Math.cos(a) * w, q = Math.sin(a) * w;
    return [p[0] + y * c + x * q, p[1] - x * c + y * q];
  });
  return { edge: mir(edge), lean: (s) => (s < L ? Math.tan(phi(s)) : -Math.tan(phi(2 * L - s))) };
}
// the back band stands up behind the neck: its top edge is one slow curve between the two folds
function backBand(seamRight, w, m) {
  const { edge, lean } = ribBand(seamRight, w);
  const C = edge[0], y = m.cbNeck - w;
  return { edge: cub(C, [C[0] * 0.7, C[1] + (y - C[1]) * 0.72], [C[0] * 0.44, y], [0, y]), lean };
}

// ---------------------------------------------------------------- the lie of the cloth
// Nothing soft lies ruler straight: every edge, seam and stripe of the laid T-shirt drifts by a
// millimetre or two, together, because the cloth itself has moved.
function layOf(seed) {
  const s = seed % 9973;
  return (x, y) => [
    0.17 * fbm(x / 17, y / 21, s, 2) + 0.03 * gnoise(x / 4.3, y / 4.3, s + 7),
    0.2 * fbm(x / 15, y / 19, s + 31, 2) + 0.035 * gnoise(x / 3.6, y / 4.6, s + 13),
  ];
}

// ---------------------------------------------------------------- seams and hems
const path = (pts, w) => `<path d="${polyToD(pts)}" fill="none" stroke="#fff" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const area = (pts, fill = '#fff') => `<path d="${polyToD(pts, true)}" fill="${fill}"/>`;
// a line beside a curve that runs from left to right, k cm below it
const beside = (pts, k) => offsetPoly(resample(pts, 0.3), k);
// an edge moved k cm sideways between its two ends, which stay where they are (by its normal,
// within ease cm of each end, or towards dir)
const bow = (pts, k, ease = 0.6, dir = null) => {
  const rs = resample(pts, 0.2), off = dir ? rs.map((p) => add2(p, dir)) : offsetPoly(rs, 1);
  return rs.map((p, i) => lerp2(p, off[i], k * smoothstep(0, ease, 0.2 * Math.min(i, rs.length - 1 - i))));
};

// a line k cm from the end of both edges of a panel, following the hem between them
function rowAbove(edgeA, hem, edgeB, k) {
  const a = pointAt(rev(edgeA), k), b = pointAt(edgeB, k);
  const p0 = hem[0], p1 = hem[hem.length - 1];
  return resample(hem, 0.4).map((p, i, all) => {
    const t = i / (all.length - 1);
    return [p[0] + (a.x - p0[0]) * (1 - t) + (b.x - p1[0]) * t, p[1] + (a.y - p0[1]) * (1 - t) + (b.y - p1[1]) * t];
  });
}

// A hem turned up once and sewn with a twin needle: two level rows of stitches 6 mm apart, the
// cloth between them drawn up into a low ridge, and the edge below rolling slightly. out is the
// side of the hem's edge, as in ripples.
function twinHem(sc, edgeA, hem, edgeB, r, clip, out = 1, depth = 2) {
  const at = (k) => rowAbove(edgeA, hem, edgeB, k);
  const rows = [at(depth), at(depth - 0.6)];
  sc.height(area(join(hem, rev(at(depth + 0.12)))), 0.07, 0.04, clip); // two layers of cloth
  for (const row of rows) {
    sc.stitch(trim(row, 0.1, 0.1), { len: 0.19, gap: 0.11, w: 0.052, pierce: true });
    sc.height(path(row, 0.18), 0.06, -0.04, clip);
  }
  sc.height(path(at(depth - 0.3), 0.36), 0.1, 0.034, clip);
  sc.height(path(at(0.36), 0.6), 0.15, 0.075, clip); // the rolled edge
  // the needles take the cloth up a little unevenly: short slanting ripples between rows and edge
  ripples(sc, at(depth - 0.66), r, { every: 1.3, from: 0.05, len: [0.7, 1.3], w: [0.3, 0.55], amp: 0.034, blur: 0.13, lean: 0.55, side: out, clip });
  ripples(sc, at(depth + 0.1), r, { every: 1.9, from: 0.1, len: [0.8, 2], w: [0.35, 0.7], amp: 0.026, blur: 0.16, lean: 0.2, side: -out, clip });
  return rows;
}

// short ripples running away from a seam, where the cloth was eased or drawn up in the sewing
// (side 1: to the left of the seam's direction, above one that runs to the right; -1: below it)
function ripples(sc, seam, r, o) {
  const L = polyLength(seam), n = Math.max(1, Math.round(L / o.every));
  const up = [], down = [];
  for (let i = 0; i < n; i++) {
    const q = pointAt(seam, ((i + 0.5 + r.range(-0.42, 0.42)) / n) * L);
    const nx = q.ty * o.side, ny = -q.tx * o.side;
    const k = (o.lean ?? 0) + r.range(-0.3, 0.3);
    const dir = [nx + q.tx * k, ny + q.ty * k];
    const len = r.range(o.len[0], o.len[1]);
    const a = [q.x + nx * o.from, q.y + ny * o.from];
    const b = [a[0] + dir[0] * len, a[1] + dir[1] * len];
    const mid = [(a[0] + b[0]) / 2 + q.tx * r.range(-0.12, 0.12), (a[1] + b[1]) / 2 + q.ty * r.range(-0.12, 0.12)];
    (r() < 0.5 ? up : down).push(`<path d="${lens(bez(a, mid, b, 8), r.range(o.w[0], o.w[1]), 0.6)}" fill="#fff" fill-opacity="${r.range(0.45, 1).toFixed(3)}"/>`);
  }
  sc.height(up.join(''), o.blur, o.amp, o.clip);
  sc.height(down.join(''), o.blur, -o.amp, o.clip);
}

// ---------------------------------------------------------------- folds
// A cloth smoothed by hand: a few soft folds from under the arms, long slow ones down the body.
function bodyFolds(sc, st, m, r, back) {
  const k = isHeavy(st) ? 1.12 : 1, wide = isHeavy(st) ? 1.18 : 1;
  const F = (pts, w, amp, blur, taper) => sc.fold(pts, w * wide, amp * k, blur * wide, 'body', taper);
  const [Ax, Ay] = m.A;
  for (const s of [1, -1]) {
    const X = (x) => s * x;
    // drawn from under the arm, fanning out towards the middle
    let an = r.range(6, 14);
    for (let i = 0; i < 4; i++) {
      const y0 = Ay + 0.5 + i * 1.7 + r.range(-0.4, 0.4), x0 = Ax - r.range(0.5, 1.4);
      const len = r.range(9, 13) + i * 1.6, dx = Math.cos(deg(an)), dy = Math.sin(deg(an));
      const c = [x0 - dx * len, y0 + dy * len];
      const sag = r.range(0.5, 1.3); // the folds sag a little on their way
      const b = [x0 - dx * len * 0.5 + dy * sag, y0 + dy * len * 0.5 + dx * sag];
      F(bez([X(x0), y0], [X(b[0]), b[1]], [X(c[0]), c[1]]), r.range(1.9, 2.7), (i % 2 ? -1 : 1) * r.range(0.24, 0.36) * (i > 1 ? 0.8 : 1), r.range(0.5, 0.66) + i * 0.07, 0.75);
      an += r.range(13, 20);
    }
    // long soft folds down the body
    F(bez([X(Ax - 3.4), Ay + 9], [X(Ax - 5.8 + r.range(-0.9, 0.9)), 47], [X(Ax - 3.6), m.length - 5]), 5, 0.3, 1.5);
    F(bez([X(Ax - 9.4), 33 + r.range(-3, 3)], [X(Ax - 11.6), 50], [X(Ax - 8.6 + r.range(-1, 1)), m.length - 3]), 4.4, -0.22, 1.35);
    F(bez([X(7.2), 25 + r.range(-3, 3)], [X(9 + r.range(-1.2, 1.2)), 43], [X(6.2), m.length - 9]), 4, 0.15, 1.35);
    // from the shoulder point down over the chest
    F(bez([X(m.S[0] - 2), m.S[1] + 3.6], [X(m.S[0] - 6.2), 14.5], [X(m.S[0] - 8.8), 24]), 3.2, back ? 0.13 : 0.18, 0.95);
    F(bez([X(m.S[0] - 5.4), m.S[1] + 3.2], [X(m.S[0] - 9.6), 14], [X(m.S[0] - 11.6), 21]), 2.8, -0.1, 0.95);
    // the hem lies in shallow waves
    for (let i = 0; i < 3; i++) {
      const x = 4 + i * 7.4 + r.range(-1.6, 1.6);
      F([[X(x + r.range(-0.9, 0.9)), m.length - r.range(8, 14)], [X(x), m.length - 4], [X(x + r.range(-0.6, 0.6)), m.length + 2.5]], r.range(2.2, 3.2), ((i + (s > 0 ? 1 : 0)) % 2 ? -1 : 1) * r.range(0.1, 0.16), 0.75);
    }
  }
  // one or two slack folds across the waist
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1, y = 43 + i * 7 + r.range(-3, 3);
    F(bez([s * (m.W[0] - 1), y], [s * r.range(13, 17), y + r.range(2, 3.8)], [s * r.range(3, 7), y + r.range(1.5, 4.5)]), r.range(2.6, 3.4), r.range(0.13, 0.19), 0.85);
  }
}

function sleeveFolds(sc, st, m, g, r, s, clip) {
  const k = isHeavy(st) ? 1.12 : 1;
  // a along the sleeve back from its hem, b across it from the top edge
  const at = (a, b) => {
    const p = add2(add2(g.T, g.d, -a), g.nIn, b);
    return [s * p[0], p[1]];
  };
  const F = (pts, w, amp, blur, taper) => sc.fold(pts, w, amp * k, blur, clip, taper);
  const W = m.sleeveHem, j = () => r.range(-0.8, 0.8);
  // the sleeve is a flat tube with a soft swell along its middle
  F([at(m.sleeveLen - 3, W * 0.4), at(10, W * 0.46), at(1.5, W * 0.48)], 8.5, 0.24, 1.8, 0.6);
  // the cloth gathered under the arm runs up across the sleeve and fades towards its top
  F(bez(at(8.4, W * 0.98), at(11.4 + j(), W * 0.66), at(16, W * 0.26)), 2.5, 0.34, 0.55, 0.7);
  F(bez(at(6.4, W * 0.94), at(8.6 + j(), W * 0.62), at(12.6, W * 0.2)), 2.2, -0.26, 0.6, 0.7);
  F(bez(at(4.9, W * 0.9), at(6.4 + j(), W * 0.62), at(9.2, W * 0.32)), 2.1, 0.2, 0.55, 0.7);
  F(bez(at(m.sleeveLen - 1.5, W * 0.16), at(12, W * 0.13 + j() * 0.5), at(5, W * 0.2)), 2.4, 0.12, 0.7, 0.8);
}

// ---------------------------------------------------------------- the scene
export function buildTee(st, pose, seedKey) {
  const back = pose === 'back', flat = pose === 'flat';
  const sc = new Scene(st, pose, hashStr(seedKey + ':' + pose + ':scene'));
  const r = rng(hashStr(seedKey + ':folds:' + pose));
  const m = teeMeasures(st);
  sc.m = m;
  const lay = flat ? null : layOf(hashStr(seedKey + ':lay:' + pose));
  sc.lay = lay;
  // a curve of the pattern where the cloth has come to lie
  const L = (pts) => (lay ? resample(pts, 0.25).map((p) => add2(p, lay(p[0], p[1]))) : pts);
  // both halves of a curve given from the shoulder to the centre, from left to right
  const both = (right) => join(L(mir(right)), rev(L(right)));

  // stripes run level round the body; the neck seam's lowest point falls half way between two
  const oy = m.cfNeck + (st.stripe ? (st.stripe.spacing + st.stripe.width) / 20 - st.stripe.width / 10 : 0);
  const bodyFrame = { ox: 0, oy, ang: 0 };

  const h = bodyHalf(m, back), hb = back ? h : bodyHalf(m, true);
  const sides = [1, -1].map((s) => {
    const X = (pts) => L(s > 0 ? pts : mir(pts));
    return { s, shoulder: X(h.shoulder), armhole: X(h.armhole), side: X(h.side), hem: X(h.hem) };
  });
  const [R, Lf] = sides;
  const neck = both(h.neck);
  // the piece runs on a little way under the rib and the sleeves, as the seam allowances do, so
  // that no paper shows through a seam
  const tuck = flat ? 0 : 0.35;
  const half = (q) => join(q.shoulder, bow(q.armhole, -q.s * tuck), soften(q.side, q.hem, 0.6));
  const body = join(rev(half(Lf)), bow(neck, -tuck), half(R));
  sc.panel('body', body, { z: 10, frame: bodyFrame, match: true, base: true });
  sc.outline = body;

  // ---- sleeves
  const g0 = sleeve(m, flat ? Math.min(34, m.sleeveDeg) : m.sleeveDeg, h.armhole);
  const sleeves = sides.map((q) => {
    const X = (pts) => L(q.s > 0 ? pts : mir(pts));
    const g = { ...g0, top: X(g0.top), hem: X(g0.hem), under: X(g0.under), arm: X(g0.arm) };
    // the sleeve's stripes run straight across it and meet the body's at the sleeve notch
    const P = pointAt(h.armhole, polyLength(h.armhole) * 0.56);
    const o = add2([P.x, P.y], g0.d, -(P.y - oy));
    const fr = { ox: q.s * o[0], oy: o[1], ang: q.s * g0.ang };
    const id = 'sleeve' + (q.s > 0 ? 'R' : 'L');
    const edge = soften(soften(g.top, g.hem, 0.5), g.under, 0.5);
    sc.panel(id, join(edge, rev(g.arm)), { z: 30, frame: fr, match: true, base: true });
    if (!flat && !g.over) {
      // under the arm the sleeve and the side of the body meet in a small web, not in a point
      const [ax, ay] = m.A, u = pointAt(rev(g0.under), 1.3), w = pointAt(h.side, 1.3);
      const web = join([[ax - 0.4, ay - 0.2], [w.x - 0.4, w.y]], quad([w.x, w.y], [ax + 0.05, ay + 0.3], [u.x, u.y]), [[u.x + 0.4, u.y - 0.2], [ax + 0.4, ay - 0.4]]);
      sc.panel('web' + id.slice(6), X(web), { z: 9, frame: fr, match: true, base: true });
    }
    return { g, q, id, fr };
  });

  for (const { g, q, id, fr } of sleeves) {
    if (!flat) {
      // the armhole seam: a soft furrow, its turnings lying towards the sleeve, the cloth of the
      // sleeve head eased into it
      sc.height(path(bow(g.arm, -q.s * 0.36), 0.55), 0.17, 0.055, id);
      sc.height(path(g.arm, 0.16), 0.08, -0.075, null);
      ripples(sc, trim(g.arm, 0.5, 1.5), r, { every: 1.1, from: 0.15, len: [0.9, 2.6], w: [0.35, 0.7], amp: 0.034, blur: 0.16, side: q.s, clip: id });
      ripples(sc, trim(g.arm, 6, 0.6), r, { every: 1.7, from: 0.12, len: [0.9, 2.4], w: [0.4, 0.8], amp: 0.03, blur: 0.18, side: -q.s, clip: 'body' });
      sleeveFolds(sc, st, m, g0, r, q.s, id);
      underLayer(sc, id + 'In', g.hem, [q.s * g0.d[0], g0.d[1]], fr);
      if (g.over) sleeveOver(sc, g, id);
    }
    twinHem(sc, g.top, g.hem, g.under, r, id, q.s);
  }

  // ---- hem
  const hemFull = join(R.hem, rev(Lf.hem));
  twinHem(sc, R.side, hemFull, rev(Lf.side), r, 'body');
  if (!flat) {
    bodyFolds(sc, st, m, r, back);
    if (!back) underLayer(sc, 'hemIn', hemFull, [0, 1], bodyFrame);
  }

  if (back) neckBack(sc, m, hb, neck, both, r);
  else neckFront(sc, m, { h, hb, neck, both, sides, bodyFrame, L, lay, oy }, r);

  sc.bbox = bboxOf(sc.panels.map((p) => p.pts));
  sc.sleeves = { R: g0 };
  sc.anchors.sleeveHem = { T: g0.T, B: g0.B, d: g0.d };
  sc.anchors.collar = { x0: -10.5, y0: -1, x1: 10.5, y1: m.cfNeck + 1 };
  return sc;
}

// the far layer of a hem lies a millimetre or two longer than the near one, and shows below it
function underLayer(sc, id, hem, dir, frame) {
  const near = trim(hem, 0.7, 0.7), ease = polyLength(hem) * 0.3;
  const edge = bow(near, 0.22, ease, dir);
  sc.panel(id, join(edge, rev(bow(near, -0.4, 0.3, dir))), { z: 2, frame, match: true, base: true, cloth: 'jersey-back' });
  sc.height(area(join(edge, rev(near))), 0.05, -0.07, null);
}

// where a wide sleeve lies on the body it stands clear of it, and sinks back to it towards the
// armhole seam
function sleeveOver(sc, g, id) {
  const B = g.hem[g.hem.length - 1], P = g.under[g.under.length - 1], R = Math.hypot(P[0] - B[0], P[1] - B[1]);
  const grad = `<radialGradient id="over${id}" gradientUnits="userSpaceOnUse" cx="${B[0].toFixed(3)}" cy="${B[1].toFixed(3)}" r="${R.toFixed(3)}"><stop offset="0" stop-color="#fff"/><stop offset="0.45" stop-color="#fff" stop-opacity="0.8"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>`;
  sc.height(grad + area(join(g.top, g.hem, g.under, rev(g.arm)), `url(#over${id})`), 0.09, 0.3, null);
}

// ---------------------------------------------------------------- neck, from the front
// the band with its two folded ends, their corners a little round
const bandShape = (top, seam) => join(soften(soften([seam[0], top[0]], top, 0.3), [top[top.length - 1], seam[seam.length - 1]], 0.3), rev(seam));

function neckFront(sc, m, { h, hb, neck: seamF, both, sides, bodyFrame, L, lay, oy }, r) {
  const w = m.rib, flat = !lay;
  const F = ribBand(h.neck, w), B = backBand(hb.neck, w, m);
  const seamB = both(hb.neck), topF = both(F.edge), topB = both(B.edge);
  const opening = join(topB, rev(topF));
  const seenIn = (pts) => resample(pts, 0.08).filter((p) => inside(p, opening));

  // through the opening: the inside of the back, the back of the band, the tape over its seam
  // and the woven label below it
  sc.panel('inside', join(bow(seamB, -0.3), rev(seamF)), { z: 3, frame: bodyFrame, match: true, base: true, cloth: 'jersey-back' });
  sc.panel('ribBack', bandShape(topB, seamB), { z: 4, frame: { along: seamB, lean: B.lean }, base: true, cloth: 'rib', h: { t: 0.07, soft: 0.16, seen: true } });
  const below = (k) => trim(beside(seamB, k), 1.2, 1.2);
  const tw = 1.05;
  sc.panel('tape', join(below(-0.2), rev(below(tw - 0.2))), { z: 5, frame: { along: seamB }, cloth: 'tape', h: { t: 0.05, soft: 0.05, seen: true } });
  for (const k of [-0.08, tw - 0.32]) sc.stitch(seenIn(below(k)), { len: 0.17, gap: 0.1, w: 0.042, pierce: true });
  const lw = 4.6, lh = lw / NECK_LABEL.ratio, ly = m.cbNeck + tw + 0.1;
  const drift = lay ? lay(0, ly) : [0, 0], at = (p) => add2(p, drift); // woven, so it keeps its shape
  const box = (x, y0, y1) => [[-x, y0], [x, y0], [x, y1], [-x, y1]].map(at);
  sc.panel('label', box(lw / 2, ly, ly + lh), { z: 6, frame: { ox: 0, oy: ly, ang: 0 }, cloth: 'label', h: { t: 0.09, soft: 0.05, seen: true }, sheen: 5 });
  if (!flat) for (const q of NECK_LABEL.shapes(...at([-lw / 2, ly]), lw)) sc.weave(q.body, q.colour);
  for (const s of [1, -1]) sc.stitch([[s * (lw / 2 - 0.1), ly + 0.12], [s * (lw / 2 - 0.1), ly + lh - 0.12]].map(at), { len: 0.13, gap: 0.09, w: 0.036, thread: 'label' });

  // the band itself, in front
  const bandF = bandShape(topF, seamF);
  sc.panel('ribFront', bandF, { z: 40, frame: { along: seamF, lean: F.lean }, base: true, cloth: 'rib', h: { t: 0.14, soft: 0.13 } });

  // the back comes a little way over the shoulder, so the shoulder seam lies on the front; the
  // stripes of the back turn over with it
  const phi = Math.atan2(m.S[1], m.S[0] - m.NP[0]);
  for (const q of sides) {
    const arm = h.armhole, neck = h.neck;
    const X = (pts) => (q.s > 0 ? pts : mir(pts));
    const n1 = pointAt(neck, 1.3), s1 = pointAt(arm, 1.4);
    const seam = L(X(cub([n1.x, n1.y], [n1.x + 4.6, n1.y + 1.5], [s1.x - 5, s1.y - 1.66], [s1.x, s1.y])));
    const strip = join(q.shoulder, L(X(trim(arm, 0, polyLength(arm) - 1.4))), rev(seam), rev(L(X(trim(neck, 0, polyLength(neck) - 1.3)))));
    sc.panel('shoulder' + (q.s > 0 ? 'R' : 'L'), strip, { z: 14, match: true, frame: { ox: q.s * m.NP[0], oy: 0, ang: q.s * 2 * phi + Math.PI }, shift: [0, -oy * 10], h: { t: 0.03, soft: 0.08, seen: true } });
    if (flat) continue;
    // its turnings lie towards the back, so the strip above the seam stands a little higher
    sc.height(path(seam, 0.12), 0.06, -0.06, 'body');
    sc.height(path(beside(seam, -0.34 * q.s), 0.5), 0.15, 0.04, 'body');
    ripples(sc, trim(seam, 0.6, 0.6), r, { every: 1.7, from: 0.1, len: [0.8, 2.2], w: [0.35, 0.65], amp: 0.026, blur: 0.15, side: -q.s, clip: 'body' });
  }

  sc.anchors.top = bboxOf([bandShape(topB, seamB)]).y0;
  if (flat) return;

  // the band is a folded strip: rounded across, drawn in by its seam, which shows as a furrow
  sc.height(area(bandF), 0.3, 0.13, null);
  sc.height(path(seamF, 0.15), 0.065, -0.085, null);
  sc.height(path(beside(seamF, 0.4), 0.55), 0.17, 0.055, 'body'); // the seam's turnings, pressed down under the body
  ripples(sc, trim(seamF, 1.5, 1.5), r, { every: 0.9, from: 0.2, len: [0.9, 2.8], w: [0.34, 0.68], amp: 0.036, blur: 0.15, side: -1, clip: 'body' });
  // the opening lies lower than the front, darkest along the band
  sc.height(area(opening), 0.3, -0.3, null);
  sc.shade(area(opening, 'url(#gNeck)'), 0.35, 0.3);
}

// ---------------------------------------------------------------- neck, from the back
function neckBack(sc, m, hb, seam, both, r) {
  const B = backBand(hb.neck, m.rib, m);
  const band = bandShape(both(B.edge), seam);
  sc.panel('ribBack', band, { z: 40, frame: { along: seam, lean: B.lean }, base: true, cloth: 'rib', h: { t: 0.13, soft: 0.13 } });
  sc.height(area(band), 0.3, 0.12, null);
  sc.height(path(seam, 0.15), 0.065, -0.085, null);
  sc.height(path(beside(seam, 0.4), 0.55), 0.17, 0.05, 'body');
  // the tape inside is sewn through: one row of stitches below the seam, from shoulder to shoulder
  const row = trim(beside(seam, 0.73), 0.9, 0.9);
  sc.stitch(row, { len: 0.19, gap: 0.11, w: 0.05, pierce: true });
  sc.height(path(row, 0.16), 0.06, -0.035, 'body');
  ripples(sc, trim(seam, 1, 1), r, { every: 1.1, from: 0.2, len: [0.8, 2.6], w: [0.34, 0.68], amp: 0.034, blur: 0.15, side: -1, clip: 'body' });
  sc.anchors.top = bboxOf([band]).y0;
}
