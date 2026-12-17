/**
 * The starting words of the shop's pages, in monocuff's voice (MONOCUFF.md §2.5, §8; DESIGN.md §13):
 * the home page and its bands, the collections, About and Credits, the journal, the help and legal
 * pages, and the words every page shares (the announcement, the menus, the footer). None holds an
 * exclamation mark, says "complimentary" (Free is the word for anything without a charge), offers a
 * service monocuff does not (MONOCUFF.md §5, §8) or uses a hype word the voice avoids. Every string
 * is checked on its own, with its facts filled in from the starting settings; file addresses are
 * left out, as they name no fact (the editorial photographs keep their file names until the pictures
 * replace them).
 */
import { describe, expect, it } from 'vitest'
import { housePagesWith } from '@/content/about'
import { campaignsWith, servicesWith } from '@/content/campaign'
import { collectionWordsWith } from '@/content/collections'
import { helpPagesWith } from '@/content/help'
import { buildJournalStories, journalIndexWith } from '@/content/journal'
import { legalPagesWith } from '@/content/legal'
import { plainText } from '@/content/text'
import { startingFacts } from '@/lib/site/facts'
import { startingSettings } from '@/lib/site/starting-settings'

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

const PAGES = {
  home: { ...campaignsWith(f), services: servicesWith(f) },
  collections: collectionWordsWith(f),
  house: housePagesWith(f),
  journal: { index: journalIndexWith(f), stories: buildJournalStories() },
  help: helpPagesWith(f),
  legal: legalPagesWith(f),
  // The words on every page: the announcement, the store's description, the menus and the footer.
  everyPage: { store: startingSettings.store, menus: startingSettings.menus },
}

const WORDS = Object.entries(PAGES).flatMap(([name, value]) => strings(value, name))

/** What the voice never uses (MONOCUFF.md §2.5; the working rules add luxury, bespoke and artisanal). */
const HYPE = /\b(elevat(e|es|ed|ing)|curated|timeless|premium|must-haves?|steals?|hurry|luxur(y|ious)|bespoke|artisanal)\b/i

/**
 * The services monocuff does not offer (MONOCUFF.md §5, §8): fittings, alterations and repairs, an
 * atelier, careers, gift cards, gift wrap and gift notes, a gifting season or Diwali band, EMI and a
 * client advisor ("Client services" is Customer care). "Unaltered" and "altered" describe a return's
 * condition, and a gift is something a customer may buy or return: neither is a service.
 */
const NOT_OFFERED =
  /\b(fittings?|alterations?|repair(s|ed|ing)?|atelier|careers?|gift ?cards?|gift ?wrap(ping|ped)?|gift notes?|gifting|diwali|client advisors?|client services|book a fitting)\b|\bEMI\b|no-cost/i

describe('the starting words of the shop’s pages', () => {
  it('cover every page the step rewrote', () => {
    for (const name of Object.keys(PAGES)) expect(WORDS.some((w) => w.where.startsWith(`${name}.`)), name).toBe(true)
    expect(WORDS.length).toBeGreaterThan(500)
  })

  it('hold no exclamation mark', () => {
    expect(WORDS.filter((w) => w.text.includes('!'))).toEqual([])
  })

  it('never say complimentary: Free is the word for anything without a charge', () => {
    expect(WORDS.filter((w) => /complimentary/i.test(w.text))).toEqual([])
  })

  it('offer none of the services monocuff does not', () => {
    expect(WORDS.filter((w) => NOT_OFFERED.test(w.text))).toEqual([])
  })

  it('use none of the hype words', () => {
    expect(WORDS.filter((w) => HYPE.test(w.text))).toEqual([])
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
  })
})
