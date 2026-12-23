/**
 * The catalogue's selling words keep the lengths and shapes of the standard (design/brand/voice.md,
 * "Length and shape"), and no two products read the same: a summary is one sentence, a description
 * two or three, a feature a short noun phrase, a caption a label and a collection's introduction one
 * or two sentences. Which words they may use is checked in starting-words.test.ts and
 * copy-rules.test.ts, and their facts in copy-facts.test.ts.
 */

import { describe, expect, it } from 'vitest'
import { collectionWordsWith } from '@/content/collections'
import { startingFacts } from '@/lib/site/facts'
import { CATEGORIES, FABRICS, PRODUCTS } from '@/server/data/catalogue'
import { voiceProblems } from '../voice'

/** "Soft cotton. Pair it with chinos." → its two sentences. */
const sentences = (text: string) => text.split(/(?<=[.?])\s+/).filter(Boolean)

const wordCount = (text: string) => text.trim().split(/\s+/).length

/** The values that appear more than once. */
const repeated = (values: string[]) => [...new Set(values.filter((value, i) => values.indexOf(value) !== i))]

describe('a product’s words', () => {
  it('sum it up in one sentence of 130 characters at most', () => {
    for (const p of PRODUCTS) {
      expect(p.summary.length, `${p.name}: ${p.summary}`).toBeLessThanOrEqual(130)
      expect(sentences(p.summary), p.name).toHaveLength(1)
      expect(p.summary, p.name).toMatch(/^[A-Z].*\.$/)
    }
  })

  it('describe it in two or three complete sentences', () => {
    for (const p of PRODUCTS) {
      const all = p.details.description.flatMap(sentences)
      expect(all.length, p.name).toBeGreaterThanOrEqual(2)
      expect(all.length, p.name).toBeLessThanOrEqual(3)
      for (const sentence of all) expect(sentence, p.name).toMatch(/^[A-Z].*\.$/)
    }
  })

  it('list its features as short noun phrases, without a full stop', () => {
    for (const p of PRODUCTS) {
      const features = p.details.features ?? []
      expect(features.length, p.name).toBeGreaterThanOrEqual(3)
      for (const feature of features) {
        expect(wordCount(feature), `${p.name}: ${feature}`).toBeGreaterThanOrEqual(2)
        expect(wordCount(feature), `${p.name}: ${feature}`).toBeLessThanOrEqual(6)
        expect(feature, p.name).toMatch(/^[A-Z][^.]*$/)
      }
    }
  })

  it('caption its photographs in 60 characters at most, and describe each to customers who cannot see it', () => {
    for (const p of PRODUCTS) {
      for (const image of p.images) {
        expect(image.caption!.length, `${p.name}: ${image.caption}`).toBeLessThanOrEqual(60)
        // A caption ends with a full stop: the product page adds the illustration note after it.
        expect(image.caption, p.name).toMatch(/^[A-Z].*\.$/)
        expect(image.alt, p.name).toContain(p.name.replace(/^The /, ''))
      }
    }
  })

  it('differ from product to product: no summary, description sentence or list of features appears twice', () => {
    expect(repeated(PRODUCTS.map((p) => p.summary))).toEqual([])
    expect(repeated(PRODUCTS.flatMap((p) => p.details.description.flatMap(sentences)))).toEqual([])
    expect(repeated(PRODUCTS.map((p) => (p.details.features ?? []).join('; ')))).toEqual([])
  })
})

describe('the collections’ and fabrics’ words', () => {
  it('introduce a collection in one or two sentences of 220 characters at most', () => {
    for (const [key, intro] of Object.entries(collectionWordsWith(startingFacts).introductions)) {
      expect(intro.length, `${key}: ${intro}`).toBeLessThanOrEqual(220)
      expect(sentences(intro).length, key).toBeGreaterThanOrEqual(1)
      expect(sentences(intro).length, key).toBeLessThanOrEqual(2)
    }
  })

  it('describe a category in one sentence and a fabric in two or three, its care included', () => {
    for (const c of CATEGORIES) expect(sentences(c.description), c.slug).toHaveLength(1)
    for (const f of FABRICS) {
      expect(sentences(f.description).length, f.slug).toBeGreaterThanOrEqual(2)
      expect(sentences(f.description).length, f.slug).toBeLessThanOrEqual(3)
      expect(f.description, f.slug).toMatch(/Machine wash[^.]* at 30\s°C/)
    }
  })

  it('read in the voice, every one', () => {
    const words = [
      ...PRODUCTS.flatMap((p) => [p.summary, ...p.details.description, ...(p.details.features ?? []), p.details.careNote ?? '', p.details.fit ?? '', p.details.guideNote ?? '', ...p.images.flatMap((i) => [i.alt, i.caption ?? ''])]),
      ...FABRICS.map((f) => f.description),
      ...CATEGORIES.map((c) => c.description),
      ...Object.values(collectionWordsWith(startingFacts).introductions),
    ]
    expect(words.filter((text) => voiceProblems(text).length > 0)).toEqual([])
  })
})
