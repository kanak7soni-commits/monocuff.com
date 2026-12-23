// Vector geometry in garment space (centimetres, y down, x = 0 on the centre front).

const f3 = (n) => {
  const r = Math.round(n * 1000) / 1000;
  return Object.is(r, -0) ? '0' : String(r);
};

export class Path {
  constructor() {
    this.cmds = [];
  }
  M(x, y) { this.cmds.push(['M', x, y]); return this; }
  L(x, y) { this.cmds.push(['L', x, y]); return this; }
  C(x1, y1, x2, y2, x, y) { this.cmds.push(['C', x1, y1, x2, y2, x, y]); return this; }
  Q(x1, y1, x, y) { this.cmds.push(['Q', x1, y1, x, y]); return this; }
  Z() { this.cmds.push(['Z']); return this; }
  // append points as a smooth Catmull-Rom curve (first point is assumed current unless move=true)
  spline(pts, { move = false, tension = 1 } = {}) {
    if (move) this.M(pts[0][0], pts[0][1]);
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
      const k = tension / 6;
      this.C(p1[0] + (p2[0] - p0[0]) * k, p1[1] + (p2[1] - p0[1]) * k, p2[0] - (p3[0] - p1[0]) * k, p2[1] - (p3[1] - p1[1]) * k, p2[0], p2[1]);
    }
    return this;
  }
  poly(pts, close = false) {
    pts.forEach((p, i) => (i === 0 ? this.M(p[0], p[1]) : this.L(p[0], p[1])));
    if (close) this.Z();
    return this;
  }
  d() {
    return this.cmds
      .map((c) => c[0] + (c.length > 1 ? c.slice(1).map(f3).join(' ') : ''))
      .join('');
  }
  map(fn) {
    const p = new Path();
    for (const c of this.cmds) {
      if (c[0] === 'Z') { p.cmds.push(['Z']); continue; }
      const out = [c[0]];
      for (let i = 1; i < c.length; i += 2) {
        const q = fn(c[i], c[i + 1]);
        out.push(q[0], q[1]);
      }
      p.cmds.push(out);
    }
    return p;
  }
  mirror() { return this.map((x, y) => [-x, y]); }
  translate(dx, dy) { return this.map((x, y) => [x + dx, y + dy]); }
  rotate(a, cx = 0, cy = 0) {
    const c = Math.cos(a), s = Math.sin(a);
    return this.map((x, y) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]);
  }
  concat(other) { const p = new Path(); p.cmds = this.cmds.concat(other.cmds); return p; }
  // flatten to polylines; tol in cm
  flatten(tol = 0.02) {
    const out = [];
    let cur = null, x = 0, y = 0, sx = 0, sy = 0;
    for (const c of this.cmds) {
      if (c[0] === 'M') {
        if (cur && cur.pts.length > 1) out.push(cur);
        cur = { pts: [[c[1], c[2]]], closed: false };
        x = sx = c[1]; y = sy = c[2];
      } else if (c[0] === 'L') {
        cur.pts.push([c[1], c[2]]); x = c[1]; y = c[2];
      } else if (c[0] === 'C' || c[0] === 'Q') {
        const cubic = c[0] === 'C';
        const x1 = cubic ? c[1] : x + (2 / 3) * (c[1] - x), y1 = cubic ? c[2] : y + (2 / 3) * (c[2] - y);
        const ex = cubic ? c[5] : c[3], ey = cubic ? c[6] : c[4];
        const x2 = cubic ? c[3] : ex + (2 / 3) * (c[1] - ex), y2 = cubic ? c[4] : ey + (2 / 3) * (c[2] - ey);
        const len = Math.hypot(x1 - x, y1 - y) + Math.hypot(x2 - x1, y2 - y1) + Math.hypot(ex - x2, ey - y2);
        const n = Math.max(2, Math.min(400, Math.ceil(Math.sqrt(len / tol) * 1.2)));
        for (let i = 1; i <= n; i++) {
          const t = i / n, mt = 1 - t;
          const a = mt * mt * mt, b = 3 * mt * mt * t, cc = 3 * mt * t * t, d = t * t * t;
          cur.pts.push([a * x + b * x1 + cc * x2 + d * ex, a * y + b * y1 + cc * y2 + d * ey]);
        }
        x = ex; y = ey;
      } else if (c[0] === 'Z') {
        cur.closed = true;
        x = sx; y = sy;
      }
    }
    if (cur && cur.pts.length > 1) out.push(cur);
    return out;
  }
}

export const P = () => new Path();

// ---- polyline helpers
export function polyLength(pts) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return L;
}
// resample polyline at equal spacing
export function resample(pts, step) {
  const L = polyLength(pts);
  const n = Math.max(2, Math.round(L / step) + 1);
  const out = [];
  let seg = 1, acc = 0;
  for (let k = 0; k < n; k++) {
    const target = (k / (n - 1)) * L;
    while (seg < pts.length - 1 && acc + Math.hypot(pts[seg][0] - pts[seg - 1][0], pts[seg][1] - pts[seg - 1][1]) < target) {
      acc += Math.hypot(pts[seg][0] - pts[seg - 1][0], pts[seg][1] - pts[seg - 1][1]);
      seg++;
    }
    const a = pts[seg - 1], b = pts[seg];
    const sl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-9;
    const t = Math.min(1, Math.max(0, (target - acc) / sl));
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}
// offset an open or closed polyline by d (positive = left of travel direction, in y-down space that is visually to the right... we just use the normal (-dy, dx))
export function offsetPoly(pts, d, closed = false) {
  const n = pts.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const prev = closed ? pts[(i - 1 + n) % n] : pts[Math.max(0, i - 1)];
    const next = closed ? pts[(i + 1) % n] : pts[Math.min(n - 1, i + 1)];
    const cur = pts[i];
    let ax = cur[0] - prev[0], ay = cur[1] - prev[1];
    let bx = next[0] - cur[0], by = next[1] - cur[1];
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    if (la < 1e-9) { ax = bx; ay = by; } else { ax /= la; ay /= la; }
    if (lb < 1e-9) { bx = ax; by = ay; } else { bx /= lb; by /= lb; }
    const n1x = -ay, n1y = ax, n2x = -by, n2y = bx;
    let mx = n1x + n2x, my = n1y + n2y;
    const ml = Math.hypot(mx, my);
    if (ml < 1e-6) { mx = n1x; my = n1y; } else { mx /= ml; my /= ml; }
    const cosh = mx * n1x + my * n1y;
    const k = d / Math.max(0.35, cosh);
    out.push([cur[0] + mx * k, cur[1] + my * k]);
  }
  return out;
}
export function polyToD(pts, closed = false) {
  return pts.map((p, i) => (i ? 'L' : 'M') + f3(p[0]) + ' ' + f3(p[1])).join('') + (closed ? 'Z' : '');
}
// signed area (positive = clockwise in y-down screen space)
export function polyArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] - pts[i][0]) * (pts[j][1] + pts[i][1]);
  return a / 2;
}
export function bboxOf(polys) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const pl of polys) for (const p of pl) {
    if (p[0] < x0) x0 = p[0];
    if (p[1] < y0) y0 = p[1];
    if (p[0] > x1) x1 = p[0];
    if (p[1] > y1) y1 = p[1];
  }
  return { x0, y0, x1, y1 };
}
// is a point inside a closed polygon?
export function inside(p, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
// sub-polyline between arc lengths a..b
export function subPoly(pts, a, b) {
  const out = [];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1], q = pts[i];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const s0 = acc, s1 = acc + l;
    if (s1 >= a && s0 <= b && l > 0) {
      const t0 = Math.max(0, (a - s0) / l), t1 = Math.min(1, (b - s0) / l);
      const P0 = [p[0] + (q[0] - p[0]) * t0, p[1] + (q[1] - p[1]) * t0];
      const P1 = [p[0] + (q[0] - p[0]) * t1, p[1] + (q[1] - p[1]) * t1];
      if (!out.length) out.push(P0);
      out.push(P1);
    }
    acc = s1;
  }
  return out;
}
// point and unit tangent at arc length s
export function pointAt(pts, s) {
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1], q = pts[i];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (acc + l >= s || i === pts.length - 1) {
      const t = l > 0 ? Math.min(1, Math.max(0, (s - acc) / l)) : 0;
      return { x: p[0] + (q[0] - p[0]) * t, y: p[1] + (q[1] - p[1]) * t, tx: (q[0] - p[0]) / (l || 1), ty: (q[1] - p[1]) / (l || 1) };
    }
    acc += l;
  }
  const p = pts[pts.length - 1];
  return { x: p[0], y: p[1], tx: 1, ty: 0 };
}
export const lerpPt = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const rot = (p, a, c = [0, 0]) => {
  const cs = Math.cos(a), sn = Math.sin(a);
  return [c[0] + (p[0] - c[0]) * cs - (p[1] - c[1]) * sn, c[1] + (p[0] - c[0]) * sn + (p[1] - c[1]) * cs];
};
