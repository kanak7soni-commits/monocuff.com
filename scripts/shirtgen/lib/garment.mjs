// Garment model: a men's shirt (size M, 40 collar) laid flat, in centimetres.
// x = 0 on the centre front (front view) or centre back (back view), y = 0 at the high
// point of the shoulder, y grows towards the hem. buildScene(style, pose) returns the cloth
// panels (with their grain frames), the height field strokes (folds, collar roll, pleats),
// seams, top-stitching, buttons and buttonholes for one pose: 'front', 'back', 'cuff' (one
// sleeve on its own, for the close-up) or 'flat' (the front with the sleeves held out from the
// body, as technical drawings show them).

import { Path, offsetPoly, resample, polyToD, polyLength, subPoly, bboxOf } from './geom.mjs';
import { rng, hashStr, clamp } from './util.mjs';

// ---------------------------------------------------------------- style
export const OPTIONS = {
  collar: ['button-down', 'spread', 'cuban', 'band'],
  sleeve: ['full', 'half'],
  pocket: ['none', 'patch', 'two-flap'],
  hem: ['curved', 'straight'],
  fabric: ['oxford', 'poplin', 'linen', 'denim', 'chambray'],
  pattern: ['plain', 'stripe', 'pinstripe'],
  pocketShape: ['square', 'mitre', 'round', 'point'],
  backPleat: ['box', 'side', 'none'],
  fit: ['regular', 'boxy'],
};

export function resolveStyle(s = {}) {
  const st = { ...s };
  st.collar ??= 'spread';
  st.sleeve ??= 'full';
  st.pocket ??= 'none';
  st.hem ??= 'curved';
  st.fabric ??= 'poplin';
  if (st.fabric === 'cotton-linen') st.fabric = 'linen';
  st.pattern ??= 'plain';
  st.fit ??= st.collar === 'cuban' ? 'boxy' : 'regular';
  st.backPleat ??= 'box';
  st.pocketShape ??= st.fabric === 'linen' ? 'round' : st.fabric === 'chambray' ? 'point' : st.fabric === 'oxford' ? 'mitre' : 'square';
  st.lockerLoop ??= st.collar === 'button-down';
  for (const k of ['collar', 'sleeve', 'pocket', 'hem', 'fabric', 'pattern', 'pocketShape', 'backPleat', 'fit']) {
    if (!OPTIONS[k].includes(st[k])) throw new Error(`Unknown ${k} "${st[k]}" (expected ${OPTIONS[k].join(' | ')})`);
  }
  if (st.pattern !== 'plain') {
    const def = st.pattern === 'pinstripe' ? { width: 1, spacing: 8 } : { width: 3, spacing: 7 };
    st.stripe = { ...def, ...(st.stripe || {}) };
    if (!(st.stripe.width > 0 && st.stripe.spacing > st.stripe.width)) throw new Error('stripe.width must be > 0 and smaller than stripe.spacing (mm)');
  } else st.stripe = null;
  return st;
}

// ---------------------------------------------------------------- measurements (cm)
const FITS = {
  regular: {
    NP: [7.3, 0], cbNeck: 1.7, cfNeck: 7.7,
    S: [22.6, 4.3], A: [26.6, 24.3], W: [24.9, 44.5], Hp: [25.3, 57.5],
    curvedSide: [25.4, 65.2], cfCurved: 76.6,
    straightSide: [25.6, 72.3], cfStraight: 72.9,
    backDrop: 2.2, sleeveLen: 63.5, halfLen: 23, halfHem: 18.6,
  },
  boxy: {
    NP: [7.3, 0], cbNeck: 1.7, cfNeck: 7.7,
    S: [24.0, 4.6], A: [28.2, 24.8], W: [28.1, 44.5], Hp: [28.2, 57.5],
    curvedSide: [28.2, 63.8], cfCurved: 73.8,
    straightSide: [28.3, 71.0], cfStraight: 71.5,
    backDrop: 0.8, sleeveLen: 63, halfLen: 22.5, halfHem: 18.6,
  },
};
export function measures(st) {
  const f = FITS[st.fit];
  const m = { ...f };
  m.Hs = st.hem === 'curved' ? f.curvedSide : f.straightSide;
  m.cf = st.hem === 'curved' ? f.cfCurved : f.cfStraight;
  m.placket = 1.7;
  // published measurements (flat, cm) for the technical drawing
  m.chestY = m.A[1] + 2.5;
  return m;
}

// ---------------------------------------------------------------- polyline helpers
const sp = (pts, tension = 1) => new Path().spline(pts, { move: true, tension }).flatten(0.02)[0].pts;
const cub = (a, b, c, d) => new Path().M(a[0], a[1]).C(b[0], b[1], c[0], c[1], d[0], d[1]).flatten(0.02)[0].pts;
const quad = (a, b, c) => new Path().M(a[0], a[1]).Q(b[0], b[1], c[0], c[1]).flatten(0.02)[0].pts;
function join(...lists) {
  const out = [];
  for (const l of lists) {
    if (!l || !l.length) continue;
    const start = out.length && Math.hypot(out[out.length - 1][0] - l[0][0], out[out.length - 1][1] - l[0][1]) < 1e-6 ? 1 : 0;
    for (let i = start; i < l.length; i++) out.push(l[i]);
  }
  return out;
}
export const mir = (pts) => pts.map((p) => [-p[0], p[1]]);
export const rev = (pts) => pts.slice().reverse();
const add2 = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k];
const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const norm2 = (v) => {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
};
// offset an open polyline by d towards a reference point
function offsetToward(pts, d, ref) {
  const a = offsetPoly(pts, d), b = offsetPoly(pts, -d);
  const mid = Math.floor(pts.length / 2);
  return dist(a[mid], ref) < dist(b[mid], ref) ? a : b;
}
// trim an open polyline by arc length at both ends
function trim(pts, a, b) {
  const L = polyLength(pts);
  return subPoly(pts, a, L - b);
}
// x on a polyline at height y (first crossing)
function xAt(pts, y) {
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1], q = pts[i];
    if ((p[1] - y) * (q[1] - y) <= 0 && p[1] !== q[1]) return p[0] + ((y - p[1]) / (q[1] - p[1])) * (q[0] - p[0]);
  }
  return null;
}
// lens shaped polygon along a polyline (width w at the middle)
function lens(pts, w, taper = 0.8) {
  const rs = resample(pts, Math.max(0.08, polyLength(pts) / 40));
  const L = polyLength(rs);
  const left = [], right = [];
  let acc = 0;
  for (let i = 0; i < rs.length; i++) {
    if (i) acc += dist(rs[i], rs[i - 1]);
    const t = L > 0 ? acc / L : 0.5;
    const hw = 0.5 * w * Math.pow(Math.sin(Math.PI * clamp(t, 0, 1)), taper);
    const p = rs[Math.max(0, i - 1)], q = rs[Math.min(rs.length - 1, i + 1)];
    const [tx, ty] = norm2([q[0] - p[0], q[1] - p[1]]);
    left.push([rs[i][0] - ty * hw, rs[i][1] + tx * hw]);
    right.push([rs[i][0] + ty * hw, rs[i][1] - tx * hw]);
  }
  return polyToD(left.concat(right.reverse()), true);
}
// wedge shaped polygon along a polyline: full width at the start, fading to nothing
function wedge(pts, w, pw = 1.2) {
  const rs = resample(pts, Math.max(0.08, polyLength(pts) / 40));
  const L = polyLength(rs);
  const left = [], right = [];
  let acc = 0;
  for (let i = 0; i < rs.length; i++) {
    if (i) acc += dist(rs[i], rs[i - 1]);
    const t = L > 0 ? acc / L : 0.5;
    const hw = 0.5 * w * Math.pow(1 - clamp(t, 0, 1), pw);
    const p = rs[Math.max(0, i - 1)], q = rs[Math.min(rs.length - 1, i + 1)];
    const [tx, ty] = norm2([q[0] - p[0], q[1] - p[1]]);
    left.push([rs[i][0] - ty * hw, rs[i][1] + tx * hw]);
    right.push([rs[i][0] + ty * hw, rs[i][1] - tx * hw]);
  }
  return polyToD(left.concat(right.reverse()), true);
}
const bez = (a, b, c, n = 16) => {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u * u * a[0] + 2 * u * t * b[0] + t * t * c[0], u * u * a[1] + 2 * u * t * b[1] + t * t * c[1]]);
  }
  return out;
};

// ---------------------------------------------------------------- scene container
class Scene {
  constructor(st, pose, seed) {
    this.style = st;
    this.pose = pose;
    this.panels = [];
    this.heights = [];
    this.shades = [];
    this.stitches = [];
    this.seams = [];
    this.buttons = [];
    this.holes = [];
    this.anchors = {};
    this.rnd = rng(seed);
  }
  // pts: closed polygon (cm). frame: grain {ox, oy, ang} (ang 0: warp vertical) or {polar:true,cx,cy,r0}
  panel(id, pts, o = {}) {
    const p = {
      id,
      pts,
      d: polyToD(pts, true),
      z: o.z ?? 10,
      frame: o.frame || { ox: 0, oy: 0, ang: 0 },
      h: o.h || null, // { t: thickness step (cm), soft: edge radius (cm) }
      base: !!o.base, // part of the garment silhouette (pillow)
      tint: o.tint ?? 1,
      reverse: !!o.reverse,
      sheen: o.sheen ?? 1,
      shift: o.shift || [0, 0], // pattern offset (mm)
    };
    this.panels.push(p);
    return p;
  }
  // height stroke: svg body (white on black), blurred by blur (cm), scaled to amp (cm)
  height(body, blur, amp, clip = null) {
    if (Math.abs(amp) < 1e-4) return;
    this.heights.push({ body, blur, amp, clip });
  }
  fold(pts, w, amp, blur, clip, taper = 0.8) {
    this.height(`<path d="${lens(pts, w, taper)}" fill="#fff"/>`, blur, amp, clip);
  }
  shade(body, blur, amp) {
    this.shades.push({ body, blur, amp });
  }
  stitch(pts, o = {}) {
    if (!pts || pts.length < 2 || polyLength(pts) < 0.3) return;
    this.stitches.push({ pts, len: o.len ?? 0.24, gap: o.gap ?? 0.06, w: o.w ?? 0.045, closed: !!o.closed, cuff: !!o.cuff });
  }
  seam(pts, o = {}) {
    if (!pts || pts.length < 2) return;
    this.seams.push({ pts, w: o.w ?? 0.4, amp: o.amp ?? 0.04, groove: o.groove ?? 0.035, closed: !!o.closed });
  }
  button(x, y, r, o = {}) {
    this.buttons.push({ x, y, r, ang: o.ang ?? this.rnd.range(0, Math.PI / 2), lift: o.lift ?? 0.2, thread: o.thread || null });
  }
  hole(x, y, len, ang = 0) {
    this.holes.push({ x, y, len, ang });
  }
}

// ---------------------------------------------------------------- body
function bodyHalf(m, st, back) {
  const { NP, S, A, W, Hp, Hs } = m;
  const cf = m.cf + (back ? m.backDrop : 0);
  const neckBack = cub([0, m.cbNeck], [2.9, m.cbNeck - 0.02], [5.7, 0.6], NP);
  const shoulder = cub(NP, [NP[0] + 5.2, NP[1] + 1.32], [S[0] - 5.0, S[1] - 1.4], S);
  const armhole = cub(S, [S[0] + 0.45, S[1] + 7.6], [A[0] - 2.6, A[1] - 3.4], A);
  const side = sp([A, [lerp2(A, W, 0.5)[0] + 0.12, (A[1] + W[1]) / 2], W, Hp, Hs], 1);
  let hem;
  if (st.hem === 'curved') hem = cub(Hs, [Hs[0] - 0.45, Hs[1] + 6.4], [Hs[0] * 0.55, cf], [0, cf]);
  else hem = cub(Hs, [Hs[0] - 6, Hs[1] + 0.35], [8, cf], [0, cf]);
  return { neckBack, shoulder, armhole, side, hem, cf };
}
function fullOutline(h) {
  const R = join(h.neckBack, h.shoulder, h.armhole, h.side, h.hem);
  return R.concat(rev(mir(R)).slice(1, -1));
}

// ---------------------------------------------------------------- sleeves (right-hand side, x > 0)
function sleeveFull(m, st, thDeg = 13.2, alone = false, flatPose = false) {
  const { S } = m;
  const th = (thDeg * Math.PI) / 180;
  const d = [Math.sin(th), Math.cos(th)];
  const nOut = [Math.cos(th), -Math.sin(th)];
  const cw = 12.2, ch = 6.4;
  const cap2 = [S[0] + 4.3, S[1] + 4.3];
  // place the cuff so that the shoulder-to-cuff length is the sleeve length
  const run = m.sleeveLen - ch - 5.4;
  const O2 = add2(cap2, d, run);
  const I2 = add2(O2, nOut, -cw);
  const O3 = add2(O2, d, ch), I3 = add2(I2, d, ch);
  const outer = sp([S, [S[0] + 2.5, S[1] + 1.05], cap2, add2(cap2, d, run * 0.45), add2(add2(O2, d, -3.2), nOut, 0.5), O2], 1);
  // inner edge: from the cuff up to the armhole above the underarm (the sleeve lies over the armpit)
  const arm = cub(S, [S[0] + 0.45, S[1] + 7.6], [m.A[0] - 2.6, m.A[1] - 3.4], m.A);
  const yP = flatPose ? m.A[1] - 0.01 : m.A[1] - 6.8;
  let iP = arm.findIndex((p) => p[1] >= yP);
  const P = arm[iP];
  const inner = sp([I2, add2(add2(I2, d, -3.4), nOut, -0.45), [I2[0] - 0.05 + (P[0] - I2[0]) * 0.45 - 0.15, (I2[1] + P[1]) / 2], P], 1);
  const armTop = rev(arm.slice(0, iP + 1));
  let outline = join(outer, [I2], inner, armTop.slice(1));
  if (alone) {
    const up = (p, k) => add2(p, d, -k);
    const outA = sp([add2(up(O2, 44), nOut, 2.9), add2(up(O2, 20), nOut, 1.45), add2(up(O2, 5), nOut, 0.55), O2], 1);
    const inA = sp([I2, add2(up(I2, 5), nOut, -0.5), add2(up(I2, 20), nOut, -1.35), add2(up(I2, 44), nOut, -2.7)], 1);
    outline = join(outA, inA);
  }
  // cuff with slightly rounded fold edges
  const C = (x, y) => add2(add2(I2, nOut, x), d, y); // cuff local: x from the inner edge, y down
  const cuff = join(
    [C(0.25, -0.02), C(cw - 0.25, -0.02)],
    quad(C(cw - 0.25, -0.02), C(cw + 0.12, 0.05), C(cw + 0.16, 0.6)),
    sp([C(cw + 0.16, 0.6), C(cw + 0.2, ch / 2), C(cw + 0.12, ch - 0.55)], 1),
    quad(C(cw + 0.12, ch - 0.55), C(cw + 0.06, ch + 0.02), C(cw - 0.5, ch + 0.04)),
    [C(0.5, ch + 0.04)],
    quad(C(0.5, ch + 0.04), C(-0.06, ch + 0.02), C(-0.12, ch - 0.55)),
    sp([C(-0.12, ch - 0.55), C(-0.18, ch / 2), C(-0.14, 0.6)], 1),
    quad(C(-0.14, 0.6), C(-0.1, 0.05), C(0.25, -0.02)),
  );
  return { kind: 'full', outline, outer, inner, arm, P, iP, I2, O2, I3, O3, d, nOut, th, cw, ch, C, cuff, ang: -th };
}
function sleeveHalf(m) {
  const { S, A } = m;
  const al = (44 * Math.PI) / 180; // below horizontal
  const d = [Math.cos(al), Math.sin(al)];
  const nIn = [-Math.sin(al), Math.cos(al)];
  const L = m.halfLen, wH = m.halfHem;
  const T = add2(S, d, L);
  const B = add2(T, nIn, wH);
  const top = sp([S, add2(add2(S, d, L * 0.35), nIn, -0.55), add2(add2(S, d, L * 0.75), nIn, -0.25), T], 1);
  const under = sp([B, add2(lerp2(B, A, 0.5), [1, 0], 0.25), A], 1);
  const arm = cub(S, [S[0] + 0.45, S[1] + 7.6], [A[0] - 2.6, A[1] - 3.4], A);
  const outline = join(top, [B], under, rev(arm).slice(1));
  const { T2, B2, turn } = halfTurn(T, B, d, nIn);
  return { kind: 'half', outline, top, under, arm, T, B, T2, B2, d, nIn, turn, ang: Math.PI / 2 - al, al };
}
// the turn-up of a half sleeve: the hem folded back once on the outside (3.3 cm)
function halfTurn(T, B, d, nIn, tu = 3.3) {
  const T2 = add2(T, d, -tu), B2 = add2(B, d, -tu * 0.92);
  const turn = join(
    [add2(T2, nIn, -0.12)],
    quad(add2(T, d, -0.25), add2(add2(T, nIn, -0.16), d, 0.05), add2(T, nIn, 0.4)),
    [add2(B, nIn, -0.35)],
    quad(add2(B, nIn, -0.35), add2(add2(B, nIn, 0.1), d, 0.02), add2(B, d, -0.3)),
    [add2(B2, nIn, 0.1)],
  );
  return { T2, B2, turn };
}
// the end of a half sleeve on its own, entering from the top at 9 degrees (close-up)
function sleeveHalfDetail(m) {
  const al = (81 * Math.PI) / 180;
  const d = [Math.cos(al), Math.sin(al)];
  const nIn = [-Math.sin(al), Math.cos(al)];
  const wH = m.halfHem, up = 42;
  const T = [wH / 2, 0], B = add2(T, nIn, wH);
  const Tu = add2(add2(T, d, -up), nIn, -1.7), Bu = add2(add2(B, d, -up), nIn, 1.3);
  const top = sp([Tu, add2(add2(T, d, -up * 0.5), nIn, -0.8), add2(add2(T, d, -6), nIn, -0.12), T], 1);
  const under = sp([B, add2(add2(B, d, -6), nIn, 0.1), add2(add2(B, d, -up * 0.5), nIn, 0.6), Bu], 1);
  const outline = join(top, under);
  const { T2, B2, turn } = halfTurn(T, B, d, nIn);
  return { kind: 'half', outline, top, under, arm: null, T, B, T2, B2, d, nIn, turn, ang: Math.PI / 2 - al, al };
}
function mirrorSleeve(g) {
  const out = {};
  for (const [k, v] of Object.entries(g)) {
    if (k === 'C') out.C = (x, y) => { const p = g.C(x, y); return [-p[0], p[1]]; };
    else if (Array.isArray(v) && v.length && Array.isArray(v[0])) out[k] = mir(v);
    else if (Array.isArray(v) && v.length === 2 && typeof v[0] === 'number') out[k] = [-v[0], v[1]];
    else if (k === 'ang' || k === 'th') out[k] = -v;
    else out[k] = v;
  }
  return out;
}

// ---------------------------------------------------------------- collars (front view)
const BUTTON = { front: 0.575, collar: 0.5, point: 0.43, cuff: 0.575, gauntlet: 0.45, flap: 0.5 };

function collarFront(sc, st) {
  const R = {};
  const polar = (cy, r0 = 6) => ({ polar: true, cx: 0, cy, r0 });
  if (st.collar === 'spread' || st.collar === 'button-down') {
    const bd = st.collar === 'button-down';
    const roll = sp([[1.05, 5.05], [3.2, 4.75], [5.6, 3.95], [7.0, 2.6], [6.85, 0.9], [4.4, -0.15], [0, -0.4]], 1);
    const tip = bd ? [7.55, 11.35] : [9.55, 8.8];
    const outer = bd
      ? sp([[0, -2.0], [4.4, -1.85], [8.1, -0.85], [10.4, 1.4], [10.95, 4.7], [10.1, 8.4], tip], 1)
      : sp([[0, -2.0], [4.4, -1.85], [8.15, -0.85], [10.55, 1.3], [11.15, 4.0], [10.65, 6.6], tip], 1);
    const front = bd ? sp([tip, [5.0, 8.95], [2.55, 6.45], [1.05, 5.05]], 0.9) : sp([tip, [6.0, 7.2], [2.6, 5.7], [1.05, 5.05]], 0.9);
    const leafR = join(outer, front, roll);
    const leaf = leafR.concat(rev(mir(leafR)).slice(1, -1));
    const rollFull = join(mir(roll), rev(roll)); // left front end, over the back, right front end
    // inside of the neck: cavity bounded by the roll line, band inside at the back, band front
    const cav = join(roll, rev(mir(roll)).slice(1));
    const bandInTop = sp([[-6.9, 1.2], [-4.4, -0.15], [0, -0.4], [4.4, -0.15], [6.9, 1.2]], 1);
    const bandInBot = sp([[6.95, 2.25], [4.5, 1.45], [0, 1.35], [-4.5, 1.45], [-6.95, 2.25]], 1);
    const bandTop = sp([[-6.0, 3.6], [-3.0, 4.72], [0, 4.98], [3.0, 4.72], [6.0, 3.6]], 1);
    const bandBot = sp([[6.3, 4.95], [3.6, 7.0], [0, 7.62], [-3.6, 7.0], [-6.3, 4.95]], 1);
    sc.panel('cavity', cav, { z: 40, reverse: true, tint: 0.97, frame: { ox: 0, oy: 0, ang: 0 } });
    sc.panel('bandIn', join(bandInTop, bandInBot), { z: 41, reverse: true, tint: 0.97, frame: polar(3.0) });
    sc.panel('band', join(bandTop, bandBot), { z: 43, frame: polar(1.2, 6.5), h: { t: 0.12, soft: 0.05 } });
    sc.panel('leaf', leaf, { z: 46, frame: polar(2.2, 6.5), h: { t: 0.2, soft: 0.05 } });
    // the collar stands at the back and rolls over: a ridge along the roll line, highest at the back
    const nr = rollFull.length;
    let body = '';
    for (let i = 0; i < nr - 1; i += 2) {
      const p = rollFull[i], q = rollFull[Math.min(nr - 1, i + 3)];
      const t = Math.abs((i / (nr - 1)) * 2 - 1); // 0 at the back, 1 at the front ends
      const a = 0.25 + 0.75 * (1 - t * t);
      body += `<path d="M${p[0].toFixed(3)} ${p[1].toFixed(3)}L${q[0].toFixed(3)} ${q[1].toFixed(3)}" stroke="#fff" stroke-opacity="${a.toFixed(3)}" stroke-width="1.9" stroke-linecap="round"/>`;
    }
    sc.height(body, 0.75, 1.05, null);
    // leaf slopes down to its outer edge: a soft dome under the leaf
    sc.height(`<path d="${polyToD(leaf, true)}" fill="#fff"/>`, 0.6, 0.28, null);
    if (bd) {
      for (const s of [1, -1]) sc.fold(s > 0 ? bez([8.9, 1.8], [9.4, 5.6], [7.4, 9.6]) : mir(bez([8.9, 1.8], [9.4, 5.6], [7.4, 9.6])), 3.2, 0.32, 0.6, null);
    } else {
      for (const s of [1, -1]) sc.fold(s > 0 ? bez([9.3, 1.4], [9.8, 4.4], [8.6, 7.6]) : mir(bez([9.3, 1.4], [9.8, 4.4], [8.6, 7.6])), 2.6, 0.16, 0.55, null);
    }
    // the neck opening is deep
    sc.height(`<path d="${polyToD(cav, true)}" fill="#fff"/>`, 0.45, -0.5, null);
    sc.shade(`<path d="${polyToD(cav, true)}" fill="url(#gCav)"/>`, 0.5, 0.42);
    sc.shade(`<path d="${polyToD(join(bandInTop, bandInBot), true)}" fill="#fff"/>`, 0.35, 0.16);
    // top-stitching 0.6 cm in from the outer and front edges of the leaf
    const outerFront = join(outer, front);
    for (const s of [1, -1]) {
      const src = s > 0 ? outerFront : mir(outerFront);
      const st6 = offsetToward(resample(src, 0.1), 0.6, [0, 3]);
      sc.stitch(trim(st6, 0.05, 0.75));
    }
    // band: stitch along its top edge and the neck seam
    sc.stitch(offsetToward(sp([[-3.2, 4.7], [0, 4.98], [3.2, 4.7]], 1), 0.16, [0, 7]));
    sc.stitch(trim(offsetToward(bandBot, 0.16, [0, 4]), 1.2, 1.2));
    sc.seam(bandBot, { w: 0.22, amp: 0.02, groove: 0.03 });
    // band closure: the left end overlaps to the viewer's left; button at the centre front
    sc.seam(sp([[-1.18, 4.9], [-1.2, 6.1], [-1.15, 7.45]], 1), { w: 0.14, amp: 0.05, groove: 0.05 });
    sc.hole(0.32, 6.2, 1.35, 0);
    sc.button(0, 6.2, BUTTON.collar, { lift: 0.18 });
    if (bd) {
      for (const s of [1, -1]) {
        const tp = s > 0 ? tip : [-tip[0], tip[1]];
        const bx = tp[0] - s * 0.12, by = tp[1] - 1.45;
        sc.hole(bx, by - 0.12, 1.15, Math.PI / 2 - s * 0.12);
        sc.button(bx, by, BUTTON.point, { lift: 0.12 });
      }
    }
    R.placketTop = 7.55;
    R.firstButton = 15.6;
    R.nButtons = 6;
    R.box = { x0: -11.5, y0: -2.2, x1: 11.5, y1: bd ? 12 : 9.5 };
  } else if (st.collar === 'band') {
    const topF = sp([[7.25, 0.75], [6.3, 3.0], [3.6, 4.35], [0, 4.78]], 1);
    const botF = sp([[7.55, 1.15], [6.65, 3.85], [3.8, 6.55], [0, 7.62]], 1);
    const topB = sp([[-7.25, 0.75], [-4.6, -0.95], [0, -1.3], [4.6, -0.95], [7.25, 0.75]], 1);
    const botB = sp([[7.0, 1.65], [4.5, 1.15], [0, 1.05], [-4.5, 1.15], [-7.0, 1.65]], 1);
    const ft = join(mir(topF), rev(topF)); // top edge, left side to right side
    const fb = join(botF, rev(mir(botF))); // neck seam, right side to left side
    const bandFront = join(ft, fb);
    const cav = join(topB, rev(ft));
    sc.panel('cavity', cav, { z: 40, reverse: true, tint: 0.97 });
    sc.panel('bandIn', join(topB, botB), { z: 41, reverse: true, tint: 0.97, frame: polar(4.5, 6.5) });
    sc.panel('band', bandFront, { z: 46, frame: polar(1.5, 6.5), h: { t: 0.2, soft: 0.05 } });
    const ring = join(mir(topF), rev(topF));
    sc.height(`<path d="${polyToD(topB)}" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>`, 0.6, 0.95, null);
    sc.height(`<path d="${polyToD(ring)}" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>`, 0.5, 0.42, null);
    sc.height(`<path d="${polyToD(cav, true)}" fill="#fff"/>`, 0.45, -0.5, null);
    sc.shade(`<path d="${polyToD(cav, true)}" fill="url(#gCav)"/>`, 0.5, 0.42);
    sc.shade(`<path d="${polyToD(join(topB, botB), true)}" fill="#fff"/>`, 0.35, 0.14);
    sc.stitch(trim(offsetToward(ring, 0.16, [0, 8]), 0.5, 0.5));
    sc.stitch(trim(offsetToward(join(botF, rev(mir(botF))), 0.18, [0, 3]), 0.8, 0.8));
    sc.seam(join(botF, rev(mir(botF))), { w: 0.22, amp: 0.02, groove: 0.03 });
    sc.seam(sp([[-1.2, 4.75], [-1.22, 6.2], [-1.16, 7.5]], 1), { w: 0.14, amp: 0.05, groove: 0.05 });
    sc.hole(0.32, 6.2, 1.35, 0);
    sc.button(0, 6.2, BUTTON.collar, { lift: 0.18 });
    R.placketTop = 7.6;
    R.firstButton = 15.6;
    R.nButtons = 6;
    R.box = { x0: -9, y0: -1.6, x1: 9, y1: 8 };
  } else {
    // camp (Cuban) collar: one-piece collar and lapel, open neck, top button at the break
    const brk = 20.6;
    const rollBack = sp([[0, -0.7], [4.4, -0.45], [6.9, 0.9], [7.45, 3.0]], 1);
    const foldR = sp([[7.45, 3.0], [6.7, 7.2], [4.7, 12.0], [1.6, 17.0], [-1.6, brk]], 0.9);
    const outerR = sp([[0, -1.95], [4.9, -1.75], [9.4, -0.45], [12.45, 2.9], [13.35, 6.7], [12.95, 9.75]], 1);
    const notch = [[12.95, 9.75], [10.65, 10.05], [11.55, 11.75]];
    const lapelR = sp([[11.55, 11.75], [9.0, 14.4], [5.3, 17.3], [1.4, 19.5], [-1.6, brk]], 0.9);
    // the right piece (on top) runs a little past the centre back so the two pieces never leave a gap
    const rightPiece = join([[-0.5, -1.95]], outerR, notch, lapelR, rev(foldR), rev(rollBack), [[-0.5, -0.7]]);
    const leftPiece = mir(join(outerR, notch, lapelR, rev(foldR), rev(rollBack)));
    const cav = join(rev(mir(rollBack)), rollBack.slice(1), foldR.slice(1), rev(mir(foldR)).slice(0, -1));
    const inTop = sp([[-6.9, 0.9], [-4.4, -0.45], [0, -0.7], [4.4, -0.45], [6.9, 0.9]], 1);
    const inBot = sp([[7.25, 2.7], [4.6, 1.65], [0, 1.5], [-4.6, 1.65], [-7.25, 2.7]], 1);
    sc.panel('cavity', cav, { z: 40, reverse: true, tint: 0.98 });
    sc.panel('bandIn', join(inTop, inBot), { z: 41, reverse: true, tint: 0.97, frame: polar(4.5, 6.5) });
    sc.panel('leafL', leftPiece, { z: 45, frame: polar(4.2, 7), h: { t: 0.16, soft: 0.05 } });
    sc.panel('leafR', rightPiece, { z: 46, frame: polar(4.2, 7), h: { t: 0.2, soft: 0.05 } });
    sc.height(`<path d="${polyToD(rollBack.concat(mir(rollBack).reverse()))}" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/>`, 0.6, 0.8, null);
    for (const s of [1, -1]) {
      const f = s > 0 ? foldR : mir(foldR);
      sc.fold(f, 2.0, 0.42, 0.45, null, 0.5);
    }
    sc.height(`<path d="${polyToD(cav, true)}" fill="#fff"/>`, 0.5, -0.45, null);
    sc.shade(`<path d="${polyToD(cav, true)}" fill="url(#gCavV)"/>`, 0.6, 0.3);
    sc.shade(`<path d="${polyToD(join(inTop, inBot), true)}" fill="#fff"/>`, 0.35, 0.12);
    for (const [o, l, s] of [[outerR, lapelR, 1], [mir(outerR), mir(lapelR), -1]]) {
      const so = offsetToward(resample(o, 0.1), 0.6, [0, 6]);
      sc.stitch(trim(so, polyLength(so) * 0.3, 0.7));
      const sl = offsetToward(resample(l, 0.1), 0.6, [s * 6, 8]);
      sc.stitch(trim(sl, 0.7, s > 0 ? 1.6 : 4.5));
    }
    sc.seam([[10.65, 10.05], [8.4, 7.3]], { w: 0.2, amp: 0.02, groove: 0.04 });
    sc.seam([[-10.65, 10.05], [-8.4, 7.3]], { w: 0.2, amp: 0.02, groove: 0.04 });
    R.placketTop = brk;
    R.firstButton = brk + 0.9;
    R.nButtons = 6;
    R.cuban = true;
    R.box = { x0: -14, y0: -2.2, x1: 14, y1: brk + 2 };
  }
  return R;
}

// ---------------------------------------------------------------- pockets
function pocketPts(x0, y0, w, h, shape) {
  const x1 = x0 + w, y1 = y0 + h;
  if (shape === 'mitre') {
    const c = 1.35;
    return [[x0, y0], [x1, y0], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c]];
  }
  if (shape === 'point') return [[x0, y0], [x1, y0], [x1, y1 - 1.7], [(x0 + x1) / 2, y1], [x0, y1 - 1.7]];
  const r = shape === 'round' ? 2.1 : 0.35;
  return join([[x0, y0], [x1, y0], [x1, y1 - r]], quad([x1, y1 - r], [x1, y1], [x1 - r, y1]), [[x0 + r, y1]], quad([x0 + r, y1], [x0, y1], [x0, y1 - r]));
}
function addPatch(sc, id, pts, x0, y0, w, h, frame, hemDepth = 2.4) {
  sc.panel(id, pts, { z: 20, frame, h: { t: 0.11, soft: 0.05 } });
  // edge stitch round the sides and bottom (open at the top)
  const ring = resample(pts.slice(1).concat([pts[0]]), 0.08);
  const e1 = offsetToward(ring, 0.16, [x0 + w / 2, y0 + h / 2]);
  sc.stitch(trim(e1, 0.1, 0.1));
  sc.stitch([[x0 + 0.16, y0 + hemDepth], [x0 + w - 0.16, y0 + hemDepth]]);
  for (const [cx, s] of [[x0, 1], [x0 + w, -1]]) {
    sc.stitch([[cx + s * 0.16, y0 + 0.2], [cx + s * 0.95, y0 + 0.2], [cx + s * 0.16, y0 + 1.05]], { len: 0.14, gap: 0.04 });
  }
  // the pocket mouth gapes a little: a shadow line under the top edge, and a soft sag
  sc.shade(`<path d="M${x0 + 0.4} ${y0 + 0.04}L${x0 + w - 0.4} ${y0 + 0.04}" stroke="#fff" stroke-width="0.22"/>`, 0.1, 0.1);
  sc.fold([[x0 + 1.2, y0 + h * 0.55], [x0 + w * 0.5, y0 + h * 0.62], [x0 + w - 1.2, y0 + h * 0.55]], 3.2, 0.06, 0.6, null);
}
function addPockets(sc, st, m, frame) {
  const boxy = st.fit === 'boxy';
  if (st.pocket === 'patch') {
    const w = boxy ? 12.4 : 12.0, h = boxy ? 13.6 : 14.0;
    const x0 = boxy ? 5.9 : 5.3, y0 = boxy ? 23.2 : 20.6;
    addPatch(sc, 'pocket', pocketPts(x0, y0, w, h, st.pocketShape), x0, y0, w, h, frame);
  } else if (st.pocket === 'two-flap') {
    for (const s of [1, -1]) {
      const w = 12.0, h = 14.2, y0 = 20.4;
      const x0 = s > 0 ? 4.7 : -4.7 - w;
      const pts = pocketPts(x0, y0, w, h, 'mitre');
      addPatch(sc, 'pocket' + s, pts, x0, y0, w, h, frame, 0);
      const cx = x0 + w / 2;
      // centre box pleat
      sc.seam([[cx - 1.5, y0 + 5.0], [cx - 1.5, y0 + h - 0.25]], { w: 0.1, amp: 0.02, groove: 0.05 });
      sc.seam([[cx + 1.5, y0 + 5.0], [cx + 1.5, y0 + h - 0.25]], { w: 0.1, amp: 0.02, groove: 0.05 });
      sc.stitch([[cx - 1.66, y0 + 5.2], [cx - 1.66, y0 + h - 0.35]], { len: 0.2 });
      sc.stitch([[cx + 1.66, y0 + 5.2], [cx + 1.66, y0 + h - 0.35]], { len: 0.2 });
      // pointed flap
      const fx0 = x0 - 0.25, fx1 = x0 + w + 0.25, fy0 = y0 - 1.6, fy1 = y0 + 3.6, fyp = y0 + 5.2;
      const flap = [[fx0, fy0], [fx1, fy0], [fx1, fy1], [cx, fyp], [fx0, fy1]];
      sc.panel('flap' + s, flap, { z: 22, frame, h: { t: 0.14, soft: 0.04 } });
      const fe = resample(flap.slice(1).concat([flap[0]]), 0.08);
      sc.stitch(trim(offsetToward(fe, 0.16, [cx, fy0 + 2]), 0.1, 0.1));
      sc.stitch(trim(offsetToward(fe, 0.72, [cx, fy0 + 2]), 0.8, 0.8));
      sc.seam([[fx0 + 0.1, fy0 + 0.02], [fx1 - 0.1, fy0 + 0.02]], { w: 0.25, amp: 0.03, groove: 0.04 });
      sc.hole(cx, fyp - 1.55, 1.3, Math.PI / 2);
      sc.button(cx, fyp - 1.4, BUTTON.flap, { lift: 0.16 });
      sc.shade(`<path d="${polyToD([[fx0, fy1 + 0.12], [cx, fyp + 0.12], [fx1, fy1 + 0.12]])}" stroke="#fff" stroke-width="0.35" fill="none"/>`, 0.18, 0.14);
    }
  }
}

// ---------------------------------------------------------------- folds
function stiffness(st) {
  return { denim: 1.35, linen: 1.0, oxford: 1.05, chambray: 0.95, poplin: 0.85 }[st.fabric] ?? 1;
}
function bodyFolds(sc, st, m, r, back) {
  const k = stiffness(st);
  const wk = st.fabric === 'denim' ? 1.35 : 1;
  const F = (pts, w, amp, blur) => sc.fold(pts, w * wk, amp * k * 1.75, blur * wk * 0.88, 'body');
  const [Ax, Ay] = m.A;
  const cf = m.cf + (back ? m.backDrop : 0);
  for (const s of [1, -1]) {
    const X = (x) => s * x;
    // drag folds from under the arm towards the middle of the body
    for (let i = 0; i < 3; i++) {
      const y0 = Ay + 2.5 + i * 4.2 + r.range(-0.8, 0.8);
      const len = r.range(9, 15);
      const ang = ((r.range(28, 44) + i * 5) * Math.PI) / 180;
      const a0 = [X(Ax - 1.2), y0];
      const a2 = [X(Ax - 1.2 - Math.cos(ang) * len), y0 + Math.sin(ang) * len * 0.75];
      const a1 = [(a0[0] + a2[0]) / 2 + r.range(-0.6, 0.6), (a0[1] + a2[1]) / 2 - r.range(0.3, 1.1)];
      F(bez(a0, a1, a2), r.range(1.5, 2.3), (i === 1 ? -1 : 1) * r.range(0.12, 0.2), 0.5);
    }
    // long soft folds down the body
    F(bez([X(Ax - 4.2), Ay + 6], [X(Ax - 5.6), 44], [X(Ax - 4.4), cf - 8]), 4.6, 0.22, 1.5);
    F(bez([X(Ax - 9.5), 31], [X(Ax - 10.6), 48], [X(Ax - 9.2), cf - 6]), 3.8, -0.14, 1.3);
    F(bez([X(6.5), 30], [X(7.2), 47], [X(6.0), cf - 10]), 3.2, 0.1, 1.2);
    // hem flutes
    for (let i = 0; i < 2; i++) {
      const x = 8 + i * 8.5 + r.range(-1.5, 1.5);
      const yb = st.hem === 'curved' ? cf - 2.0 - Math.pow(x / 26, 2.3) * 10 : cf - 1.5;
      F([[X(x + r.range(-0.8, 0.8)), yb - r.range(6, 9)], [X(x + r.range(-1, 1)), yb + 2.5]], r.range(2.0, 2.8), (i ? -1 : 1) * r.range(0.06, 0.09), 0.7);
    }
    // shoulder
    F(bez([X(9), 2.8], [X(15), 5.8], [X(21), 7.6]), 2.4, 0.08, 0.7);
  }
  // soft ripples at the waist, running in from the sides and dying out before the placket
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1;
    const y = 41 + i * 6 + r.range(-2, 2);
    F(bez([s * (m.W[0] - 2), y + r.range(-1, 1)], [s * r.range(12, 15), y + r.range(1, 2.5)], [s * r.range(4, 7), y + r.range(3, 5)]), r.range(3, 4), r.range(0.05, 0.07), 1.0);
  }
  if (st.fabric === 'linen') linenCreases(sc, r, 75, { x0: -m.W[0] + 1, x1: m.W[0] - 1, y0: 9, y1: cf - 2 }, 'body');
}
function linenCreases(sc, r, n, box, clip) {
  const parts = [];
  for (let i = 0; i < n; i++) {
    const x = r.range(box.x0, box.x1), y = r.range(box.y0, box.y1);
    const ang = r.range(-0.55, 0.55) + (r() < 0.3 ? Math.PI / 2 : 0);
    const len = r.range(2.2, 8);
    const p0 = [x - (Math.cos(ang) * len) / 2, y - (Math.sin(ang) * len) / 2];
    const p2 = [x + (Math.cos(ang) * len) / 2, y + (Math.sin(ang) * len) / 2];
    const p1 = [x + r.range(-0.5, 0.5), y + r.range(-0.5, 0.5)];
    parts.push({ d: lens(bez(p0, p1, p2, 10), r.range(0.22, 0.45), 0.6), s: r() < 0.5 ? 1 : -1, a: r.range(0.6, 1) });
  }
  for (const sign of [1, -1]) {
    const body = parts.filter((p) => p.s === sign).map((p) => `<path d="${p.d}" fill="#fff" fill-opacity="${p.a.toFixed(3)}"/>`).join('');
    sc.height(body, 0.08, sign * 0.075, clip);
  }
}
function sleeveFolds(sc, st, g, r, clip, s) {
  const k = stiffness(st);
  const wk = st.fabric === 'denim' ? 1.3 : 1;
  const F = (pts, w, amp, blur, taper) => sc.fold(pts, w * wk, amp * k * 1.6, blur * wk * 0.9, clip, taper);
  if (g.kind === 'full') {
    // sleeve local: x across from the inner edge (0) to the outer edge (cw), y up from the cuff top
    const at = (x, y) => add2(add2(g.I2, g.nOut, x), g.d, -y);
    // the sleeve is a flattened tube: soft swell along its middle
    F([at(7.0, 46), at(6.6, 24), at(6.2, 3)], 8.5, 0.3, 2.2, 0.6);
    // the cap is tucked under: a diagonal fold from the shoulder towards the inner edge
    F([at(9.4, 50.5), at(6.5, 44), at(3.0, 36.5)], 2.2, 0.36, 0.45, 0.7);
    F([at(10.0, 47.5), at(7.6, 41.5), at(4.4, 34)], 1.8, -0.2, 0.55, 0.7);
    // diagonal ripples down the forearm
    for (let i = 0; i < 3; i++) {
      const y = 28 - i * 8.5 + r.range(-1.5, 1.5);
      F([at(12.0, y + r.range(1, 3)), at(6.5, y - r.range(0, 1.5)), at(0.6, y - r.range(2, 4.5))], r.range(1.5, 2.3), (i % 2 ? -1 : 1) * r.range(0.12, 0.2), 0.5, 0.8);
    }
    // the sleeve bunches above the cuff
    for (let i = 0; i < 4; i++) {
      const y = 1.6 + i * 1.7 + r.range(-0.3, 0.3);
      const x0 = r.range(1.2, 4.5), x1 = r.range(7.5, 11);
      F([at(x0, y + r.range(-0.4, 0.4)), at((x0 + x1) / 2, y + r.range(0.2, 0.7)), at(x1, y + r.range(-0.4, 0.4))], r.range(0.8, 1.2), (i % 2 ? -1 : 1) * r.range(0.07, 0.12), 0.28, 0.8);
    }
    if (st.fabric === 'linen') {
      const pts = [];
      for (let i = 0; i < 26; i++) pts.push(at(r.range(1, 11), r.range(3, 44)));
      const box = { x0: 0, x1: 0, y0: 0, y1: 0 };
      void box;
      const parts = [];
      for (const c of pts) {
        const ang = Math.atan2(g.d[1], g.d[0]) + Math.PI / 2 + r.range(-0.7, 0.7);
        const len = r.range(2, 5.5);
        const p0 = [c[0] - (Math.cos(ang) * len) / 2, c[1] - (Math.sin(ang) * len) / 2];
        const p2 = [c[0] + (Math.cos(ang) * len) / 2, c[1] + (Math.sin(ang) * len) / 2];
        parts.push({ d: lens(bez(p0, [c[0] + r.range(-0.4, 0.4), c[1] + r.range(-0.4, 0.4)], p2, 10), r.range(0.22, 0.42), 0.6), s: r() < 0.5 ? 1 : -1 });
      }
      for (const sign of [1, -1]) sc.height(parts.filter((p) => p.s === sign).map((p) => `<path d="${p.d}" fill="#fff"/>`).join(''), 0.08, sign * 0.07, clip);
    }
  } else {
    const at = (a, b) => add2(add2(g.T, g.d, -a), g.nIn, b); // a back from the hem along the sleeve, b across from the top edge
    F([at(19, 8.5), at(10, 9.2), at(2, 9)], 9, 0.25, 2.0, 0.6);
    F([at(17, 1.5), at(11, 6), at(6.5, 13)], 2.0, 0.2, 0.5, 0.7);
    F([at(13, 2), at(8, 7.5), at(5, 15)], 1.8, -0.14, 0.5, 0.7);
    F([at(21, 12), at(16, 14.5), at(12, 17.5)], 2.0, 0.16, 0.5, 0.7);
    if (st.fabric === 'linen') linenCreases(sc, r, 12, { x0: Math.min(g.T[0], g.B[0]) - 4, x1: Math.max(g.T[0], g.B[0]), y0: g.T[1] - 12, y1: g.B[1] }, clip);
  }
  void s;
}

// a sleeve with its cuff (full) or turn-up (half), stitching and folds
function addSleeve(sc, st, g, k, s, r) {
    const fr = g.kind === 'full' ? { ox: g.I2[0], oy: g.I2[1], ang: s > 0 ? -g.th : g.th } : { ox: g.T[0], oy: g.T[1], ang: s > 0 ? -(Math.PI / 2 - g.al) : Math.PI / 2 - g.al };
  sc.panel('sleeve' + k, g.outline, { z: 30, frame: fr, base: true });
  if (g.kind === 'full') {
    const cfr = { ox: g.I2[0], oy: g.I2[1], ang: fr.ang + Math.PI / 2 };
    sc.panel('cuff' + k, g.cuff, { z: 34, frame: cfr, h: { t: 0.16, soft: 0.05 } });
    sc.height(`<path d="${polyToD(g.cuff, true)}" fill="#fff"/>`, 0.35, 0.12, null);
    // cuff stitching: 0.6 cm round the cuff edges, edge stitch along the cuff seam
    const C = g.C, cw = g.cw, ch = g.ch;
    const sx = (x) => x;
    sc.stitch([C(sx(0.45), ch - 0.6), C(sx(cw - 0.45), ch - 0.6)], { cuff: true });
    sc.stitch([C(sx(0.35), 0.17), C(sx(cw - 0.35), 0.17)], { len: 0.2 });
    sc.seam([C(0.1, 0), C(cw - 0.1, 0)], { w: 0.3, amp: 0.035, groove: 0.04 });
  } else {
    const tfr = { ox: g.T[0], oy: g.T[1], ang: fr.ang };
    sc.panel('turn' + k, g.turn, { z: 34, frame: tfr, h: { t: 0.13, soft: 0.05 } });
    const T2 = g.T2, B2 = g.B2;
    sc.seam([lerp2(T2, B2, 0.01), lerp2(T2, B2, 0.99)], { w: 0.3, amp: 0.04, groove: 0.05 });
    const dd = g.d;
    sc.stitch([add2(lerp2(T2, B2, 0.03), dd, 0.45), add2(lerp2(T2, B2, 0.97), dd, 0.45)]);
    sc.stitch([add2(lerp2(g.T, g.B, 0.03), dd, -0.35), add2(lerp2(g.T, g.B, 0.97), dd, -0.35)], { len: 0.2 });
    sc.shade(`<path d="${polyToD([add2(T2, dd, 0.08), add2(B2, dd, 0.08)])}" stroke="#fff" stroke-width="0.3"/>`, 0.12, 0.12);
  }
  sleeveFolds(sc, st, g, r, 'sleeve' + k, s);
}

// ---------------------------------------------------------------- the scene
export function buildScene(stIn, pose, seedKey = 'shirt') {
  const st = resolveStyle(stIn);
  const back = pose === 'back';
  const sc = new Scene(st, pose, hashStr(seedKey + ':' + pose + ':scene'));
  const r = rng(hashStr(seedKey + ':folds:' + pose));
  const m = measures(st);
  sc.m = m;
  const bodyFrame = { ox: st.stripe ? -st.stripe.width / 20 : 0, oy: 0, ang: 0 };
  const yokeFrame = { ox: 0, oy: 0.4, ang: Math.PI / 2 };
  if (pose === 'cuff') {
    // the close-up: one sleeve on its own, entering from the top at about 9 degrees
    const g = st.sleeve === 'full' ? sleeveFull(m, st, 9, true) : sleeveHalfDetail(m);
    addSleeve(sc, st, g, 'R', 1, r);
    if (g.kind === 'full') backSleeveDetails(sc, st, g, 'R', 1);
    else sc.anchors.hem = { T: g.T, B: g.B, d: g.d };
    sc.bbox = bboxOf(sc.panels.map((p) => p.pts));
    sc.sleeves = { R: g };
    return sc;
  }

  const h = bodyHalf(m, st, back);
  const body = fullOutline(h);
  sc.panel('body', body, { z: 10, frame: bodyFrame, base: true });
  sc.outline = body;
  // the back hangs a little longer than the front: on the front view it shows below the hem
  if (!back && st.hem === 'curved') {
    const hb = bodyHalf(m, st, true);
    const hbFull = join(mir(rev(hb.hem)), hb.hem.slice(1));
    const hfFull = join(mir(rev(h.hem)), h.hem.slice(1));
    sc.panel('backHem', join(hbFull, rev(hfFull).slice(1, -1)), { z: 2, frame: bodyFrame, base: true, tint: 0.97, reverse: true });
    sc.stitch(trim(offsetToward(resample(hbFull, 0.1), 0.5, [0, 40]), 14, 14));
  }

  // sleeves
  const gR = st.sleeve === 'full' ? (pose === 'flat' ? sleeveFull(m, st, 20, false, true) : sleeveFull(m, st)) : sleeveHalf(m, st);
  const gL = mirrorSleeve(gR);
  const sleeves = [['R', gR, 1], ['L', gL, -1]];
  for (const [k, g, s] of sleeves) addSleeve(sc, st, g, k, s, r);
  // armhole seams, top-stitched on the body side
  for (const [, g, s] of sleeves) {
    const arm = g.arm;
    if (!arm) continue;
    const visible = g.kind === 'full' ? arm.slice(0, g.iP + 1) : arm;
    sc.seam(visible, { w: 0.5, amp: 0.045, groove: 0.03 });
    sc.stitch(trim(offsetToward(visible, 0.6, [0, 18]), 0.3, 0.3));
    void s;
  }
  // hem: narrow double-turned hem
  const hemFull = join(mir(rev(h.hem)), h.hem.slice(1));
  sc.stitch(trim(offsetToward(resample(hemFull, 0.1), 0.55, [0, 40]), 0.5, 0.5));
  sc.seam(hemFull, { w: 1.1, amp: 0.035, groove: 0 });
  // side gussets (curved hem) or vents (straight hem)
  for (const s of [1, -1]) {
    const [hx, hy] = m.Hs;
    const X = (x) => s * x;
    if (st.hem === 'curved') {
      const g = [[X(hx + 0.02), hy - 2.1], [X(hx + 0.12), hy + 0.05], [X(hx - 1.85), hy + 0.75]];
      sc.panel('gusset' + s, g, { z: 12, frame: bodyFrame, h: { t: 0.05, soft: 0.03 } });
      sc.stitch([[X(hx - 0.25), hy - 1.6], [X(hx - 1.4), hy + 0.42]], { len: 0.14, gap: 0.045 });
    } else {
      sc.seam([[X(hx - 0.1), hy - 6.2], [X(hx - 0.05), hy + 0.1]], { w: 0.12, amp: -0.05, groove: 0.06 });
      sc.stitch([[X(hx - 0.85), hy - 6.4], [X(hx - 0.08), hy - 6.4]], { len: 0.08, gap: 0.015, w: 0.08 });
    }
  }
  bodyFolds(sc, st, m, r, back);

  if (!back) {
    // the yoke comes forward over the shoulder: a narrow strip with the grain across
    for (const s of [1, -1]) {
      const X = (p) => [s * p[0], p[1]];
      const top = h.shoulder.map(X);
      const seam = sp([[m.S[0] + 0.15, m.S[1] + 1.55], [15.5, 3.75], [m.NP[0] + 0.6, 1.85]], 1).map(X);
      sc.panel('yokeF' + s, join(top, [X([m.S[0] + 0.15, m.S[1] + 1.55])], seam, [X([m.NP[0] - 0.2, 0.25])]), { z: 14, frame: yokeFrame, h: { t: 0.03, soft: 0.04 } });
      sc.seam(seam, { w: 0.45, amp: 0.04, groove: 0.03 });
      sc.stitch(trim(offsetToward(seam, 0.16, [0, -5]), 0.3, 1.0));
    }
    const C = collarFront(sc, st, m);
    sc.anchors.collar = C.box;
    // placket and buttons
    const pl = m.placket;
    const cfY = m.cf;
    const lastB = cfY - (st.hem === 'curved' ? 10.6 : 8.2);
    const step = (lastB - C.firstButton) / (C.nButtons - 1);
    if (!C.cuban) {
      const top = C.placketTop;
      const plk = [[-pl, top], [pl, top], [pl, cfY - 0.02], [-pl, cfY + 0.02]];
      sc.panel('placket', plk, { z: 24, frame: bodyFrame, h: { t: 0.09, soft: 0.05 } });
      for (const x of [-pl + 0.6, pl - 0.6]) sc.stitch([[x, top + 0.25], [x, cfY - 0.55]]);
      sc.seam([[pl + 0.02, top], [pl + 0.02, cfY - 0.4]], { w: 0.12, amp: 0, groove: 0.05 });
    } else {
      const top = C.placketTop;
      const ed = [[-pl, top], [pl, top + 0.4], [pl, cfY], [-pl, cfY]];
      sc.panel('placket', ed, { z: 24, frame: bodyFrame, h: { t: 0.05, soft: 0.05 } });
      sc.stitch([[-pl + 0.18, top + 0.4], [-pl + 0.18, cfY - 0.55]]);
    }
    // the placket ripples a little between the buttons
    for (let i = 0; i < C.nButtons - 1; i++) {
      const y = C.firstButton + (i + 0.5) * step;
      sc.fold([[-pl - 0.4, y - 1.4], [-pl - 2.6, y + 1.8]], 1.0, 0.05, 0.3, 'body');
      sc.fold([[pl + 0.3, y - 1.0], [pl + 2.4, y + 2.0]], 0.9, -0.04, 0.3, 'body');
    }
    for (let i = 0; i < C.nButtons; i++) {
      const y = C.firstButton + i * step;
      sc.hole(0, y + 0.06, 1.6, Math.PI / 2);
      sc.button(0, y, BUTTON.front);
    }
    addPockets(sc, st, m, bodyFrame);
    const cr = sleeves[0][1];
    sc.anchors.sleeveHem = cr.kind === 'half' ? { T: cr.T, B: cr.B, d: cr.d } : null;
  } else {
    buildBack(sc, st, m, r, h, sleeves, bodyFrame, yokeFrame);
  }
  const all = sc.panels.map((p) => p.pts);
  sc.bbox = bboxOf(all);
  sc.sleeves = { R: gR, L: gL };
  return sc;
}

// ---------------------------------------------------------------- back view
function buildBack(sc, st, m, r, h, sleeves, bodyFrame, yokeFrame) {
  const yokeY = 11.6;
  // yoke: from the yoke seam up to the shoulders and the back neck
  const xArm = xAt(h.armhole, 10.9) ?? m.S[0] + 0.6;
  const seamR = sp([[0, yokeY], [8, yokeY - 0.05], [16, yokeY - 0.4], [xArm, 10.9]], 1);
  const armTop = h.armhole.filter((p) => p[1] <= 10.9);
  const right = join(seamR, rev(armTop), rev(h.shoulder), rev(h.neckBack));
  const yokePts = right.concat(rev(mir(right)).slice(1, -1));
  sc.panel('yoke', yokePts, { z: 14, frame: yokeFrame, h: { t: 0.07, soft: 0.05 } });
  const seam = join(rev(mir(seamR)), seamR.slice(1));
  sc.seam(seam, { w: 0.5, amp: 0.075, groove: 0.05 });
  sc.stitch(trim(offsetToward(seam, 0.16, [0, 3]), 0.4, 0.4));
  // pleats below the yoke
  if (st.backPleat === 'box') {
    const w = 1.7, Lp = 17;
    for (const s of [1, -1]) {
      // the pleat's folded edge: pressed under the yoke, released lower down
      const edge = bez([s * w, yokeY + 0.05], [s * (w + 0.12), yokeY + Lp * 0.5], [s * (w + 0.5), yokeY + Lp]);
      sc.height(`<path d="${wedge(edge, 0.5, 0.8)}" fill="#fff"/>`, 0.08, 0.1, 'body');
      sc.height(`<path d="${wedge(bez([s * (w + 0.5), yokeY + 0.05], [s * (w + 0.65), yokeY + Lp * 0.5], [s * (w + 1.1), yokeY + Lp]), 1.0, 1.1)}" fill="#fff"/>`, 0.3, -0.07, 'body');
      sc.shade(`<path d="${wedge(bez([s * (w + 0.32), yokeY + 0.05], [s * (w + 0.47), yokeY + Lp * 0.5], [s * (w + 0.9), yokeY + Lp * 0.85]), 0.5, 1.4)}" fill="#fff"/>`, 0.12, 0.16);
    }
    sc.fold([[0, yokeY + 0.2], [0, yokeY + 30]], 3.4, 0.08, 0.6, 'body', 0.5);
    if (st.lockerLoop) {
      const lp = join([[-0.42, yokeY - 0.12], [0.42, yokeY - 0.12], [0.42, yokeY + 2.9]], quad([0.42, yokeY + 2.9], [0, yokeY + 3.55], [-0.42, yokeY + 2.9]));
      sc.panel('loop', lp, { z: 16, frame: { ox: 0, oy: 0, ang: 0 }, h: { t: 0.12, soft: 0.04 } });
      sc.stitch([[-0.27, yokeY + 0.2], [-0.27, yokeY + 2.85]], { len: 0.16, gap: 0.05, w: 0.035 });
      sc.stitch([[0.27, yokeY + 0.2], [0.27, yokeY + 2.85]], { len: 0.16, gap: 0.05, w: 0.035 });
    }
  } else if (st.backPleat === 'side') {
    for (const s of [1, -1]) {
      const x = s * 15.2;
      sc.fold(bez([x, yokeY - 0.2], [x + s * 0.4, yokeY + 8], [x + s * 1.4, yokeY + 20]), 0.45, 0.09, 0.1, 'body', 0.4);
      sc.shade(`<path d="${lens(bez([x + s * 0.32, yokeY - 0.2], [x + s * 0.75, yokeY + 8], [x + s * 1.8, yokeY + 20]), 0.4, 0.35)}" fill="#fff"/>`, 0.1, 0.2);
    }
  }
  // collar from behind
  const polar = (cy, r0) => ({ polar: true, cx: 0, cy, r0 });
  if (st.collar === 'band') {
    const top = sp([[-7.5, 0.35], [-4.8, -1.35], [0, -1.7], [4.8, -1.35], [7.5, 0.35]], 1);
    const bot = sp([[7.8, 1.55], [4.8, 1.12], [0, 1.2], [-4.8, 1.12], [-7.8, 1.55]], 1);
    const pts = join(top, quad(top[top.length - 1], [8.0, 0.8], bot[0]), bot, quad(bot[bot.length - 1], [-8.0, 0.8], top[0]));
    sc.panel('collarBack', pts, { z: 46, frame: polar(7, 7), h: { t: 0.4, soft: 0.12 } });
    sc.stitch(trim(offsetToward(top, 0.16, [0, 3]), 0.5, 0.5));
    sc.stitch(trim(offsetToward(bot, 0.18, [0, -3]), 0.5, 0.5));
    sc.height(`<path d="${polyToD(pts, true)}" fill="#fff"/>`, 0.4, 0.3, null);
    sc.anchors.collar = { x0: -9, y0: -2, x1: 9, y1: 3 };
  } else {
    const cub2 = st.collar === 'cuban';
    const top = cub2 ? sp([[-9.4, 1.3], [-6.6, -0.95], [0, -1.5], [6.6, -0.95], [9.4, 1.3]], 1) : sp([[-8.5, 0.75], [-5.6, -1.3], [0, -1.75], [5.6, -1.3], [8.5, 0.75]], 1);
    const bot = cub2 ? sp([[12.9, 5.3], [7.0, 4.25], [0, 4.45], [-7.0, 4.25], [-12.9, 5.3]], 1) : sp([[10.0, 3.3], [5.8, 2.75], [0, 2.95], [-5.8, 2.75], [-10.0, 3.3]], 1);
    const eR = cub2 ? [[9.4, 1.3], [11.6, 2.9], [12.9, 5.3]] : [[8.5, 0.75], [9.6, 1.8], [10.0, 3.3]];
    const pts = join(top, sp(eR, 1), bot, sp(mir(rev(eR)), 1));
    sc.panel('collarBack', pts, { z: 46, frame: polar(8, 8), h: { t: 0.42, soft: 0.12 } });
    const st6 = offsetToward(resample(join(sp(eR, 1), bot, sp(mir(rev(eR)), 1)), 0.1), 0.6, [0, -1]);
    sc.stitch(trim(st6, 1.2, 1.2));
    sc.height(`<path d="${polyToD(top)}" fill="none" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/>`, 0.45, 0.55, null);
    sc.height(`<path d="${polyToD(pts, true)}" fill="#fff"/>`, 0.45, 0.25, null);
    sc.anchors.collar = { x0: -13, y0: -2, x1: 13, y1: 5.5 };
  }
  // sleeves: plackets, pleats and the single-button cuff
  for (const [k, g, s] of sleeves) if (g.kind === 'full') backSleeveDetails(sc, st, g, k, s);
  for (const [, g] of sleeves) {
    if (g.kind === 'half' && !sc.anchors.sleeveHem) sc.anchors.sleeveHem = { T: g.T, B: g.B, d: g.d };
  }
}

// the back of a long sleeve: tower placket with its button, two pleats, the closed cuff
function backSleeveDetails(sc, st, g, k, s) {
    const C = g.C, cw = g.cw, ch = g.ch;
  // cuff local x from the inner edge; placket over the cuff closure
  const xe = cw * 0.3; // edge of the over-lapping end of the cuff
  const pw = 2.3, pl = 13.2;
  const plk = [C(xe - 0.2, 0.15), C(xe - 0.2, -pl + 1.3), C(xe + pw / 2 - 0.2, -pl), C(xe + pw - 0.2, -pl + 1.3), C(xe + pw - 0.2, 0.15)];
  const fr = { ox: g.I2[0], oy: g.I2[1], ang: s > 0 ? -g.th : g.th };
  sc.panel('splacket' + k, plk, { z: 32, frame: fr, h: { t: 0.08, soft: 0.04 } });
  const inPl = [C(xe - 0.03, -0.1), C(xe - 0.03, -pl + 1.4), C(xe + pw / 2 - 0.2, -pl + 0.2), C(xe + pw - 0.37, -pl + 1.4), C(xe + pw - 0.37, -0.1)];
  sc.stitch(inPl, { len: 0.2 });
  sc.stitch([C(xe - 0.03, -pl + 3.0), C(xe + pw - 0.37, -pl + 3.0)], { len: 0.18 });
  sc.stitch([C(xe - 0.03, -pl + 1.6), C(xe + pw - 0.37, -pl + 3.0)], { len: 0.18 });
  // under-placket edge visible beside it
  sc.seam([C(xe - 0.2, -0.2), C(xe - 0.2, -pl + 1.4)], { w: 0.12, amp: 0.02, groove: 0.05 });
  // gauntlet button on the placket
  const gb = C(xe + pw / 2 - 0.2, -pl * 0.48);
  sc.hole(gb[0] + 0.0, gb[1] - 0.1, 1.1, Math.PI / 2 + (s > 0 ? -g.th : g.th));
  sc.button(gb[0], gb[1], BUTTON.gauntlet, { lift: 0.13 });
  // two pleats into the cuff, folded towards the placket: a crisp edge fading upwards
  for (const off of [2.4, 4.6]) {
    const x0 = xe + pw + off - 1.4;
    const edge = [C(x0, 0.02), C(x0 + 0.12, -2.4), C(x0 + 0.45, -5.6)];
    sc.height(`<path d="${wedge(edge, 0.42, 0.9)}" fill="#fff"/>`, 0.06, 0.09, 'sleeve' + k);
    sc.shade(`<path d="${wedge([C(x0 - 0.2, 0.02), C(x0 - 0.1, -2.3), C(x0 + 0.25, -5.0)], 0.38, 1.3)}" fill="#fff"/>`, 0.07, 0.13);
  }
  // closed cuff: the over-lapping end, its rounded corners and the single button
  const rC = 0.9;
  const over = join(
    [C(xe, rC)],
    quad(C(xe, rC), C(xe, -0.02), C(xe + rC, -0.02)),
    [C(cw - 0.25, -0.02)],
    quad(C(cw - 0.25, -0.02), C(cw + 0.12, 0.05), C(cw + 0.16, 0.6)),
    sp([C(cw + 0.16, 0.6), C(cw + 0.2, ch / 2), C(cw + 0.12, ch - 0.55)], 1),
    quad(C(cw + 0.12, ch - 0.55), C(cw + 0.06, ch + 0.02), C(cw - 0.5, ch + 0.04)),
    [C(xe + rC, ch + 0.04)],
    quad(C(xe + rC, ch + 0.04), C(xe, ch + 0.04), C(xe, ch - rC)),
  );
  const cfr = { ox: g.I2[0], oy: g.I2[1], ang: fr.ang + Math.PI / 2 };
  sc.panel('cuffOver' + k, over, { z: 35, frame: cfr, h: { t: 0.09, soft: 0.04 } });
  const i6 = 0.6;
  const sPts = join([C(xe + 5.4, i6)], [C(xe + i6 + 0.35, i6)], quad(C(xe + i6 + 0.35, i6), C(xe + i6, i6), C(xe + i6, i6 + 0.35)), [C(xe + i6, ch - i6 - 0.35)], quad(C(xe + i6, ch - i6 - 0.35), C(xe + i6, ch - i6), C(xe + i6 + 0.35, ch - i6)), [C(xe + 5.4, ch - i6)]);
  sc.stitch(sPts, { cuff: true });
  const bc = C(xe + 1.45, ch / 2);
  sc.hole(...C(xe + 1.6, ch / 2), 1.45, fr.ang + (s > 0 ? 0 : Math.PI));
  sc.button(bc[0], bc[1], BUTTON.cuff, { lift: 0.2, thread: 'cuff' });
  if (s > 0) sc.anchors.cuff = { button: bc, ang: fr.ang, box: bboxOf([g.cuff, plk]) };
}

export { lens, bez };
