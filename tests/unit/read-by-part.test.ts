import { describe, expect, it } from 'vitest'
import type { z } from 'zod'
import { asWritten, readByPart } from '@/lib/site/read-by-part'
import { collectionsDocumentSchema, pageDocumentSchema, storyDocumentSchema } from '@/lib/site/content'
import { DOCUMENT_KEYS, documentDefinition } from '@/lib/site/documents'
import { startingDocument, startingPages, startingStories } from '@/server/site/starting-content'

/* Stored words that no longer pass their checks: one part never takes the others with it, and their editor offers them as they were written. */

const collections = startingDocument('collections')
const own = { ...collections, introductions: { ...collections.introductions, 'men/linen-shirts': 'Our own words for linen.', 'men/sale': 'Our own words for the sale.' } }

describe('stored words that fail their checks', () => {
  it('keep every part but the one that fails, which starts again', () => {
    const stored = { ...own, introductions: { ...own.introductions, 'men/oxford-shirts': 5 }, filtersLeftOut: ['sizes', 'nothing-like-it'] }
    const read = readByPart(collectionsDocumentSchema, stored, collections)
    expect(read).toEqual({ ...own, introductions: { ...own.introductions, 'men/oxford-shirts': collections.introductions['men/oxford-shirts'] }, filtersLeftOut: ['sizes'] })
  })

  it('leave out what has no starting words: an entry, a section, a page’s own block', () => {
    const { ['men/linen-shirts']: _, ...introductions } = own.introductions
    void _
    expect(readByPart(collectionsDocumentSchema, { ...own, introductions: { ...own.introductions, 'men/linen-shirts': 5, 'men/Not an address': 'x' } }, { ...collections, introductions: {} })?.introductions).toEqual(introductions)
    const [page] = startingPages()
    const blocks = page!.document.blocks
    const stored = { ...page!.document, blocks: [blocks[0], { type: 'p', text: '' }, { type: 'video', src: '/film.mp4' }, blocks[1], { type: 'image', src: '', alt: '' }] }
    expect(readByPart(pageDocumentSchema, stored, null)).toEqual({ ...page!.document, blocks: [blocks[0], blocks[1]] })
  })

  it('read whole when they are only longer than their field allows', () => {
    const long = `${'Soft, light shirts for warm days. '.repeat(20)}See [Oxford shirts](/men/oxford-shirts).`
    const stored = { ...own, introductions: { ...own.introductions, 'men/oxford-shirts': ` ${long} ` } }
    expect(readByPart(collectionsDocumentSchema, stored, collections)).toEqual({ ...own, introductions: { ...own.introductions, 'men/oxford-shirts': long } })
    const [page] = startingPages()
    const blocks = [{ type: 'note', text: long }, { type: 'list', items: ['A point.', long] }]
    expect(readByPart(pageDocumentSchema, { ...page!.document, blocks }, null)?.blocks).toEqual(blocks)
  })

  it('answer nothing when nothing is left of them', () => {
    expect(readByPart(pageDocumentSchema, { blocks: [] }, null)).toBeNull()
    expect(readByPart(pageDocumentSchema, 'words', null)).toBeNull()
  })

  it('lose no other part in any document, page or story of the shop, whichever part fails', () => {
    const written: { name: string; schema: z.ZodType; value: Record<string, unknown> }[] = [
      ...DOCUMENT_KEYS.map((key) => ({ name: key, schema: documentDefinition(key).schema as z.ZodType, value: startingDocument(key) as unknown as Record<string, unknown> })),
      ...startingPages().map((page) => ({ name: page.href, schema: pageDocumentSchema, value: page.document as unknown as Record<string, unknown> })),
      ...startingStories().map((story) => ({ name: story.slug, schema: storyDocumentSchema, value: story.document as unknown as Record<string, unknown> })),
    ]
    for (const { name, schema, value } of written) {
      const whole = schema.parse(value) as Record<string, unknown>
      for (const part of Object.keys(value)) {
        for (const broken of [5, 'x'.repeat(5_000), { nothing: 'like it' }]) {
          const read = readByPart(schema, { ...value, [part]: broken }, value) as Record<string, unknown> | null
          expect(read, `${name}: ${part}`).not.toBeNull()
          for (const other of Object.keys(whole)) if (other !== part) expect(read![other], `${name}: ${other}, with ${part} broken`).toEqual(whole[other])
        }
      }
    }
  })
})

describe('stored words for their editor', () => {
  const long = 'Our own words. '.repeat(40).trim()

  it('are as they were written where they fail, with what was added to the shop since', () => {
    const { empty: _, ...earlier } = own
    void _
    const stored = { ...earlier, introductions: { ...own.introductions, 'men/linen-shirts': long, 'men/sale': '' } }
    const read = readByPart(collectionsDocumentSchema, stored, collections)!
    expect(read.introductions['men/sale']).toBe(collections.introductions['men/sale'])
    expect(asWritten(collectionsDocumentSchema, stored, read).introductions).toEqual(stored.introductions)
    const journal = documentDefinition('journal.index').schema
    const index = { title: 'Our journal', intro: long, description: 'Fit, fabric and care, written for the people who wear our shirts.' }
    expect(asWritten(journal, index, readByPart(journal, index, startingDocument('journal.index')))).toEqual({ ...index, shown: true, kinds: ['Fit', 'Fabric', 'Care'] })
  })

  it('are the ones read when they pass, or when no editor wrote them', () => {
    expect(asWritten(collectionsDocumentSchema, { ...own }, own)).toBe(own)
    expect(asWritten(collectionsDocumentSchema, { ...own, introductions: 'x' }, own)).toBe(own)
    expect(asWritten(collectionsDocumentSchema, null, own)).toBe(own)
  })
})
