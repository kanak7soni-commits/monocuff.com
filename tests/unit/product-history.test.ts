/**
 * A product's History in the office names every field in words (src/lib/product-history.ts). The keys are read
 * from the details form's schema, the seeded catalogue and the server's own record, so a field added
 * without its words fails here (and in the type check).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FIELD_WORDS, productHistoryDetail } from '@/lib/product-history'
import { PRODUCTS } from '@/server/data/catalogue'

describe('a product’s history', () => {
  it('has words for every field saved, none of them a key', () => {
    const source = readFileSync(join(process.cwd(), 'src/server/db/schema.ts'), 'utf8')
    const declared = source.slice(source.indexOf('export interface ProductDetails'), source.indexOf('\n}', source.indexOf('export interface ProductDetails')))
    const keys = [...declared.matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1]!)
    expect(keys).toEqual(expect.arrayContaining(['styleCode', 'alsoLike', 'maker', 'piecesInPack', 'facts', 'noReturns', 'sharing']))
    for (const key of [...keys, ...PRODUCTS.flatMap((p) => Object.keys(p.details))]) expect(FIELD_WORDS, key).toHaveProperty(key)
    for (const [key, words] of Object.entries(FIELD_WORDS)) {
      expect(words, key).not.toMatch(/[a-z][A-Z]|_/)
      expect(productHistoryDetail({ action: 'product.updated', detail: { changed: [key] } })?.toLowerCase()).toBe(words.toLowerCase())
    }
  })

  it('names several fields in the order of the form, however the change was stored', () => {
    for (const changed of [['outer', 'composition', 'summary'], ['summary', 'composition', 'outer']]) {
      expect(productHistoryDetail({ action: 'product.updated', detail: { changed } })).toBe('Summary, composition and fabric details')
    }
  })

  it('never shows a key it does not know', () => {
    expect(productHistoryDetail({ action: 'product.updated', detail: { changed: ['oldField', 'summary'] } })).toBe('Details and summary')
  })

  it('says what one change to several products did to each', () => {
    const line = (changed: string[], was: object, now: object) => productHistoryDetail({ action: 'product.updated', detail: { changed, was, now } })
    expect(line(['isNew'], {}, { isNew: true })).toBe('Added to New in')
    expect(line(['isNew', 'label'], { label: 'New season' }, { isNew: false })).toBe('Removed from New in and badge “New season” removed')
    expect(line(['label'], { label: null }, { label: 'Festive edit' })).toBe('Badge “Festive edit” added')
    expect(line(['label'], { label: 'New season' }, { label: 'Festive edit' })).toBe('Badge “New season” changed to “Festive edit”')
    expect(line(['noReturns', 'exchangeOnly'], { returns: 'none' }, { returns: 'exchange' })).toBe('Returns changed from not returnable to exchange only')
    expect(productHistoryDetail({ action: 'product.added_to_collection', detail: { collection: 'The Diwali Edit' } })).toBe('The Diwali Edit')
  })

  it('names the product another was copied from', () => {
    expect(productHistoryDetail({ action: 'product.duplicated', detail: { from: { name: 'The Oxford Shirt' } } })).toBe('Copied from the Oxford Shirt')
  })

  it('says what became of a photograph, a colour and a size', () => {
    expect(productHistoryDetail({ action: 'product.image_changed', detail: { alt: true, position: true, place: { from: 3, to: 1 } } })).toBe('Description, position in the frame and moved from position 3 to 1')
    expect(productHistoryDetail({ action: 'product.part_hidden', detail: { part: 'Size L' } })).toBe('Size L')
    expect(productHistoryDetail({ action: 'product.colour_changed', detail: { from: { name: 'Sky', hex: '#abc', family: null }, to: { name: 'Sky', hex: '#abc', family: 'Blue' } } })).toBe('Sky, listed under Blue in the colour filter')
  })
})
