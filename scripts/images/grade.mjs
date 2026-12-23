/**
 * Stitchford's editorial photographs (design/STITCHFORD.md §4.5): free-licence stand-ins of shirts and
 * shirt cloth, given the house grade of design/DESIGN.md §14 and design/brand/imagery.md, so they sit
 * with the palette: a neutral white balance, a gentle turn towards the oxford and sky tones (ink in
 * the shadows, sky in the light parts, luminance kept), about 5% less saturation, blacks lifted to
 * about 3%, a soft roll-off above 90% and a fine luminance grain (σ ≈ 1%). Contrast is otherwise left
 * as the photographer made it: no curve, vignette or filter.
 *
 * Each photograph in manifest.json is downloaded from Pexels at its pinned width, cropped to its
 * slot's shape (4 : 5 masters at 1600 × 2000 for portrait slots; landscape slots at their own ratio),
 * graded and written as an optimised JPEG to public/images/<out>. Its size, alt text, photographer,
 * source page and licence go into src/data/images.json, which next/image (staticImage), the credits
 * page (/credits), the captions and the office's photograph library read. Entries other scripts
 * write there are kept: the generated shirt images and drawings (scripts/shirtgen/publish.mjs) and
 * the brand's share image (scripts/brand/icons.mjs), all credited to the store itself.
 *
 * The grade is deterministic (the grain is seeded by the photograph's Pexels id), so running the
 * script again writes the same files.
 *
 * Usage, from the repository root:
 *   node scripts/images/grade.mjs              # download each source from images.pexels.com
 *   node scripts/images/grade.mjs --local DIR  # use DIR/<pexelsId>.jpg, downloaded at the same width
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const MANIFEST = path.join(REPO, 'scripts', 'images', 'manifest.json')
const PUBLIC = path.join(REPO, 'public', 'images')
const IMAGES_JSON = path.join(REPO, 'src', 'data', 'images.json')
const TOKENS = path.join(REPO, 'src', 'theme', 'tokens.css')

/** A named colour of tokens.css as RGB from 0 to 1. */
function tokenColour(css, name) {
  const match = new RegExp(`--c-${name}:\\s*#([0-9a-fA-F]{6})\\s*;`).exec(css)
  if (!match) throw new Error(`No --c-${name} in src/theme/tokens.css`)
  return [0, 2, 4].map((i) => parseInt(match[1].slice(i, i + 2), 16) / 255)
}

const luminance = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b

/** A small seeded random number generator (mulberry32), so the grain is the same on every run. */
function random(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Normally distributed numbers with a standard deviation of 1 (Box–Muller). */
function gaussian(next) {
  let spare = null
  return () => {
    if (spare !== null) {
      const value = spare
      spare = null
      return value
    }
    const u = Math.max(next(), 1e-12)
    const v = next()
    const radius = Math.sqrt(-2 * Math.log(u))
    spare = radius * Math.sin(2 * Math.PI * v)
    return radius * Math.cos(2 * Math.PI * v)
  }
}

/** The tone of the house grade: blacks lifted to 3%, and a soft roll-off above 90%. */
function tone(x) {
  const knee = 0.9
  const rolled = x <= knee ? x : knee + (1 - knee) * (1 - Math.exp(-(x - knee) / (1 - knee)))
  return 0.03 + 0.97 * rolled
}

/**
 * The house grade, in place, on 8-bit RGB pixels. `ink` and `sky` are the palette's colours
 * (tokens.css): the shadows lean a little towards ink and the light parts towards sky, each scaled
 * to the pixel's own luminance so only the hue moves.
 */
function grade(pixels, seed, { ink, sky }) {
  const count = pixels.length / 3

  // Neutral white balance: the near-grey parts of the frame average to grey. Corrected by 60% and
  // at most 6% a channel, so a cloth's own colour is never pulled to grey.
  let sumR = 0
  let sumG = 0
  let sumB = 0
  let n = 0
  for (let i = 0; i < pixels.length; i += 3) {
    const r = pixels[i] / 255
    const g = pixels[i + 1] / 255
    const b = pixels[i + 2] / 255
    const l = luminance(r, g, b)
    if (l < 0.2 || l > 0.95 || Math.max(r, g, b) - Math.min(r, g, b) > 0.25) continue
    sumR += r
    sumG += g
    sumB += b
    n++
  }
  const gains = [1, 1, 1]
  if (n > count * 0.02) {
    const mean = [sumR / n, sumG / n, sumB / n]
    const grey = luminance(mean[0], mean[1], mean[2])
    for (let c = 0; c < 3; c++) gains[c] = Math.min(1.06, Math.max(0.94, 1 + 0.6 * (grey / mean[c] - 1)))
  }

  const inkLum = luminance(...ink)
  const skyLum = luminance(...sky)
  const inkTint = ink.map((v) => v / inkLum)
  const skyTint = sky.map((v) => v / skyLum)
  const noise = gaussian(random(seed))

  for (let i = 0; i < pixels.length; i += 3) {
    let r = (pixels[i] / 255) * gains[0]
    let g = (pixels[i + 1] / 255) * gains[1]
    let b = (pixels[i + 2] / 255) * gains[2]
    const l = luminance(r, g, b)

    // Towards ink in the shadows (at most 6%) and sky in the light parts (at most 5%).
    const toInk = 0.06 * Math.min(1, Math.max(0, 1 - l / 0.45))
    const toSky = 0.05 * Math.min(1, Math.max(0, (l - 0.35) / 0.65))
    r += toInk * (l * inkTint[0] - r) + toSky * (l * skyTint[0] - r)
    g += toInk * (l * inkTint[1] - g) + toSky * (l * skyTint[1] - g)
    b += toInk * (l * inkTint[2] - b) + toSky * (l * skyTint[2] - b)

    // About 5% less saturation.
    const l2 = luminance(r, g, b)
    r = l2 + 0.95 * (r - l2)
    g = l2 + 0.95 * (g - l2)
    b = l2 + 0.95 * (b - l2)

    // Tone, then a fine luminance grain.
    const grain = 0.01 * noise()
    pixels[i] = Math.round(Math.min(1, Math.max(0, tone(r) + grain)) * 255)
    pixels[i + 1] = Math.round(Math.min(1, Math.max(0, tone(g) + grain)) * 255)
    pixels[i + 2] = Math.round(Math.min(1, Math.max(0, tone(b) + grain)) * 255)
  }
}

/** The photograph as Pexels serves it at the pinned width, or the copy in a local folder. */
async function source(photo, localDir) {
  if (localDir) {
    const file = path.join(localDir, `${photo.pexelsId}.jpg`)
    if (!existsSync(file)) throw new Error(`${file} is missing: download it at ${photo.downloadWidth} px wide`)
    return readFileSync(file)
  }
  const url = `https://images.pexels.com/photos/${photo.pexelsId}/pexels-photo-${photo.pexelsId}.jpeg?auto=compress&cs=tinysrgb&w=${photo.downloadWidth}`
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  return Buffer.from(await response.arrayBuffer())
}

async function main() {
  const at = process.argv.indexOf('--local')
  const localDir = at > 0 ? path.resolve(process.argv[at + 1] ?? '') : null
  const css = readFileSync(TOKENS, 'utf8')
  const palette = { ink: tokenColour(css, 'ink'), sky: tokenColour(css, 'sky') }
  const { photographs } = JSON.parse(readFileSync(MANIFEST, 'utf8'))
  const images = JSON.parse(readFileSync(IMAGES_JSON, 'utf8'))

  // Editorial entries come from this manifest only: a photograph taken out of it leaves images.json too.
  for (const key of Object.keys(images)) if (key.startsWith('/images/editorial/')) delete images[key]

  for (const photo of photographs) {
    const input = await source(photo, localDir)
    const meta = await sharp(input).metadata()
    if (meta.width !== photo.downloadWidth) throw new Error(`${photo.out}: the source is ${meta.width} px wide, not ${photo.downloadWidth}`)
    const [left, top, width, height] = photo.crop
    const region = {
      left: Math.round(left * meta.width),
      top: Math.round(top * meta.height),
      width: Math.min(meta.width - Math.round(left * meta.width), Math.round(width * meta.width)),
      height: Math.min(meta.height - Math.round(top * meta.height), Math.round(height * meta.height)),
    }
    const [outWidth, outHeight] = photo.size
    const { data, info } = await sharp(input)
      .rotate()
      .toColourspace('srgb')
      .extract(region)
      .resize(outWidth, outHeight, { fit: 'cover', kernel: 'lanczos3' })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    grade(data, photo.pexelsId, palette)
    const file = path.join(PUBLIC, photo.out)
    mkdirSync(path.dirname(file), { recursive: true })
    const jpeg = await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } })
      .jpeg({ quality: 80, mozjpeg: true, progressive: true })
      .toBuffer()
    writeFileSync(file, jpeg)
    images[`/images/${photo.out}`] = {
      alt: photo.alt,
      credit: photo.credit,
      height: info.height,
      licence: photo.licence,
      source: photo.source,
      width: info.width,
    }
    console.log(`${photo.out}: ${info.width} × ${info.height}, ${Math.round(jpeg.length / 1024)} KB`)
  }

  const sorted = Object.fromEntries(
    Object.keys(images)
      .sort()
      .map((key) => [key, Object.fromEntries(Object.keys(images[key]).sort().map((field) => [field, images[key][field]]))]),
  )
  writeFileSync(IMAGES_JSON, `${JSON.stringify(sorted, null, 1)}\n`)

  const kept = new Set(photographs.map((p) => path.basename(p.out)))
  const stale = readdirSync(path.join(PUBLIC, 'editorial')).filter((name) => !kept.has(name))
  if (stale.length) console.warn(`Not in manifest.json, so shown nowhere (delete them): ${stale.join(', ')}`)
}

await main()
