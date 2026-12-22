#!/usr/bin/env node
// Copies a finished render into the shop: the flat-lays to public/images/products/<slug>/, each
// product's drawing to public/images/products/<slug>/flat.svg and the swatches to
// public/images/fabrics/<fabric slug>.jpg, checking every file against out/manifest.json first,
// then records each image's size in src/data/images.json (credit "Stitchford": the store's own
// images, left out of the photograph credits). Run after shirtgen.mjs, then `npm run db:seed`.
//
//   node scripts/shirtgen/publish.mjs            from the default render (scripts/shirtgen)
//   node scripts/shirtgen/publish.mjs --root DIR  from a render made with --root DIR

import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');

/** The generator's cloth names and the shop's fabric addresses (/fabrics/<slug>). */
const FABRIC_SLUGS = { oxford: 'oxford-cotton', poplin: 'cotton-poplin', 'cotton-linen': 'cotton-linen', denim: 'denim', chambray: 'chambray', jersey: 'cotton-jersey' };

const at = process.argv.indexOf('--root');
const root = path.resolve(at > 0 ? process.argv[at + 1] : HERE);
const manifest = JSON.parse(readFileSync(path.join(root, 'out', 'manifest.json'), 'utf8'));
const sizes = JSON.parse(readFileSync(path.join(REPO, 'src', 'data', 'images.json'), 'utf8'));

const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

/** Copies a checked file to public/<to> and records its size. */
function publish(from, sha256, to, width, height) {
  const source = path.join(root, from);
  if (sha(source) !== sha256) throw new Error(`${from} differs from out/manifest.json: render it again`);
  const target = path.join(REPO, 'public', to);
  mkdirSync(path.dirname(target), { recursive: true });
  copyFileSync(source, target);
  sizes[`/${to}`] = { credit: 'Stitchford', height, width };
}

let count = 0;
for (const product of manifest.products) {
  for (const colour of product.colours) {
    for (const [view, image] of Object.entries(colour.images)) {
      publish(image.file, image.sha256, `images/products/${product.slug}/${colour.slug}-${view}.jpg`, manifest.settings.width, manifest.settings.height);
      count++;
    }
  }
  // The drawing is 340 x 440 (lib/flat.mjs).
  publish(product.flat.file, product.flat.sha256, `images/products/${product.slug}/flat.svg`, 340, 440);
  count++;
}
for (const fabric of manifest.fabrics ?? []) {
  const key = path.basename(fabric.file, '.jpg');
  const slug = FABRIC_SLUGS[key];
  if (!slug) throw new Error(`No shop fabric for the cloth "${key}": add it to FABRIC_SLUGS`);
  if (!existsSync(path.join(root, fabric.file))) continue;
  publish(fabric.file, fabric.sha256, `images/fabrics/${slug}.jpg`, 1200, 1200);
  count++;
}

const sorted = Object.fromEntries(
  Object.keys(sizes)
    .sort()
    .map((key) => [key, Object.fromEntries(Object.keys(sizes[key]).sort().map((field) => [field, sizes[key][field]]))]),
);
writeFileSync(path.join(REPO, 'src', 'data', 'images.json'), `${JSON.stringify(sorted, null, 1)}\n`);
console.log(`Published ${count} files into public/images and recorded their sizes in src/data/images.json.`);
