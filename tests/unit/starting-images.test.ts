/**
 * Every picture the starting content shows (STITCHFORD.md §4.5, §2.7): the home page, the collections,
 * About and Credits, the journal, the help and legal pages, every starting setting and the catalogue.
 * Each one is a file in public/ and an entry of src/data/images.json with its size and its credit,
 * and is described where it is shown. Each editorial photograph is credited to its photographer with
 * the page it came from, its licence and what it shows (scripts/images/grade.mjs), and none is left
 * in public/images/editorial for no page; nor is a drawing in public/images/drawings. A generated
 * flat-lay or swatch says it is an illustration in its caption; a photograph names its photographer
 * instead, and a drawing adds neither.
 */
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import images from '@/data/images.json'
import { housePagesWith, LICENCES } from '@/content/about'
import { campaigns, servicesWith } from '@/content/campaign'
import { collectionWordsWith } from '@/content/collections'
import { helpPagesWith } from '@/content/help'
import { buildJournalStories } from '@/content/journal'
import { legalPagesWith } from '@/content/legal'
import { ILLUSTRATION_NOTE, isIllustration, photoCredit, type BuiltInImage } from '@/lib/images'
import { swatchAlt } from '@/lib/site/catalogue'
import { startingFacts } from '@/lib/site/facts'
import { startingSettings } from '@/lib/site/starting-settings'
import { CATEGORIES, FABRICS, PRODUCTS } from '@/server/data/catalogue'
import { store } from '@/theme/store'
import { figureCaption } from '@/ui/ContentPage/Blocks'

// A page may hold product cards (Blocks), whose wishlist button reads the shop's settings for the server.
vi.mock('@/app/actions/wishlist', () => ({ toggleWishlistAction: vi.fn() }))

const PUBLIC = join(__dirname, '..', '..', 'public')
const table = images as Record<string, BuiltInImage>
const f = startingFacts

const STARTING = {
  home: { ...campaigns, services: servicesWith(f) },
  collections: collectionWordsWith(f),
  house: housePagesWith(f),
  journal: buildJournalStories(),
  help: helpPagesWith(f),
  legal: legalPagesWith(f),
  settings: startingSettings,
  store,
  catalogue: { products: PRODUCTS, fabrics: FABRICS, categories: CATEGORIES },
}

interface Reference {
  where: string
  src: string
  /** What the picture is described as where it is shown; null when nothing describes it. */
  alt: string | null
  caption?: string
}

/** Every built-in picture a value names ("/images/…"), with the words shown with it. */
function references(value: unknown, where: string, parent?: Record<string, unknown>): Reference[] {
  if (typeof value === 'string') {
    const found = value.match(/\/images\/[\w./-]+\.(?:jpe?g|png|svg|webp)/g) ?? []
    // A fabric's swatch is described by the fabric (swatchAlt); a figure or a product photograph by its own alt.
    const alt = parent && 'swatchImage' in parent ? swatchAlt(parent as { name: string; swatchAlt?: string | null }) : typeof parent?.alt === 'string' ? parent.alt : null
    const caption = typeof parent?.caption === 'string' ? parent.caption : undefined
    return found.map((src) => ({ where, src, alt, caption }))
  }
  if (Array.isArray(value)) return value.flatMap((item, i) => references(item, `${where}.${i}`, parent))
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    // The home page's one description (its hero's) serves the phone's photograph too.
    const described = (key: string, item: unknown) => (key === 'phoneHero' ? { ...(item as object), alt: (record.hero as { alt: string }).alt } : item)
    return Object.entries(record).flatMap(([key, item]) => references(described(key, item), `${where}.${key}`, record))
  }
  return []
}

const REFERENCES = Object.entries(STARTING).flatMap(([name, value]) => references(value, name))
const REFERENCED = new Set(REFERENCES.map((r) => r.src))
const filesIn = (folder: string) => readdirSync(join(PUBLIC, 'images', folder)).map((file) => `/images/${folder}/${file}`)

describe('the pictures of the starting content', () => {
  it('reads every kind of picture there is', () => {
    for (const folder of ['/images/editorial/', '/images/drawings/', '/images/products/', '/images/fabrics/']) {
      expect([...REFERENCED].some((src) => src.startsWith(folder)), folder).toBe(true)
    }
  })

  it.each([...REFERENCED].sort())('%s is a file the shop serves, with its size and credit in images.json', (src) => {
    expect(existsSync(join(PUBLIC, src)), `${src} is not in public/`).toBe(true)
    const entry = table[src]
    expect(entry, `${src} is not in src/data/images.json`).toBeDefined()
    expect(entry!.width).toBeGreaterThan(0)
    expect(entry!.height).toBeGreaterThan(0)
    expect(entry!.credit?.trim(), `${src} has no credit`).toBeTruthy()
  })

  it('describes each picture where it is shown', () => {
    const undescribed = REFERENCES.filter((r) => !r.alt || r.alt.trim().length < 12).map((r) => `${r.where} ${r.src}`)
    expect(undescribed).toEqual([])
  })
})

describe('the editorial photographs', () => {
  const photographs = Object.entries(table).filter(([, entry]) => entry.credit !== store.name)

  it('are each credited with the photographer, the page it came from, its licence and what it shows', () => {
    expect(photographs.length).toBeGreaterThan(0)
    for (const [src, entry] of photographs) {
      expect(src, src).toMatch(/^\/images\/editorial\/[a-z0-9-]+\.jpg$/)
      expect(entry.credit!.trim().length, src).toBeGreaterThan(1)
      expect(entry.source, src).toMatch(/^https:\/\/(www\.pexels\.com\/photo\/[a-z0-9-]+-\d+|unsplash\.com\/photos\/[\w-]+)\/?$/)
      expect(Object.keys(LICENCES), src).toContain(entry.licence)
      expect(entry.alt?.trim().length ?? 0, src).toBeGreaterThan(20)
    }
  })

  it('are each shown by the starting content, and none is left in public/images/editorial for no page', () => {
    const files = filesIn('editorial')
    expect(files.sort()).toEqual(photographs.map(([src]) => src).sort())
    for (const src of files) expect(REFERENCED.has(src), `${src} is shown nowhere`).toBe(true)
  })

  it('are 4 : 5 masters of 1600 × 2000 where the slot is upright, and 3 : 2 where it is wide', () => {
    for (const [src, entry] of photographs) {
      const ratio = entry.width / entry.height
      if (ratio < 1) expect([entry.width, entry.height], src).toEqual([1600, 2000])
      else expect(Math.abs(ratio - 3 / 2), src).toBeLessThan(0.01)
    }
  })

  it('name their photographer in a caption, and never say they are illustrations', () => {
    for (const [src, entry] of photographs) {
      expect(isIllustration(src), src).toBe(false)
      expect(photoCredit(src), src).toBe(`Photograph by ${entry.credit}.`)
      expect(figureCaption({ src, caption: 'Folded.' })).toBe(`Folded. Photograph by ${entry.credit}.`)
    }
    for (const r of REFERENCES.filter((ref) => ref.src.startsWith('/images/editorial/'))) {
      expect(r.caption ?? '', r.where).not.toContain(ILLUSTRATION_NOTE)
    }
  })
})

describe('the drawings and the generated stand-ins', () => {
  it('keep every drawing in public/images/drawings shown by the starting content, credited to the store', () => {
    for (const src of filesIn('drawings')) {
      expect(REFERENCED.has(src), `${src} is shown nowhere`).toBe(true)
      expect(table[src]?.credit, src).toBe(store.name)
      // A drawing is a drawing by design: no illustration note and no photographer under it.
      expect(isIllustration(src), src).toBe(false)
      expect(photoCredit(src), src).toBeNull()
    }
  })

  it('keep the illustration note under every generated flat-lay and swatch', () => {
    const generated = [...REFERENCED].filter((src) => /^\/images\/(products|fabrics)\/.+\.jpg$/.test(src))
    expect(generated.length).toBeGreaterThan(100)
    for (const src of generated) {
      expect(isIllustration(src), src).toBe(true)
      expect(photoCredit(src), src).toBe(ILLUSTRATION_NOTE)
      expect(figureCaption({ src, caption: 'Front view.' })).toBe(`Front view. ${ILLUSTRATION_NOTE}`)
    }
  })
})
