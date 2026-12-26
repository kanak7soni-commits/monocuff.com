import { describe, expect, it } from 'vitest'
import type { Block } from '@/content/types'
import { copyBlock } from '@/lib/site/block-editing'
import { collectionPart, SHARED_PART, type CollectionWordsPart } from '@/lib/site/collection-parts'
import { collectionsDocumentSchema, type CollectionsDocument } from '@/lib/site/content'
import { differs, keptEntry, keptKey, outlived, readKept, withKept } from '@/lib/site/kept-words'

describe('words kept in the browser', () => {
  const now = new Date('2026-12-22T10:00:00Z')
  const entry = keptEntry({ value: { title: 'Delivery', intro: 'Free.' }, stored: { title: 'Shipping', intro: 'Free.' }, version: 4 }, 'value', new Date('2026-12-20T10:00:00Z'))

  it('come back with the version they were typed on, for two weeks', () => {
    expect(readKept(entry, 'value', now)).toEqual({ value: { title: 'Delivery', intro: 'Free.' }, stored: { title: 'Shipping', intro: 'Free.' }, version: 4, at: new Date('2026-12-20T10:00:00Z') })
    expect(readKept(entry, 'value', new Date('2027-01-04T10:00:00Z'))).toBeNull()
  })

  it('are nothing when there are none or they cannot be read', () => {
    for (const bad of [null, '', '{', '{"version":1}', '{"value":{},"stored":{},"version":"4","at":"2026-12-20T10:00:00Z"}', '{"value":{},"stored":{},"version":4,"at":"soon"}']) expect(readKept(bad, 'value', now)).toBeNull()
  })

  it('are each person’s own, and go once they are too old for anybody', () => {
    const [priya, arjun] = [keptKey('0b8e2f0c-1111', 'page-12'), keptKey('7c1d9a44-2222', 'page-12')]
    expect(priya).not.toBe(arjun)
    expect([priya, arjun].map((key) => outlived(key, entry, now))).toEqual([false, false])
    expect(outlived(priya, entry, new Date('2027-01-04T10:00:00Z'))).toBe(true)
    for (const unread of [null, '', '{', '{"version":1}', '{"at":"soon"}']) expect(outlived(priya, unread, now)).toBe(true)
    // What else the browser keeps for the office stays.
    expect(outlived('stitchford-label-size', 'a4', new Date('2028-01-01T00:00:00Z'))).toBe(false)
  })

  it('are offered only when the editor does not hold all that was changed', () => {
    const kept = readKept<{ title: string; intro: string }>(entry, 'value', now)!
    expect(differs(kept, { title: 'Delivery', intro: 'Free.' })).toBe(false)
    expect(differs(kept, { title: 'Delivery', intro: 'Free from ₹999.' })).toBe(false)
    expect(differs(kept, { title: 'Shipping', intro: 'Free.' })).toBe(true)
  })

  it('go back into the document as a colleague has saved it since, whose words stay', () => {
    const kept = readKept<{ title: string; intro: string }>(entry, 'value', now)!
    expect(withKept(kept, { title: 'Shipping', intro: 'Free from ₹999.' })).toEqual({ title: 'Delivery', intro: 'Free from ₹999.' })
  })

  it('are not offered from an entry that does not say what was stored then: put back, they would undo what was saved since', () => {
    expect(readKept('{"value":{"title":"Delivery"},"version":4,"at":"2026-12-20T10:00:00Z"}', 'value', now)).toBeNull()
  })
})

describe('the words of one collection, whose document holds every collection', () => {
  const now = new Date('2026-12-22T10:00:00Z')
  const at = new Date('2026-12-20T10:00:00Z')
  const sentence = { before: 'There are currently no', after: 'available.' }
  const row = (slug: string, title: string): CollectionsDocument['lookRows'][number] => ({ side: 'men', slug, eyebrow: '{{season}}', title, caption: 'A caption.', productSlugs: ['the-oxford-shirt'], image: { src: '/images/a.jpg', alt: 'A shirt' } })
  /** A document with something in every field it can have. */
  const stored: CollectionsDocument = {
    introductions: { 'men/oxford-shirts': 'Oxford shirts.', 'men/linen-shirts': 'Linen shirts.' },
    lookRows: [row('oxford-shirts', 'Oxford'), row('linen-shirts', 'Linen')],
    search: { 'men/oxford-shirts': { title: 'Oxford shirts', description: undefined }, 'men/sale': { title: 'Sale', description: undefined } },
    pictures: { 'men/oxford-shirts': { src: '/images/b.jpg', alt: 'A folded shirt' } },
    sorts: { 'men/linen-shirts': 'price-asc' },
    filtersLeftOut: ['fabrics'],
    soldOutLast: false,
    empty: { title: 'No products available', category: { women: sentence, men: sentence }, categoryOneSide: { women: sentence, men: sentence }, newIn: 'New items soon.', saleTitle: 'No sale', sale: 'No items on sale.' },
  }
  const oxford = collectionPart('men/oxford-shirts')
  const linen = collectionPart('men/linen-shirts')

  it('go back alone, into the document as it is by then', () => {
    // Typed on Oxford shirts and left. Linen shirts, the Sale and the filters are published after that.
    const typed = { ...stored, introductions: { ...stored.introductions, 'men/oxford-shirts': 'Typed and left.' } }
    const kept = readKept<CollectionWordsPart>(keptEntry({ value: oxford.of(typed), stored: oxford.of(stored), version: 4 }, 'part', at), 'part', now)!
    const published: CollectionsDocument = {
      ...stored,
      introductions: { 'men/oxford-shirts': 'Oxford shirts.', 'men/linen-shirts': 'Published since.', 'men/sale': 'Added since.' },
      lookRows: [row('linen-shirts', 'Changed since'), row('oxford-shirts', 'Oxford')],
      search: { 'men/oxford-shirts': { title: 'Oxford shirts', description: undefined } },
      sorts: { 'men/sale': 'price-desc' },
      filtersLeftOut: undefined,
    }
    expect(differs(kept, oxford.of(published))).toBe(true)
    expect(oxford.into(published, withKept(kept, oxford.of(published)))).toEqual({ ...published, introductions: { ...published.introductions, 'men/oxford-shirts': 'Typed and left.' } })
    // The other way round: what every collection shares, typed and left, leaves both collections as they are.
    const shared = readKept<ReturnType<typeof SHARED_PART.of>>(keptEntry({ value: SHARED_PART.of({ ...typed, filtersLeftOut: ['sizes'] }), stored: SHARED_PART.of(stored), version: 4 }, 'part', at), 'part', now)!
    expect(SHARED_PART.into(published, withKept(shared, SHARED_PART.of(published)))).toEqual({ ...published, filtersLeftOut: ['sizes'] })
    // Sold-out items stay as the shop has them by then in words kept before their place was a choice.
    const { filtersLeftOut, empty } = shared.value
    expect(SHARED_PART.into({ ...published, soldOutLast: false }, { filtersLeftOut, empty })).toMatchObject({ soldOutLast: false })
    expect(SHARED_PART.of({ ...published, soldOutLast: undefined }).soldOutLast).toBe(true)
    expect(SHARED_PART.into(published, { ...SHARED_PART.of(published), soldOutLast: false }).soldOutLast).toBe(false)
  })

  it('are not offered while its own words are the same, whatever has changed in the others', () => {
    const kept = readKept<CollectionWordsPart>(keptEntry({ value: oxford.of(stored), stored: {}, version: 4 }, 'part', at), 'part', now)!
    expect(differs(kept, oxford.of({ ...stored, introductions: { ...stored.introductions, 'men/linen-shirts': 'Published since.' }, filtersLeftOut: undefined }))).toBe(false)
  })

  it('take out what was taken out, and put in what the collection did not have', () => {
    const bare = { introductions: {}, lookRows: [] }
    expect(oxford.into(stored, {})).toEqual({
      ...stored,
      introductions: { 'men/linen-shirts': 'Linen shirts.' },
      lookRows: [row('linen-shirts', 'Linen')],
      search: { 'men/sale': { title: 'Sale', description: undefined } },
      pictures: {},
    })
    expect(linen.into(bare, linen.of(stored))).toEqual({ introductions: { 'men/linen-shirts': 'Linen shirts.' }, lookRows: [row('linen-shirts', 'Linen')], sorts: { 'men/linen-shirts': 'price-asc' } })
    expect(linen.into(bare, linen.of(bare))).toEqual(bare)
  })

  it('and what every collection shares are the whole document between them', () => {
    // A field added to the document has to be some screen's part, or its words would not be kept.
    expect(Object.keys(stored).sort()).toEqual(Object.keys(collectionsDocumentSchema.shape).sort())
    const parts = [oxford, linen, collectionPart('men/sale')].reduce((value, part) => part.into(value, part.of(stored)), { introductions: {}, lookRows: [] } as CollectionsDocument)
    expect(SHARED_PART.into(parts, SHARED_PART.of(stored))).toEqual(stored)
  })

  it('are dropped when they were kept as a whole document, before each screen kept its part', () => {
    const before = JSON.stringify({ value: stored, stored, version: 4, at: at.toISOString() })
    expect(readKept(before, 'part', now)).toBeNull()
    // A page's words are its whole document, before and now.
    expect(readKept(before, 'value', now)?.version).toBe(4)
    expect(readKept(keptEntry({ value: oxford.of(stored), stored: {}, version: 4 }, 'part', at), 'value', now)).toBeNull()
  })
})

describe('a section duplicated', () => {
  const blocks: Block[] = [
    { type: 'h2', text: 'Delivery times', id: 'delivery-times' },
    { type: 'list', items: ['One', { text: 'Two', shownWhen: ['both'] }] },
  ]

  it('is the same but for a heading’s link, which stays unique', () => {
    expect(copyBlock(blocks, 0)).toEqual({ type: 'h2', text: 'Delivery times', id: 'delivery-times-2' })
    const list = copyBlock(blocks, 1)
    expect(list).toEqual(blocks[1])
    expect((list as Extract<Block, { type: 'list' }>).items).not.toBe((blocks[1] as Extract<Block, { type: 'list' }>).items)
  })
})
