#!/usr/bin/env node
/*
 * Stitchford's icons and share image, rendered from the brand's drawings in design/brand
 * (STITCHFORD.md §2.2). Run it after changing a logo-mark file or share.svg:
 *
 *   node scripts/brand/icons.mjs
 *
 * It writes
 *   public/images/brand/favicon.ico           logo-mark.svg at 16, 32 and 48 px, for /favicon.ico (src/app/favicon.ico)
 *   public/images/brand/icon.svg              logo-mark.svg, for browsers that take an SVG icon
 *   public/images/brand/apple-icon.png        logo-mark-large.svg at 180 px, for iPhone and iPad home screens
 *   public/images/brand/icon-192.png          logo-mark-large.svg, the web app manifest's icons (src/app/manifest.ts)
 *   public/images/brand/icon-512.png
 *   public/images/brand/icon-maskable-512.png logo-mark-maskable.svg, for launchers that crop
 *   public/images/brand/share.png             1200 x 630, the share image (src/lib/metadata.ts)
 *   public/images/brand/wordmark-email.png    logo-wordmark.svg for emails, three times its size there, in ink on the
 *                                             panels' light colour: mail programs draw no SVG, and one that turns an
 *                                             email dark would hide ink on nothing (src/server/email-look.ts)
 * and records the share image's size in src/data/images.json (credit "Stitchford", so it is never
 * credited as a photograph).
 *
 * The small mark is drawn on a 32-unit grid, so each size is rendered from the drawing at that size
 * rather than scaled down from a large picture: the edge and the S stay on whole pixels. From 64 px
 * the mark carries the row of stitches, which would blur below it.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
// sharp comes from the repository's own node_modules (Next.js installs it), as for scripts/shirtgen.
const require = createRequire(path.join(ROOT, 'package.json'))
const sharp = require('sharp')

const at = (...parts) => path.join(ROOT, ...parts)
const markSvg = readFileSync(at('design', 'brand', 'logo-mark.svg'), 'utf8')
const largeSvg = readFileSync(at('design', 'brand', 'logo-mark-large.svg'), 'utf8')
const maskableSvg = readFileSync(at('design', 'brand', 'logo-mark-maskable.svg'), 'utf8')
const shareSvg = readFileSync(at('design', 'brand', 'share.svg'), 'utf8')
const wordmarkSvg = readFileSync(at('design', 'brand', 'logo-wordmark.svg'), 'utf8')

/** The mark as drawn on its 512-unit square, at `size` px. */
async function markPng(svg, size) {
  return sharp(Buffer.from(svg), { density: (72 * size) / 512 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toBuffer()
}

/** A Windows icon file holding PNG images, smallest first. */
function ico(images) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)
  const entries = []
  let offset = 6 + 16 * images.length
  for (const { size, png } of images) {
    const entry = Buffer.alloc(16)
    entry.writeUInt8(size >= 256 ? 0 : size, 0)
    entry.writeUInt8(size >= 256 ? 0 : size, 1)
    entry.writeUInt8(0, 2)
    entry.writeUInt8(0, 3)
    entry.writeUInt16LE(1, 4)
    entry.writeUInt16LE(32, 6)
    entry.writeUInt32LE(png.length, 8)
    entry.writeUInt32LE(offset, 12)
    offset += png.length
    entries.push(entry)
  }
  return Buffer.concat([header, ...entries, ...images.map((i) => i.png)])
}

mkdirSync(at('public', 'images', 'brand'), { recursive: true })

const favicon = await Promise.all([16, 32, 48].map(async (size) => ({ size, png: await markPng(markSvg, size) })))
writeFileSync(at('public', 'images', 'brand', 'favicon.ico'), ico(favicon))
writeFileSync(at('public', 'images', 'brand', 'icon.svg'), markSvg)
writeFileSync(at('public', 'images', 'brand', 'apple-icon.png'), await markPng(largeSvg, 180))
writeFileSync(at('public', 'images', 'brand', 'icon-192.png'), await markPng(largeSvg, 192))
writeFileSync(at('public', 'images', 'brand', 'icon-512.png'), await markPng(largeSvg, 512))
writeFileSync(at('public', 'images', 'brand', 'icon-maskable-512.png'), await markPng(maskableSvg, 512))

const palette = JSON.parse(readFileSync(at('design', 'brand', 'palette.json'), 'utf8'))
const wordmark = await sharp(Buffer.from(wordmarkSvg.replaceAll('currentColor', palette.named.ink)), { density: 72 * 4 })
  .resize({ height: 72 })
  .flatten({ background: palette.named.poplin })
  .png({ compressionLevel: 9, palette: true })
  .toBuffer()
writeFileSync(at('public', 'images', 'brand', 'wordmark-email.png'), wordmark)

const share = await sharp(Buffer.from(shareSvg)).png({ compressionLevel: 9 }).toBuffer()
const { width, height } = await sharp(share).metadata()
writeFileSync(at('public', 'images', 'brand', 'share.png'), share)

// The share image's size for next/image and Open Graph (staticImage), kept in key order.
const imagesFile = at('src', 'data', 'images.json')
const images = JSON.parse(readFileSync(imagesFile, 'utf8'))
images['/images/brand/share.png'] = { credit: 'Stitchford', height, width }
const sorted = Object.fromEntries(Object.keys(images).sort().map((key) => [key, images[key]]))
writeFileSync(imagesFile, `${JSON.stringify(sorted, null, 1)}\n`)

console.log(`Wrote the favicon (16, 32, 48 px), icon.svg, the Apple icon (180 px), the manifest's icons (192, 512, maskable 512) and the share image (${width} x ${height}).`)
