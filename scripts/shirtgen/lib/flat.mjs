// Technical drawing (line only, viewBox 0 0 340 440) drawn from the same garment model as the
// photographs, in the drawing pose (sleeves held out from the body), with hidden lines removed.
// Conventions follow the technical drawings of the shop this one was built from: one outline
// stroke, dashed top-stitching (2 3), measure lines dashed (4 4) in the accent colour, lettered
// markers.

import { buildScene, resolveStyle } from './garment.mjs';
import { resample, polyLength, bboxOf } from './geom.mjs';

const VB_W = 340, VB_H = 440;
const FONT = "'Schibsted Grotesk', 'Helvetica Neue', Arial, sans-serif";

function inside(p, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
function distToPoly(p, poly) {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j], b = poly[i];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const L = dx * dx + dy * dy || 1e-12;
    let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
    if (d < best) best = d;
  }
  return best;
}
// Douglas-Peucker (a closed loop is split at its farthest point first)
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const [fx, fy] = pts[0], [lx, ly] = pts[pts.length - 1];
  if (Math.hypot(fx - lx, fy - ly) < 1e-6) {
    let far = 1, fd = -1;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = Math.hypot(pts[i][0] - fx, pts[i][1] - fy);
      if (d > fd) { fd = d; far = i; }
    }
    const A = simplify(pts.slice(0, far + 1), tol), B = simplify(pts.slice(far), tol);
    return A.concat(B.slice(1));
  }
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let md = -1, mi = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-12;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / L;
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol) {
      keep[mi] = 1;
      stack.push([a, mi], [mi, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/**
 * flatSVG(style, { name, ink, accent, markerFill }) -> { svg, measures }
 * measures are flat garment measurements in cm for size M.
 */
export function flatSVG(styleIn, o = {}) {
  const st = resolveStyle(styleIn);
  const ink = o.ink || '#121816', accent = o.accent || '#1A6047', markerFill = o.markerFill || '#FBFCFB';
  const name = o.name || 'Shirt';
  const sc = buildScene(st, 'flat', 'flat');
  const m = sc.m;
  const panels = sc.panels.slice().sort((a, b) => a.z - b.z);
  const bb = bboxOf(panels.map((p) => p.pts));
  // fit: room on the right for B, above for D
  const k = Math.min((VB_W - 62) / (bb.x1 - bb.x0), (VB_H - 120) / (bb.y1 - bb.y0));
  const cx = 18 + ((VB_W - 62) - (bb.x1 - bb.x0) * k) / 2 - bb.x0 * k;
  const cy = (VB_H - (bb.y1 - bb.y0) * k) / 2 + 14 - bb.y0 * k;
  const X = (p) => [cx + p[0] * k, cy + p[1] * k];
  const fmt = (v) => (Math.round(v * 10) / 10).toString();
  const toD = (pts, closed) => {
    const q = simplify(pts.map(X), 0.12);
    return 'M' + q.map((p) => `${fmt(p[0])} ${fmt(p[1])}`).join(' L') + (closed ? ' Z' : '');
  };
  const step = 0.06, eps = 0.07;
  const covers = (pt, z, self) => {
    for (const q of panels) {
      if (q === self || q.z <= z) continue;
      if (inside(pt, q.pts) && distToPoly(pt, q.pts) > eps) return true;
    }
    return false;
  };
  // visible runs of a polyline sitting on a panel at height z
  const visibleRuns = (pts, closed, z, self) => {
    const src = closed ? pts.concat([pts[0]]) : pts;
    const rs = resample(src, step);
    const runs = [];
    let cur = [];
    for (const p of rs) {
      if (covers(p, z, self)) {
        if (cur.length > 1) runs.push(cur);
        cur = [];
      } else cur.push(p);
    }
    if (cur.length > 1) runs.push(cur);
    // a closed outline that is visible all round: join the ends
    if (closed && runs.length > 1) {
      const a = runs[0], b = runs[runs.length - 1];
      if (Math.hypot(a[0][0] - b[b.length - 1][0], a[0][1] - b[b.length - 1][1]) < step * 1.5) {
        runs[0] = b.concat(a);
        runs.pop();
      }
    }
    return runs.filter((r) => polyLength(r) > 0.25);
  };
  const outline = [], detail = [];
  for (const p of panels) {
    const runs = visibleRuns(p.pts, true, p.z, p);
    for (const r of runs) {
      const full = runs.length === 1 && polyLength(r) >= polyLength(p.pts.concat([p.pts[0]])) - 0.2;
      (p.base ? outline : detail).push(toD(r, full));
    }
  }
  // top-stitching: on the uppermost panel under its middle
  const stitches = [];
  for (const s of sc.stitches) {
    const mid = s.pts[Math.floor(s.pts.length / 2)];
    let z = -1, own = null;
    for (const q of panels) if (q.z > z && inside(mid, q.pts)) { z = q.z; own = q; }
    for (const r of visibleRuns(s.pts, s.closed, z, own)) stitches.push(toD(r, false));
  }
  const buttons = sc.buttons.map((b) => {
    const [x, y] = X([b.x, b.y]);
    return `<circle cx="${fmt(x)}" cy="${fmt(y)}" r="${fmt(Math.max(1.6, b.r * k))}"/>`;
  });

  // ---------------- measures (cm) and their lines
  const body = panels.find((p) => p.id === 'body').pts;
  const chestY = m.A[1] + 2.5;
  const xs = [];
  for (let i = 0, j = body.length - 1; i < body.length; j = i++) {
    const a = body[j], b = body[i];
    if ((a[1] - chestY) * (b[1] - chestY) <= 0 && a[1] !== b[1]) xs.push(a[0] + ((chestY - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
  }
  const chestL = Math.min(...xs), chestR = Math.max(...xs);
  const g = sc.sleeves.R;
  const hemBackY = m.cf + m.backDrop;
  const sleeveEnd = g.kind === 'full' ? g.O3 : g.T;
  const sleeveLen = g.kind === 'full' ? m.sleeveLen : m.halfLen;
  const measures = {
    chest: Math.round((chestR - chestL) * 10) / 10,
    length: Math.round((hemBackY - m.cbNeck) * 10) / 10,
    sleeve: Math.round(sleeveLen * 10) / 10,
    shoulder: Math.round(2 * m.S[0] * 10) / 10,
  };
  const lines = [], markers = [], letters = [];
  const mark = (L, x, y) => {
    markers.push(`<circle cx="${fmt(x)}" cy="${fmt(y)}" r="12"/>`);
    letters.push(`<text x="${fmt(x)}" y="${fmt(y + 5)}">${L}</text>`);
  };
  // A chest: across the body 2.5 cm below the armhole
  {
    const [x0, y] = X([chestL + 0.4, chestY]), [x1] = X([chestR - 0.4, chestY]);
    lines.push(`<path d="M${fmt(x0)} ${fmt(y)} L${fmt(x1)} ${fmt(y)}"/>`);
    mark('A', (x0 + x1) / 2 - (st.pocket === 'none' ? 0 : 0), y);
  }
  // B length: centre back, collar seam to hem, beside the drawing
  {
    const xb = cx + bb.x1 * k + 20;
    const [, y0] = X([0, m.cbNeck]), [, y1] = X([0, hemBackY]);
    lines.push(`<path d="M${fmt(xb)} ${fmt(y0)} L${fmt(xb)} ${fmt(y1)}"/>`);
    mark('B', xb, (y0 + y1) / 2);
  }
  // C sleeve: shoulder seam to cuff edge, along the outside of the sleeve
  {
    const a = X(m.S), b = X(sleeveEnd);
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
    const nx = dy / L, ny = -dx / L; // outward (right of travel)
    const off = 11;
    const p0 = [a[0] + nx * off, a[1] + ny * off], p1 = [b[0] + nx * off, b[1] + ny * off];
    lines.push(`<path d="M${fmt(p0[0])} ${fmt(p0[1])} L${fmt(p1[0])} ${fmt(p1[1])}"/>`);
    mark('C', (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2);
  }
  // D shoulder: seam to seam, drawn above the collar with extension lines
  {
    const yD = cy + bb.y0 * k - 16;
    const [xl, ys] = X([-m.S[0], m.S[1]]), [xr] = X([m.S[0], m.S[1]]);
    lines.push(`<path d="M${fmt(xl)} ${fmt(yD)} L${fmt(xr)} ${fmt(yD)}"/>`);
    lines.push(`<path d="M${fmt(xl)} ${fmt(ys - 4)} L${fmt(xl)} ${fmt(yD)}"/><path d="M${fmt(xr)} ${fmt(ys - 4)} L${fmt(xr)} ${fmt(yD)}"/>`);
    mark('D', (xl + xr) / 2, yD);
  }
  const title = `Technical drawing of ${name.replace(/^The /, 'the ')} from the front, marked A for chest, B for length, C for sleeve and D for shoulder`;
  const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VB_W} ${VB_H}" width="${VB_W}" height="${VB_H}" fill="none" stroke="${ink}" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round" role="img" aria-labelledby="title">`,
    `<title id="title">${esc(title)}</title>`,
    ...outline.map((d) => `<path d="${d}"/>`),
    `<g stroke-width="1.1">${detail.map((d) => `<path d="${d}"/>`).join('')}</g>`,
    `<g stroke-width="0.8" stroke-dasharray="2 3">${stitches.map((d) => `<path d="${d}"/>`).join('')}</g>`,
    `<g stroke-width="1">${buttons.join('')}</g>`,
    `<g stroke="${accent}" stroke-dasharray="4 4">${lines.join('')}</g>`,
    `<g stroke="${accent}" fill="${markerFill}">${markers.join('')}</g>`,
    `<g fill="${accent}" stroke="none" font-size="14" font-weight="500" font-family="${FONT}" text-anchor="middle">${letters.join('')}</g>`,
    '</svg>',
    '',
  ].join('\n');
  return { svg, measures };
}
