// One unit of work: a product view, a fabric swatch or a technical drawing. Pure function of
// the job description, so files are byte-identical whichever worker renders them.

import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { buildScene } from './garment.mjs';
import { renderView, toSRGB8 } from './render.mjs';
import { frameFor, poseFor } from './views.mjs';
import { renderSwatch } from './swatch.mjs';
import { flatSVG } from './flat.mjs';
import { sharp } from './raster.mjs';
import { hashStr } from './util.mjs';

const sha = (buf) => createHash('sha256').update(buf).digest('hex');

async function write(file, buf) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, buf);
}

// patterned cloth keeps full chroma, so fine stripes stay clean
function jpegOptions(job) {
  const fine = job.style?.pattern && job.style.pattern !== 'plain';
  return { quality: job.quality, mozjpeg: true, chromaSubsampling: fine ? '4:4:4' : '4:2:0' };
}

// Encode at the set quality; a picture heavier than the cap (dense texture or stripes) is
// encoded once more at the quality a log-size model predicts for the cap (never below 70).
async function encodeCapped(raw, W, H, opt, capKB) {
  const enc = (q) => sharp(raw, { raw: { width: W, height: H, channels: 3 } }).jpeg({ ...opt, quality: q }).toBuffer();
  let buf = await enc(opt.quality);
  if (capKB && buf.length > capKB * 1024 && opt.quality > 70) {
    const q = Math.max(70, Math.min(opt.quality - 1, Math.floor(opt.quality - Math.log(buf.length / (capKB * 1024)) / 0.03)));
    const b2 = await enc(q);
    if (b2.length < buf.length) buf = b2;
  }
  return buf;
}

export async function runJob(job) {
  const t0 = performance.now();
  let buf;
  if (job.kind === 'view') {
    const W = job.width, H = Math.round(job.width * 1.25);
    const sc = buildScene(job.style, poseFor(job.view, job.style), job.slug);
    const view = frameFor(sc, job.view, W, H, { scale: job.scale, collarTop: job.collarTop });
    const { img } = await renderView(sc, view, {
      colour: job.colour.hex,
      stripeColour: job.colour.stripe,
      stitchColour: job.colour.stitchColour,
      buttonColour: job.colour.buttonColour,
      cuffThread: job.colour.cuffThread,
      labelColour: job.colour.labelColour,
      background: job.background,
      shadow: job.shadow,
      seed: hashStr(`${job.slug}:${job.colour.name}`),
    });
    buf = await encodeCapped(toSRGB8(img, W, H), W, H, jpegOptions(job), job.capKB);
  } else if (job.kind === 'swatch') {
    const { img, W, H } = await renderSwatch({ fabric: job.fabric === 'cotton-linen' ? 'linen' : job.fabric, colour: job.hex, size: job.size, seed: hashStr(`swatch:${job.fabric}`) });
    buf = await sharp(toSRGB8(img, W, H), { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: job.quality, mozjpeg: true, chromaSubsampling: '4:4:4' }).toBuffer();
  } else if (job.kind === 'flat') {
    const { svg, measures } = flatSVG(job.style, { name: job.name, ...job.flat });
    buf = Buffer.from(svg);
    await write(job.out, buf);
    return { out: job.out, bytes: buf.length, sha256: sha(buf), ms: Math.round(performance.now() - t0), measures };
  } else throw new Error(`Unknown job kind ${job.kind}`);
  await write(job.out, buf);
  return { out: job.out, bytes: buf.length, sha256: sha(buf), ms: Math.round(performance.now() - t0) };
}
