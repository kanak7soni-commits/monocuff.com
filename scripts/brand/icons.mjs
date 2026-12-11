#!/usr/bin/env node
/*
 * monocuff's icons and share image, rendered from the brand's drawings in design/brand
 * (MONOCUFF.md §2.2). Run it after changing logo-mark.svg or share.svg:
 *
 *   node scripts/brand/icons.mjs
 *
 * It writes
 *   src/app/favicon.ico                       the mark at 16, 32 and 48 px, for /favicon.ico
 *   src/app/icon.svg                          the mark, for browsers that take an SVG icon
 *   src/app/apple-icon.png                    the mark at 180 px, for iPhone and iPad home screens
 *   public/images/brand/icon-192.png          the web app manifest's icons (src/app/manifest.ts)
 *   public/images/brand/icon-512.png
 *   public/images/brand/icon-maskable-512.png the button inside the safe zone, for launchers that crop
 *   public/images/brand/share.png             1200 x 630, the share image (src/lib/metadata.ts)
 * and records the share image's size in src/data/images.json (credit "monocuff", so it is never
 * credited as a photograph).
 *
 * The mark is drawn on a 32-unit grid, so each size is rendered from the drawing at that size
 * rather than scaled down from a large picture: the holes and the rim stay on whole pixels.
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
const shareSvg = readFileSync(at('design', 'brand', 'share.svg'), 'utf8')

/** The mark as drawn on its 512-unit square, at `size` px. */
async function markPng(svg, size) {
  return sharp(Buffer.from(svg), { density: (72 * size) / 512 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toBuffer()
}

/**
 * The maskable icon: launchers crop it to a circle or a rounded square of their own, keeping only
 * the middle 80 %, so the button is drawn at three quarters of its size on the full green square.
 */
function maskableSvg() {
  const ground = /<rect[^>]*fill="([^"]+)"/.exec(markSvg)?.[1]
  const button = /<path[^>]*\/>/.exec(markSvg)?.[0]
  if (!ground || !button) throw new Error('logo-mark.svg should be a rect and one path')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><rect width="512" height="512" fill="${ground}"/><g transform="translate(256 256) scale(0.75) translate(-256 -256)">${button}</g></svg>`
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
writeFileSync(at('src', 'app', 'favicon.ico'), ico(favicon))
writeFileSync(at('src', 'app', 'icon.svg'), markSvg)
writeFileSync(at('src', 'app', 'apple-icon.png'), await markPng(markSvg, 180))
writeFileSync(at('public', 'images', 'brand', 'icon-192.png'), await markPng(markSvg, 192))
writeFileSync(at('public', 'images', 'brand', 'icon-512.png'), await markPng(markSvg, 512))
writeFileSync(at('public', 'images', 'brand', 'icon-maskable-512.png'), await markPng(maskableSvg(), 512))

const share = await sharp(Buffer.from(shareSvg)).png({ compressionLevel: 9 }).toBuffer()
const { width, height } = await sharp(share).metadata()
writeFileSync(at('public', 'images', 'brand', 'share.png'), share)

// The share image's size for next/image and Open Graph (staticImage), kept in key order.
const imagesFile = at('src', 'data', 'images.json')
const images = JSON.parse(readFileSync(imagesFile, 'utf8'))
images['/images/brand/share.png'] = { credit: 'monocuff', height, pexelsId: 0, width }
const sorted = Object.fromEntries(Object.keys(images).sort().map((key) => [key, images[key]]))
writeFileSync(imagesFile, `${JSON.stringify(sorted, null, 1)}\n`)

console.log(`Wrote the favicon (16, 32, 48 px), icon.svg, the Apple icon (180 px), the manifest's icons (192, 512, maskable 512) and the share image (${width} x ${height}).`)
