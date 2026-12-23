// Contact sheets (PNG): one per product (every colourway in every view, small) and one sheet of
// 1:1 crops (a collar, a cuff, each fabric as it reads on the shirt, and each swatch).

import fs from 'node:fs/promises';
import path from 'node:path';
import { sharp } from './raster.mjs';

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const label = (w, h, text, size = 22, weight = 500, fill = '#121816') =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><text x="0" y="${Math.round(h * 0.72)}" font-family="DejaVu Sans, Inter, sans-serif" font-size="${size}" font-weight="${weight}" fill="${fill}">${esc(text)}</text></svg>`);

/** rows: [{ name, files: [path per view] }] */
export async function productSheet({ title, views, rows, out, tileW = 300 }) {
  const tileH = Math.round(tileW * 1.25), gap = 12, pad = 24, head = 92, rowHead = 34;
  const W = pad * 2 + views.length * tileW + (views.length - 1) * gap;
  const H = head + rows.length * (rowHead + tileH + gap) + pad - gap;
  const comps = [{ input: label(W - pad * 2, 40, title, 28, 600), left: pad, top: 14 }];
  for (let r = 0; r < rows.length; r++) {
    const y = head + r * (rowHead + tileH + gap);
    comps.push({ input: label(W - pad * 2, rowHead, rows[r].name, 20, 500, '#3d4743'), left: pad, top: y });
    for (let c = 0; c < views.length; c++) {
      const f = rows[r].files[c];
      const input = await sharp(f).resize(tileW, tileH, { kernel: 'lanczos3' }).png().toBuffer();
      comps.push({ input, left: pad + c * (tileW + gap), top: y + rowHead });
      if (r === 0) comps.push({ input: label(tileW, 24, views[c], 15, 400, '#6b756f'), left: pad + c * (tileW + gap), top: 58 });
    }
  }
  await fs.mkdir(path.dirname(out), { recursive: true });
  await sharp({ create: { width: W, height: H, channels: 3, background: '#FBFCFB' } }).composite(comps).png({ compressionLevel: 9 }).toFile(out);
  return out;
}

/** crops: [{ title, file, cx, cy (0..1 centre), size }] laid out in rows */
export async function cropSheet({ title, rows, out }) {
  const gap = 16, pad = 24, head = 64, cap = 30;
  const rowW = rows.map((r) => r.reduce((a, c) => a + c.size, 0) + (r.length - 1) * gap);
  const W = pad * 2 + Math.max(...rowW);
  const H = head + rows.reduce((a, r) => a + cap + Math.max(...r.map((c) => c.size)) + gap, 0) + pad - gap;
  const comps = [{ input: label(W - pad * 2, 40, title, 28, 600), left: pad, top: 14 }];
  let y = head;
  for (const r of rows) {
    let x = pad;
    for (const c of r) {
      const meta = await sharp(c.file).metadata();
      const left = Math.max(0, Math.min(meta.width - c.size, Math.round(c.cx * meta.width - c.size / 2)));
      const top = Math.max(0, Math.min(meta.height - c.size, Math.round(c.cy * meta.height - c.size / 2)));
      const input = await sharp(c.file).extract({ left, top, width: c.size, height: c.size }).png().toBuffer();
      comps.push({ input: label(c.size, cap, c.title, 17, 500, '#3d4743'), left: x, top: y });
      comps.push({ input, left: x, top: y + cap });
      x += c.size + gap;
    }
    y += cap + Math.max(...r.map((c) => c.size)) + gap;
  }
  await fs.mkdir(path.dirname(out), { recursive: true });
  await sharp({ create: { width: W, height: H, channels: 3, background: '#FBFCFB' } }).composite(comps).png({ compressionLevel: 9 }).toFile(out);
  return out;
}
