// What the garment models share: curves in garment space (centimetres, y down) and the Scene
// that a model fills with cloth panels, folds, seams, stitching, buttons and shading, for
// render.mjs to light and flat.mjs to draw. lib/garment.mjs builds the shirts and
// lib/tshirt.mjs the T-shirts.

import { Path, offsetPoly, resample, polyToD, polyLength, subPoly } from './geom.mjs';
import { rng, clamp } from './util.mjs';

// ---------------------------------------------------------------- polyline helpers
export const sp = (pts, tension = 1) => new Path().spline(pts, { move: true, tension }).flatten(0.02)[0].pts;
export const cub = (a, b, c, d) => new Path().M(a[0], a[1]).C(b[0], b[1], c[0], c[1], d[0], d[1]).flatten(0.02)[0].pts;
export const quad = (a, b, c) => new Path().M(a[0], a[1]).Q(b[0], b[1], c[0], c[1]).flatten(0.02)[0].pts;
export function join(...lists) {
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
export const add2 = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k];
export const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const norm2 = (v) => {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
};
// offset an open polyline by d towards a reference point
export function offsetToward(pts, d, ref) {
  const a = offsetPoly(pts, d), b = offsetPoly(pts, -d);
  const mid = Math.floor(pts.length / 2);
  return dist(a[mid], ref) < dist(b[mid], ref) ? a : b;
}
// trim an open polyline by arc length at both ends
export function trim(pts, a, b) {
  const L = polyLength(pts);
  return subPoly(pts, a, L - b);
}
// x on a polyline at height y (first crossing)
export function xAt(pts, y) {
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1], q = pts[i];
    if ((p[1] - y) * (q[1] - y) <= 0 && p[1] !== q[1]) return p[0] + ((y - p[1]) / (q[1] - p[1])) * (q[0] - p[0]);
  }
  return null;
}
// lens shaped polygon along a polyline (width w at the middle)
export function lens(pts, w, taper = 0.8) {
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
export function wedge(pts, w, pw = 1.2) {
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
export const bez = (a, b, c, n = 16) => {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u * u * a[0] + 2 * u * t * b[0] + t * t * c[0], u * u * a[1] + 2 * u * t * b[1] + t * t * c[1]]);
  }
  return out;
};

// ---------------------------------------------------------------- scene container
export class Scene {
  constructor(st, pose, seed) {
    this.style = st;
    this.pose = pose;
    this.panels = [];
    this.heights = [];
    this.shades = [];
    this.stitches = [];
    this.woven = [];
    this.seams = [];
    this.buttons = [];
    this.holes = [];
    this.anchors = {};
    this.rnd = rng(seed);
  }
  // pts: closed polygon (cm). frame: grain {ox, oy, ang} (ang 0: warp vertical), {polar:true,cx,cy,r0}
  // or {along: pts, lean} (a strip sewn along a curve, see alongCurve in render.mjs)
  panel(id, pts, o = {}) {
    const p = {
      id,
      pts,
      d: polyToD(pts, true),
      z: o.z ?? 10,
      frame: o.frame || { ox: 0, oy: 0, ang: 0 },
      h: o.h || null, // { t: thickness step (cm), soft: edge radius (cm), seen: only where it is seen }
      base: !!o.base, // part of the garment silhouette (pillow)
      tint: o.tint ?? 1,
      reverse: !!o.reverse,
      sheen: o.sheen ?? 1,
      shift: o.shift || [0, 0], // pattern offset (mm)
      match: !!o.match, // keep the pattern where the frame puts it, to match across seams
      cloth: o.cloth || null, // another cloth than the garment's own (a T-shirt's rib, tape, label)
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
    this.stitches.push({ pts, len: o.len ?? 0.24, gap: o.gap ?? 0.06, w: o.w ?? 0.045, closed: !!o.closed, cuff: !!o.cuff, thread: o.thread || null, pierce: !!o.pierce });
  }
  // a shape woven into the cloth under it in a colour of its own (the neck label's name): an svg
  // body, white on black
  weave(body, colour) {
    this.woven.push({ body, colour });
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
