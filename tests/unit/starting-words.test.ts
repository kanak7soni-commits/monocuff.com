/**
 * The guard on every customer word that can be read without a database, in Stitchford's voice
 * (STITCHFORD.md §2.5, §8; DESIGN.md §13): the starting words of the shop's pages (the home page and
 * its bands, the collections, About and Credits, the journal, the help and legal pages), the size
 * charts and the facts' starting values (src/content), the store's starting content
 * (src/theme/store.ts) and every starting setting, the catalogue (src/server/data/catalogue.ts) and
 * the words of every email, SMS and WhatsApp message (src/content/messages.ts) with the sentences their
 * details say (src/server/message-details.ts). None holds an
 * exclamation mark, says "complimentary" (Free is the word for anything without a charge), offers a
 * service Stitchford does not (STITCHFORD.md §5, §8), uses a hype word the voice avoids, names the
 * old shop's products and places or the shop's former name, makes a remark a professional shop does
 * not make, uses a contraction, or calls fabric cloth. Every string is checked on its own, with its
 * facts filled in from the starting settings; file addresses are left out, as they name no fact. The
 * same rules check the rendered pages in tests/e2e/voice.spec.ts.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { housePagesWith } from '@/content/about'
import { campaigns, servicesWith } from '@/content/campaign'
import { collectionWordsWith } from '@/content/collections'
import { facts, standIn } from '@/content/facts'
import { helpPagesWith } from '@/content/help'
import { buildJournalStories, journalIndexWith } from '@/content/journal'
import { legalPagesWith } from '@/content/legal'
import { MESSAGE_ENDS, MESSAGE_WORDS } from '@/content/messages'
import { sizeCharts } from '@/content/size-charts'
import { plainText } from '@/content/text'
import { startingFacts } from '@/lib/site/facts'
import { startingSettings } from '@/lib/site/starting-settings'
import { CATEGORIES, FABRICS, PRODUCTS } from '@/server/data/catalogue'
import { store } from '@/theme/store'
import { CLOTH, COMPLIMENTARY, CONTRACTION, EXCLAMATION, FORMER_NAME, HYPE, NOT_OFFERED, OLD_SHOP, REMARKS } from '../voice'

const f = startingFacts

/** Every string in a value, with where it is ("about.blocks.3.text"), file addresses left out. */
function strings(value: unknown, where: string): { where: string; text: string }[] {
  if (typeof value === 'string') return [{ where, text: plainText(value) }]
  if (Array.isArray(value)) return value.flatMap((item, i) => strings(item, `${where}.${i}`))
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, item]) => (key === 'src' ? [] : strings(item, `${where}.${key}`)))
  }
  return []
}

/**
 * What the code itself says in a message (a detail's sentence in src/server/message-details.ts, a test
 * email in src/server/messages.ts), read from its source with the TypeScript parser: each string and
 * template, a template reading with each ${…} as a word. It is written with the live settings and the
 * order's own facts, so its templates are as far as a test without a database reaches;
 * tests/integration/message-words.test.ts holds the messages themselves.
 */
function messageTemplates(name: string): { where: string; text: string }[] {
  const file = join(__dirname, '..', '..', 'src', 'server', name)
  const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const found: { where: string; text: string }[] = []
  const where = (n: ts.Node) => `${name}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`
  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node) || ts.isTaggedTemplateExpression(node)) return
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (/[A-Za-z]{2,}\s/.test(node.text)) found.push({ where: where(node), text: node.text })
      return
    }
    if (ts.isTemplateExpression(node)) {
      found.push({ where: where(node), text: [node.head.text, ...node.templateSpans.map((s) => `X${s.literal.text}`)].join('') })
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return found
}

const PAGES = {
  home: { ...campaigns, services: servicesWith(f) },
  collections: collectionWordsWith(f),
  house: housePagesWith(f),
  journal: { index: journalIndexWith(f), stories: buildJournalStories() },
  help: helpPagesWith(f),
  legal: legalPagesWith(f),
  // The words on every page (the announcement, the store's description, the menus and the footer)
  // and every other starting setting: contact, policies and their promises, delivery.
  everyPage: startingSettings,
  // src/content beyond the pages, and the store's starting content (src/theme/store.ts).
  sizeCharts,
  facts: { facts, standIn },
  store,
  messages: { ...MESSAGE_WORDS, ends: MESSAGE_ENDS },
  catalogue: { products: PRODUCTS, fabrics: FABRICS, categories: CATEGORIES },
}

const WORDS = [...Object.entries(PAGES).flatMap(([name, value]) => strings(value, name)), ...messageTemplates('message-details.ts'), ...messageTemplates('messages.ts')]

describe('the starting words of the shop’s pages, settings, catalogue and messages', () => {
  it('cover every source the guard reads', () => {
    for (const name of Object.keys(PAGES)) expect(WORDS.some((w) => w.where.startsWith(`${name}.`)), name).toBe(true)
    // A sample from the message templates, so a change to the parser cannot silently check nothing.
    expect(WORDS.some((w) => w.where.startsWith('message-details.ts:') && w.text.startsWith('If an item does not fit, you can '))).toBe(true)
    expect(WORDS.some((w) => w.where.startsWith('catalogue.products.') && /Oxford cotton/.test(w.text))).toBe(true)
    expect(WORDS.length).toBeGreaterThan(1000)
  })

  it('hold no exclamation mark', () => {
    expect(WORDS.filter((w) => w.text.includes('!'))).toEqual([])
    expect(EXCLAMATION.test('Free delivery!')).toBe(true)
  })

  it('hold no line break, which the shop would show; a message keeps its own', () => {
    expect(WORDS.filter((w) => !w.where.startsWith('message') && /[\r\n]/.test(w.text))).toEqual([])
  })

  it('never say complimentary: Free is the word for anything without a charge', () => {
    expect(WORDS.filter((w) => COMPLIMENTARY.test(w.text))).toEqual([])
  })

  it('offer none of the services Stitchford does not', () => {
    expect(WORDS.filter((w) => NOT_OFFERED.test(w.text))).toEqual([])
  })

  it('use none of the hype words', () => {
    expect(WORDS.filter((w) => HYPE.test(w.text))).toEqual([])
  })

  it('name none of the old shop’s products or places, nor the shop’s former name', () => {
    expect(WORDS.filter((w) => OLD_SHOP.test(w.text) || FORMER_NAME.test(w.text))).toEqual([])
  })

  it('make no remark a professional shop does not make', () => {
    expect(WORDS.filter((w) => REMARKS.test(w.text))).toEqual([])
  })

  it('are written in full, without contractions', () => {
    expect(WORDS.filter((w) => CONTRACTION.test(w.text))).toEqual([])
  })

  it('say fabric, never cloth', () => {
    expect(WORDS.filter((w) => CLOTH.test(w.text))).toEqual([])
  })

  it('catch what they are meant to catch, and leave what they are not', () => {
    for (const bad of ['Book a fitting', 'Free alterations within 30 days', 'We repair what we make', 'Visit the atelier', 'Careers', 'Gift cards', 'Gift wrapping', 'Add a gift note', 'Diwali gifts', 'No-cost EMI from ₹1,000 a month', 'Speak to a client advisor', 'Client services']) {
      expect(NOT_OFFERED.test(bad), bad).toBe(true)
    }
    for (const kept of ['Items that have been altered cannot be returned.', 'unworn, unwashed and unaltered', 'Returning a gift', 'How a shirt should fit', 'a shirt that fits well', 'Customer care']) {
      expect(NOT_OFFERED.test(kept), kept).toBe(false)
    }
    for (const bad of ['Elevate your wardrobe', 'A curated edit', 'Timeless style', 'Premium cotton', 'A must-have', 'A steal at this price', 'Hurry, while stocks last', 'Luxury shirts', 'Bespoke tailoring', 'Artisanal craft']) {
      expect(HYPE.test(bad), bad).toBe(true)
    }
    for (const kept of ['Steel grey', 'A stealthy grey', 'Shirts for every day']) expect(HYPE.test(kept), kept).toBe(false)
    for (const bad of ['The Reading Coat in loden', 'Coats & jackets', 'Lambswool knitwear', 'Driving gloves', 'Wool flannel', 'Made in Guimarães', 'Woven in Biella', 'The Tenter journal', 'A cashmere jumper']) {
      expect(OLD_SHOP.test(bad), bad).toBe(true)
    }
    for (const bad of ['We only make shirts.', 'It holds together at the moment', 'Return it whenever you like', 'No two look alike']) expect(REMARKS.test(bad), bad).toBe(true)
    for (const kept of ['Only two are left in M', 'The only size in stock', 'Returned within 15 days']) expect(REMARKS.test(kept), kept).toBe(false)
    for (const bad of ['We’ll replace it', 'It can’t be returned', 'You’ve signed in']) expect(CONTRACTION.test(bad), bad).toBe(true)
    for (const kept of ['Stitchford’s customer care', 'the customer’s order', 'We will replace it']) expect(CONTRACTION.test(kept), kept).toBe(false)
    for (const kept of ['Oxford cotton', 'A button-down collar', 'Cotton-linen', 'Light shirting denim', 'Woven in Ahmedabad', 'Wear it under a jacket or on its own']) {
      expect(OLD_SHOP.test(kept), kept).toBe(false)
    }
  })
})
