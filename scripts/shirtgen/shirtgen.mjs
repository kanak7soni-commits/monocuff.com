#!/usr/bin/env node
// shirtgen: studio flat-lay shirt images, fabric swatches and technical drawings from a JSON
// catalogue. Deterministic (seeded noise, no clock), rendered in worker threads.
//
//   node shirtgen.mjs                       render the whole catalogue (catalogue.json)
//   node shirtgen.mjs --only the-oxford-shirt --views front,cuff
//   node shirtgen.mjs --help

import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { resolveStyle, OPTIONS } from './lib/garment.mjs';
import { VIEWS, DEFAULT_SCALE } from './lib/views.mjs';
import { slugify } from './lib/util.mjs';
import { productSheet, cropSheet } from './lib/sheets.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const HELP = `shirtgen: studio flat-lay shirt images from a JSON catalogue

Usage: node shirtgen.mjs [options]

  --catalogue <file>   catalogue JSON (default: catalogue.json next to this script)
  --root <dir>         where out/, flats/, fabrics/ and sheets/ are written (default: script dir)
  --out <dir>          product images (default: <root>/out)
  --only <slugs>       comma-separated product slugs to render
  --views <list>       any of ${VIEWS.join(',')} (default: settings.views)
  --width <px>         image width; height is 1.25 x width (default 1600)
  --quality <q>        JPEG quality, mozjpeg (default: settings.quality or 86)
  --cap-kb <kb>        a view heavier than this is re-encoded at a lower quality (default 280)
  --background <hex>   paper colour (default #E1E5E2)
  --shadow <k>         contact and cast shadow strength, 0 to 2 (default 1)
  --scale <px/cm>      whole-shirt scale at 1600 px wide (default ${DEFAULT_SCALE})
  --collar-top <f>     collar top as a fraction of the height in whole-shirt views (default 0.165)
  --workers <n>        worker threads (default: CPU count, at most 8)
  --no-flats --no-fabrics --no-sheets   skip technical drawings, swatches or contact sheets
  --help

Style options (catalogue products[].style):
${Object.entries(OPTIONS).map(([k, v]) => `  ${k}: ${v.join(' | ')}`).join('\n')}
  stripe: { width, spacing } in mm (pattern stripe or pinstripe)
Colour options (products[].colours[]): name, hex, stripe, buttonColour, stitchColour, cuffThread
`;

function parseArgs(argv) {
  const a = { flats: true, fabrics: true, sheets: true };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`Missing value for ${k}`);
      return v;
    };
    if (k === '--help' || k === '-h') a.help = true;
    else if (k === '--no-flats') a.flats = false;
    else if (k === '--no-fabrics') a.fabrics = false;
    else if (k === '--no-sheets') a.sheets = false;
    else if (k.startsWith('--')) {
      const key = k.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      if (!['catalogue', 'root', 'out', 'only', 'views', 'width', 'quality', 'background', 'shadow', 'scale', 'collarTop', 'workers', 'capKb'].includes(key)) throw new Error(`Unknown option ${k} (try --help)`);
      a[key] = next();
    } else throw new Error(`Unexpected argument ${k} (try --help)`);
  }
  return a;
}

const isHex = (h) => typeof h === 'string' && /^#[0-9a-fA-F]{6}$/.test(h);

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(HELP);
    return;
  }
  const t0 = performance.now();
  const root = path.resolve(args.root || ROOT);
  const catFile = path.resolve(args.catalogue || path.join(ROOT, 'catalogue.json'));
  const cat = JSON.parse(await fs.readFile(catFile, 'utf8'));
  const set = cat.settings || {};
  const outDir = path.resolve(args.out || path.join(root, 'out'));
  const views = (args.views || (set.views || VIEWS).join(',')).split(',').map((v) => v.trim());
  for (const v of views) if (!VIEWS.includes(v)) throw new Error(`Unknown view "${v}" (expected ${VIEWS.join(' | ')})`);
  const width = Number(args.width ?? set.width ?? 1600);
  const quality = Number(args.quality ?? set.quality ?? 86);
  const capKB = Number(args.capKb ?? set.capKB ?? 280);
  const background = args.background ?? set.background ?? '#E1E5E2';
  const shadow = Number(args.shadow ?? set.shadow ?? 1);
  const scale = Number(args.scale ?? set.scale ?? DEFAULT_SCALE);
  const collarTop = Number(args.collarTop ?? set.collarTop ?? 0.165);
  if (!isHex(background)) throw new Error('--background must be a hex colour like #E1E5E2');
  if (!(width >= 200 && width <= 4000)) throw new Error('--width must be 200 to 4000');
  if (!(quality >= 30 && quality <= 100)) throw new Error('--quality must be 30 to 100');
  if (!(shadow >= 0 && shadow <= 2)) throw new Error('--shadow must be 0 to 2');
  const only = args.only ? new Set(args.only.split(',').map((s) => s.trim())) : null;
  const products = cat.products.filter((p) => !only || only.has(p.slug));
  if (only) for (const s of only) if (!cat.products.some((p) => p.slug === s)) throw new Error(`No product "${s}" in the catalogue`);

  // ---- jobs
  const jobs = [];
  const shared = { width, quality, capKB, background, shadow, scale, collarTop };
  const index = [];
  for (const p of products) {
    const style = resolveStyle(p.style); // validates
    const entry = { slug: p.slug, name: p.name, style: p.style, colours: [] };
    for (const c of p.colours) {
      for (const k of ['hex', 'stripe', 'buttonColour', 'stitchColour', 'cuffThread']) if (c[k] !== undefined && !isHex(c[k])) throw new Error(`${p.slug} / ${c.name}: ${k} must be a hex colour`);
      if (style.stripe && !c.stripe) throw new Error(`${p.slug} / ${c.name}: a ${style.pattern} needs a stripe colour`);
      const cslug = slugify(c.name);
      const files = {};
      for (const v of views) {
        const out = path.join(outDir, p.slug, `${cslug}-${v}.jpg`);
        files[v] = out;
        jobs.push({ kind: 'view', slug: p.slug, style: p.style, colour: c, view: v, out, ...shared });
      }
      entry.colours.push({ name: c.name, slug: cslug, hex: c.hex, stripe: c.stripe, files });
    }
    if (args.flats) jobs.push({ kind: 'flat', slug: p.slug, name: p.name, style: p.style, flat: set.flat || {}, out: path.join(root, 'flats', `${p.slug}.svg`) });
    index.push(entry);
  }
  if (args.fabrics) {
    for (const [fabric, hex] of Object.entries(set.fabrics || {})) {
      if (!isHex(hex)) throw new Error(`settings.fabrics.${fabric} must be a hex colour`);
      jobs.push({ kind: 'swatch', fabric, hex, size: 1200, quality: Math.min(95, quality + 6), out: path.join(root, 'fabrics', `${fabric}.jpg`) });
    }
  }
  jobs.forEach((j, i) => (j.id = i));

  // ---- workers
  const nW = Math.max(1, Math.min(Number(args.workers || Math.min(8, os.availableParallelism())), jobs.length));
  const results = new Array(jobs.length);
  let next = 0, done = 0, failed = null;
  console.log(`shirtgen: ${jobs.length} jobs (${products.length} products, ${views.length} views) on ${nW} workers`);
  await new Promise((resolve, reject) => {
    const workers = [];
    const feed = (w) => {
      if (failed) return;
      if (next < jobs.length) w.postMessage(jobs[next++]);
      else {
        w.terminate();
        if (done === jobs.length) resolve();
      }
    };
    for (let i = 0; i < nW; i++) {
      const w = new Worker(new URL('./lib/worker.mjs', import.meta.url));
      w.on('message', (m) => {
        if (!m.ok) {
          failed = new Error(`job ${m.id} (${jobs[m.id].out}) failed:\n${m.error}`);
          workers.forEach((x) => x.terminate());
          reject(failed);
          return;
        }
        results[m.id] = m;
        done++;
        if (done % 16 === 0 || done === jobs.length) console.log(`  ${done}/${jobs.length}  ${((performance.now() - t0) / 1000).toFixed(1)} s`);
        if (done === jobs.length) {
          workers.forEach((x) => x.terminate());
          resolve();
        } else feed(w);
      });
      w.on('error', (e) => {
        failed = e;
        reject(e);
      });
      workers.push(w);
      feed(w);
    }
  });
  const tRender = (performance.now() - t0) / 1000;

  // ---- manifest (no times in it: identical runs give identical files)
  const rel = (f) => path.relative(root, f).split(path.sep).join('/');
  const byOut = new Map(results.map((r) => [r.out, r]));
  const manifest = { generator: 'shirtgen', settings: { views, width, height: Math.round(width * 1.25), quality, background, shadow, scale, collarTop }, products: [], fabrics: [] };
  for (const e of index) {
    const flat = byOut.get(path.join(root, 'flats', `${e.slug}.svg`));
    manifest.products.push({
      slug: e.slug,
      name: e.name,
      style: e.style,
      measuresCm: flat ? flat.measures : undefined,
      flat: flat ? { file: rel(flat.out), sha256: flat.sha256 } : undefined,
      colours: e.colours.map((c) => ({
        name: c.name,
        slug: c.slug,
        hex: c.hex,
        stripe: c.stripe,
        images: Object.fromEntries(Object.entries(c.files).map(([v, f]) => [v, { file: rel(f), bytes: byOut.get(f).bytes, sha256: byOut.get(f).sha256 }])),
      })),
    });
  }
  for (const r of results) if (r.out.endsWith('.jpg') && r.out.includes(`${path.sep}fabrics${path.sep}`)) manifest.fabrics.push({ file: rel(r.out), bytes: r.bytes, sha256: r.sha256 });
  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

  // ---- contact sheets
  const sheets = [];
  if (args.sheets) {
    const sheetDir = path.join(root, 'sheets');
    for (const e of index) {
      sheets.push(await productSheet({ title: e.name, views, rows: e.colours.map((c) => ({ name: c.name, files: views.map((v) => c.files[v]) })), out: path.join(sheetDir, `${e.slug}.png`) }));
    }
    const file = (slug, colour, view) => path.join(outDir, slug, `${slugify(colour)}-${view}.jpg`);
    const pick = (list) => list.filter((c) => existsSync(c.file));
    const rows = [
      pick([
        { title: 'Button-down collar, 1:1', file: file('the-oxford-shirt', 'Sky', 'collar'), cx: 0.5, cy: 0.42, size: 640 },
        { title: 'Cuff, single button, 1:1', file: file('the-oxford-shirt', 'Sky', 'cuff'), cx: 0.45, cy: 0.62, size: 640 },
        { title: 'Cuban collar, 1:1', file: file('the-cuban-collar-shirt', 'Ecru', 'collar'), cx: 0.5, cy: 0.46, size: 640 },
      ]),
      pick([
        { title: 'Oxford on the shirt', file: file('the-oxford-shirt', 'Sky', 'front'), cx: 0.4, cy: 0.5, size: 400 },
        { title: 'Poplin on the shirt', file: file('the-poplin-shirt', 'Light blue', 'front'), cx: 0.4, cy: 0.5, size: 400 },
        { title: 'Cotton-linen on the shirt', file: file('the-linen-shirt', 'Sand', 'front'), cx: 0.4, cy: 0.5, size: 400 },
        { title: 'Denim on the shirt', file: file('the-denim-shirt', 'Indigo', 'front'), cx: 0.4, cy: 0.62, size: 400 },
        { title: 'Chambray on the shirt', file: file('the-chambray-shirt', 'Light blue', 'front'), cx: 0.4, cy: 0.5, size: 400 },
      ]),
      pick([
        { title: 'University stripe', file: file('the-striped-oxford', 'Blue stripe', 'front'), cx: 0.4, cy: 0.5, size: 400 },
        { title: 'Pinstripe', file: file('the-pinstripe-shirt', 'Navy pinstripe', 'front'), cx: 0.4, cy: 0.5, size: 400 },
        { title: 'Bold stripe, half sleeve', file: file('the-striped-cuban', 'Blue stripe', 'cuff'), cx: 0.5, cy: 0.62, size: 400 },
        { title: 'Denim cuff', file: file('the-denim-shirt', 'Light wash', 'cuff'), cx: 0.45, cy: 0.62, size: 400 },
        { title: 'Linen collar', file: file('the-band-collar-linen', 'Indigo', 'collar'), cx: 0.5, cy: 0.42, size: 400 },
      ]),
      pick(Object.keys(set.fabrics || {}).map((f) => ({ title: `Swatch: ${f}`, file: path.join(root, 'fabrics', `${f}.jpg`), cx: 0.5, cy: 0.5, size: 400 }))),
    ].filter((r) => r.length);
    if (rows.length) sheets.push(await cropSheet({ title: 'Crops at 1:1', rows, out: path.join(sheetDir, 'crops.png') }));
  }

  // ---- summary
  const imgs = results.filter((r) => r.out.startsWith(outDir) && r.out.endsWith('.jpg'));
  const kb = imgs.reduce((a, r) => a + r.bytes, 0) / 1024;
  const total = (performance.now() - t0) / 1000;
  console.log(`images: ${imgs.length}, average ${(kb / Math.max(1, imgs.length)).toFixed(1)} KB, total ${(kb / 1024).toFixed(1)} MB`);
  console.log(`render ${tRender.toFixed(1)} s, with sheets ${total.toFixed(1)} s`);
  if (sheets.length) console.log(`sheets: ${sheets.length} in ${path.relative(process.cwd(), path.join(root, 'sheets')) || '.'}`);
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
