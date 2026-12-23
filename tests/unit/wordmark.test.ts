/**
 * The wordmark and the mark (STITCHFORD.md §2.2): the drawing in src/theme/logo.ts is the brand's
 * file, it is drawn only while the wordmark is the word it spells (a wordmark staff type is set as
 * text), it is hidden from assistive technology inside a named link and named where it stands
 * alone, and the icons rendered from the mark (scripts/brand/icons.mjs) are where the pages and the
 * manifest point, at the sizes they say.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import images from '@/data/images.json'
import { MANIFEST_ICONS } from '@/lib/metadata'
import { brandOf } from '@/lib/site/settings'
import { startingSettings } from '@/lib/site/starting-settings'
import { lettersWidth, logoScale, wordmarkDrawing, wordmarkFit, wordmarkWidth } from '@/lib/wordmark'
import { WORDMARK } from '@/theme/logo'
import { store } from '@/theme/store'
import { Wordmark } from '@/ui/Wordmark'

const ROOT = join(__dirname, '..', '..')
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts))
const tokens = read('src', 'theme', 'tokens.css').toString()

/** A PNG's width and height, from its header. */
function pngSize(file: Buffer): [number, number] {
  expect(file.subarray(1, 4).toString()).toBe('PNG')
  return [file.readUInt32BE(16), file.readUInt32BE(20)]
}

const brand = brandOf(startingSettings)

describe('the wordmark', () => {
  it('is the brand’s drawing, spelling the starting wordmark', () => {
    const svg = read('design', 'brand', 'logo-wordmark.svg').toString()
    expect(WORDMARK.viewBox.join(' ')).toBe(/viewBox="([^"]+)"/.exec(svg)![1])
    expect(WORDMARK.path).toBe(/<path fill="currentColor" d="([^"]+)"/.exec(svg)![1])
    expect(WORDMARK.word).toBe(store.wordmark)
    // As wide at 24 px tall as the design file sets it.
    expect(wordmarkWidth(24)).toBeCloseTo(Number(/<svg[^>]* width="([\d.]+)" height="24"/.exec(svg)![1]), 1)
    // It fits the header's middle column on the narrowest phones (18 px tall, below 360 px).
    expect(wordmarkWidth(18)).toBeLessThanOrEqual(116)
  })

  it('is drawn only while the wordmark is the word it spells; another wordmark is set as text', () => {
    expect(wordmarkDrawing(store.wordmark)).not.toBeNull()
    expect(wordmarkDrawing(` ${store.wordmark} `)).not.toBeNull()
    for (const typed of ['LOOM', store.wordmark.toUpperCase(), `${store.wordmark}s`, '']) expect(wordmarkDrawing(typed), typed).toBeNull()
    expect(wordmarkDrawing(store.wordmark, { ...WORDMARK, path: null })).toBeNull()
  })

  it('gives one set as text its width and, when it is long, two lines, so it shrinks to its room', () => {
    // Never narrower than a face sets it (Albert Sans SemiBold's own widths), and an accent adds none.
    expect(lettersWidth('LOOM')).toBeGreaterThanOrEqual(0.53 + 0.78 + 0.78 + 0.88)
    expect(lettersWidth('Café')).toBe(lettersWidth('Cafe'))
    expect(wordmarkFit('LOOM')).toEqual({ lines: ['LOOM'], one: { width: lettersWidth('LOOM'), letters: 4 }, two: { width: lettersWidth('LOOM'), letters: 4 } })
    const long = wordmarkFit('  The Bombay Shirt Company ')
    expect(long.lines).toEqual(['The Bombay', 'Shirt Company'])
    expect(long.one.letters).toBe(24)
    expect(long.two).toEqual({ width: lettersWidth('Shirt Company'), letters: 13 })
    // A short name, and one long word, stay on one line.
    expect(wordmarkFit('Loom & Co').lines).toEqual(['Loom & Co'])
    expect(wordmarkFit('Abcdefghijklmnopqrstuvwx').lines).toHaveLength(1)
    const html = renderToStaticMarkup(h(Wordmark, { brand: { ...brand, wordmark: 'The Bombay Shirt Company' }, named: true }))
    expect(html).toContain('--one-letters:24')
    expect(html.replace(/<[^>]+>/g, '')).toBe('The Bombay Shirt Company')
  })

  it('draws in the text colour around it, hidden inside a named link and named where it stands alone', () => {
    const inLink = renderToStaticMarkup(h(Wordmark, { brand }))
    expect(inLink).toMatch(new RegExp(`^<svg[^>]*viewBox="${WORDMARK.viewBox.join(' ')}"`))
    expect(inLink).toContain('aria-hidden="true"')
    expect(inLink).toContain('focusable="false"')
    expect(inLink).toContain('fill="currentColor"')
    expect(inLink).not.toContain('role="img"')
    const alone = renderToStaticMarkup(h(Wordmark, { brand, named: true }))
    expect(alone).toContain('role="img"')
    expect(alone).toContain(`aria-label="${store.name}"`)
    expect(alone).not.toContain('aria-hidden')
    // A wordmark of the staff's own: its letters, in the house face.
    const typed = renderToStaticMarkup(h(Wordmark, { brand: { ...brand, name: 'Loom', wordmark: 'LOOM' }, named: true }))
    expect(typed).toMatch(/^<span[^>]*data-wordmark="text"[^>]*>LOOM<\/span>$/)
    expect(typed).toContain('aria-label="Loom"')
  })
})

describe('the store’s own logo (Settings, Store details)', () => {
  const logo = { src: '/uploads/brand/logo-1.png', width: 1200, height: 200 }
  const logoDark = { src: '/uploads/brand/logo-2.webp', width: 1200, height: 200 }

  it('takes the wordmark’s place on the ground it is for, with the store’s name where it stands alone', () => {
    const own = { ...brand, logo }
    const inLink = renderToStaticMarkup(h(Wordmark, { brand: own }))
    expect(inLink).toContain('data-wordmark="logo"')
    expect(inLink).toContain('alt=""')
    expect(inLink).toContain(encodeURIComponent(logo.src))
    expect(renderToStaticMarkup(h(Wordmark, { brand: own, named: true }))).toContain(`alt="${store.name}"`)
    // With only the light one, dark grounds keep the wordmark.
    expect(renderToStaticMarkup(h(Wordmark, { brand: own, ground: 'dark' }))).toContain('data-wordmark="drawn"')
    expect(renderToStaticMarkup(h(Wordmark, { brand: { ...own, logoDark }, ground: 'dark' }))).toContain(encodeURIComponent(logoDark.src))
  })

  it('is set to cover the area the wordmark does, whatever its shape, within the header’s room', () => {
    expect(logoScale({ width: WORDMARK.viewBox[2], height: WORDMARK.viewBox[3] })).toBeCloseTo(1, 1)
    expect(logoScale({ width: 300, height: 100 })).toBeCloseTo(1.4, 1)
    expect(logoScale({ width: 500, height: 500 })).toBe(1.8)
    expect(logoScale({ width: 3000, height: 100 })).toBe(0.7)
  })
})

describe('the mark and the icons drawn from it', () => {
  const named = (name: string) => new RegExp(`--c-${name}:\\s*(#[0-9a-f]{6});`).exec(tokens)![1]
  const fills = (svg: string) => [...svg.matchAll(/fill="(#[0-9A-Fa-f]{6})"/g)].map((m) => m[1]!.toLowerCase())
  const file = (name: string) => read('design', 'brand', name).toString()

  it('is an S in sky crossing the edge between two greens, in the palette’s own colours', () => {
    const mark = file('logo-mark.svg')
    expect(fills(mark)).toEqual([named('madras-green-deep'), named('madras-green'), named('sky')])
    // The edge lies halfway down, between two pixel rows of a 16 px icon.
    expect(mark).toContain('<rect width="512" height="256"')
    // icon.svg is the mark itself.
    expect(read('public', 'images', 'brand', 'icon.svg').toString()).toBe(mark)
  })

  it('adds a row of sprig stitches along the edge from 64 px, and keeps the S clear of a launcher’s crop', () => {
    const letter = (svg: string) => /<path fill="#D9E5F0"[^>]* d="([^"]+)"/.exec(svg)![1]
    const [small, large, maskable] = ['logo-mark.svg', 'logo-mark-large.svg', 'logo-mark-maskable.svg'].map(file) as [string, string, string]
    // One S in all three.
    expect(letter(large)).toBe(letter(small))
    expect(letter(maskable)).toBe(letter(small))
    expect(fills(small)).not.toContain(named('sprig'))
    for (const svg of [large, maskable]) expect(fills(svg)).toEqual([named('madras-green-deep'), named('madras-green'), named('sprig'), named('sky')])
    // The S is drawn in the middle 80 % of the maskable icon.
    expect(maskable).toContain('scale(0.8)')
  })

  it('gives the favicon 16, 32 and 48 px images, the Apple icon 180 px and the manifest its sizes', () => {
    const ico = read('public', 'images', 'brand', 'favicon.ico')
    expect([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)]).toEqual([0, 1, 3])
    expect([0, 1, 2].map((i) => ico.readUInt8(6 + 16 * i))).toEqual([16, 32, 48])
    expect(pngSize(read('public', 'images', 'brand', 'apple-icon.png'))).toEqual([180, 180])
    for (const icon of MANIFEST_ICONS) {
      const [width, height] = pngSize(read('public', ...icon.src.split('/').filter(Boolean)))
      expect(`${width}x${height}`, icon.src).toBe(icon.sizes)
    }
  })

  it('renders the share image at 1200 × 630, its size recorded for Open Graph and never credited as a photograph', () => {
    expect(pngSize(read('public', 'images', 'brand', 'share.png'))).toEqual([1200, 630])
    expect((images as Record<string, { width: number; height: number; credit: string }>)['/images/brand/share.png']).toMatchObject({ width: 1200, height: 630, credit: store.name })
  })
})
