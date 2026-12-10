import { describe, expect, it } from 'vitest'
import { factValues, resolveFacts } from '@/lib/site/facts'
import { storeWording } from '@/lib/site/settings'
import { CATEGORIES, FABRICS, PRODUCTS } from '@/server/data/catalogue'
import { startingDocuments, startingPages, startingSiteSettings, startingStories } from '@/server/site/starting-content'

/*
 * The shop sells men only (MONOCUFF.md §3), and this guards its starting content: the settings,
 * every site document (the dormant ones too, such as the women's home page kept so that stored
 * content still parses), the written pages, the journal stories and the catalogue. None of it names
 * women or a woman, or pairs the two sides, as stored or with its facts filled in, in the main
 * words or in any one-side version, in a link or in a photograph's address. The sides machinery
 * itself stays, pinned to Men, and tests/unit/sides-model.test.ts tests it in every state.
 */

/** Words that name the women's side, or a woman. A link to /women or a photograph named "women-…" matches too. */
const WOMEN_WORDS = /\b(women|women['’]s|woman|womenswear|her|hers|herself)\b/i
/** The two sides named together. */
const PAIRED = /women and men|men and women|women['’]s and men['’]s|women or men|men or women/i

interface Found {
  where: string
  text: string
}

/** Every string in a value (object keys are not words a customer reads), with where it is. */
function stringsIn(value: unknown, where: string, out: Found[] = []): Found[] {
  if (typeof value === 'string') out.push({ where, text: value })
  else if (Array.isArray(value)) value.forEach((item, index) => stringsIn(item, `${where}[${index}]`, out))
  else if (value && typeof value === 'object' && !(value instanceof Date)) {
    for (const [key, item] of Object.entries(value)) stringsIn(item, `${where}.${key}`, out)
  }
  return out
}

const settings = startingSiteSettings()
const facts = factValues(settings)

/** The starting content as stored, and with its facts filled in as the shop shows it. */
function bothWays(value: unknown, where: string): Found[] {
  return [...stringsIn(value, where), ...stringsIn(resolveFacts(value, facts), `${where} (facts filled in)`)]
}

const corpus = {
  settings: [...bothWays(settings, 'settings'), ...stringsIn(storeWording(settings), 'store wording')],
  documents: startingDocuments().flatMap(({ key, value }) => bothWays(value, key)),
  pages: startingPages().flatMap((page) => bothWays(page.document, page.href)),
  stories: startingStories().flatMap((story) => bothWays(story.document, `/journal/${story.slug}`)),
  catalogue: [...stringsIn(CATEGORIES, 'categories'), ...stringsIn(PRODUCTS, 'products'), ...stringsIn(FABRICS, 'fabrics')],
}

const report = (hits: Found[], pattern: RegExp) => hits.map(({ where, text }) => `${where}: ${text.match(pattern)?.[0]} in “${text.slice(0, 140)}”`)

describe('the starting content of a men-only shop (MONOCUFF.md §3)', () => {
  for (const [name, found] of Object.entries(corpus)) {
    it(`never names women or a woman in the ${name}`, () => {
      expect(report(found.filter(({ text }) => WOMEN_WORDS.test(text)), WOMEN_WORDS)).toEqual([])
    })

    it(`never pairs women and men in the ${name}`, () => {
      expect(report(found.filter(({ text }) => PAIRED.test(text)), PAIRED)).toEqual([])
    })
  }

  it('reads real words: every part has many strings, and the shop names men and shirts', () => {
    for (const [name, found] of Object.entries(corpus)) expect(found.length, name).toBeGreaterThan(20)
    const everything = Object.values(corpus).flat()
    expect(everything.filter(({ text }) => /\bmen['’]s\b/i.test(text)).length).toBeGreaterThan(5)
    expect(everything.filter(({ text }) => /\bshirts?\b/i.test(text)).length).toBeGreaterThan(50)
  })

  it('fills the shop facts with men’s shirts, never the women’s or both sides’ words', () => {
    expect(facts.clothingPhrase).toBe('men’s shirts')
    expect(facts.sidesPhrase).toBe('men')
  })

  it('stores the sides pinned to Men, and sells and files every product and category for men', () => {
    expect(settings.sides).toEqual({ women: false, men: true })
    expect(new Set(PRODUCTS.map((product) => product.side))).toEqual(new Set(['men']))
    expect(new Set(CATEGORIES.map((category) => category.side))).toEqual(new Set(['men']))
  })

  it('keeps the dormant women’s home page and menu neutral: the same words as the men’s, and no menu', () => {
    const documents = Object.fromEntries(startingDocuments().map(({ key, value }) => [key, value]))
    expect(documents['home.women']).toEqual(documents['home.men'])
    expect(settings.menus.nav.women).toEqual([])
  })
})
