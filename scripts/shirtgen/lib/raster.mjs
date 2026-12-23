// SVG -> pixels through sharp (librsvg). Vector layers of a view (cloth pieces, folds, seams,
// stitching) are drawn as SVG in garment space (cm) and rasterised into the view's pixel grid,
// either at full resolution (optionally a sub-region) or at 1/f resolution for blurry layers.

import { createRequire } from 'node:module';
// sharp comes from the repository's own node_modules (scripts/shirtgen/lib is three folders down),
// so the generator needs nothing installed of its own.
const require = createRequire(new URL('../../../package.json', import.meta.url));
export const sharp = require('sharp');
sharp.cache(false);
sharp.concurrency(1);

const n4 = (x) => {
  const r = Math.round(x * 10000) / 10000;
  return Object.is(r, -0) ? '0' : String(r);
};

// view: { W, H, s (px per cm), ox, oy (garment coords of pixel 0,0) }
// region: { x, y, w, h } in pixels; f: pixels per output sample
export function svgDoc(view, body, region = null, { defs = '', f = 1 } = {}) {
  const R = region || { x: 0, y: 0, w: view.W, h: view.H };
  const ow = Math.ceil(R.w / f), oh = Math.ceil(R.h / f);
  const vx = view.ox + R.x / view.s, vy = view.oy + R.y / view.s;
  const vw = (ow * f) / view.s, vh = (oh * f) / view.s;
  return {
    ow,
    oh,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${ow}" height="${oh}" viewBox="${n4(vx)} ${n4(vy)} ${n4(vw)} ${n4(vh)}" shape-rendering="geometricPrecision">${defs ? `<defs>${defs}</defs>` : ''}<rect x="${n4(vx - 1)}" y="${n4(vy - 1)}" width="${n4(vw + 2)}" height="${n4(vh + 2)}" fill="#000"/>${body}</svg>`,
  };
}

// rasterise a white-on-black SVG body -> Float32Array coverage (0..1)
export async function rasterMask(view, body, region = null, defs = '', f = 1) {
  const { ow, oh, svg } = svgDoc(view, body, region, { defs, f });
  const buf = await sharp(Buffer.from(svg), { limitInputPixels: false }).extractChannel(0).raw().toBuffer();
  const out = new Float32Array(ow * oh);
  for (let i = 0; i < out.length; i++) out[i] = buf[i] * (1 / 255);
  return { data: out, w: ow, h: oh };
}

// pixel region covering a garment-space bbox (padded), clamped to the frame
export function regionFor(view, bb, padPx = 4) {
  let x0 = Math.floor((bb.x0 - view.ox) * view.s) - padPx;
  let y0 = Math.floor((bb.y0 - view.oy) * view.s) - padPx;
  let x1 = Math.ceil((bb.x1 - view.ox) * view.s) + padPx;
  let y1 = Math.ceil((bb.y1 - view.oy) * view.s) + padPx;
  x0 = Math.max(0, x0);
  y0 = Math.max(0, y0);
  x1 = Math.min(view.W, x1);
  y1 = Math.min(view.H, y1);
  if (x1 <= x0 || y1 <= y0) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
