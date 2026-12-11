/**
 * Facts that the copy states in one place and the code decides in another must agree: the banks
 * named for no-cost EMI and the cards offered at checkout, the pieces that come with complimentary
 * sleeve and hem alterations, and the fabrics a collection's introduction promises.
 */
import { describe, expect, it } from 'vitest'
import { atelier, campaigns } from '@/content/campaign'
import { standIn } from '@/content/facts'
import { offersSleeveAndHemAlterations } from '@/lib/product-page'
import { CATEGORIES, FABRICS, PRODUCTS } from '@/server/data/catalogue'
import { EMI_BANKS } from '@/server/payments/types'

describe('no-cost EMI', () => {
  it('is offered at checkout on the cards the terms and FAQs name, and no others', () => {
    // "HDFC Bank, ICICI Bank, Axis Bank and SBI" (the Checkout board) against the card list.
    const named = standIn.noCostEmiBanks.split(/, | and /).map((b) => b.trim())
    const offered = EMI_BANKS.map((bank) => bank.replace(/ Card$/, ''))
    expect([...offered].sort()).toEqual([...named].sort())
  })
})

describe('complimentary sleeve and hem alterations', () => {
  it('are offered on coats and trousers, never on shirts, knitwear or accessories', () => {
    expect(offersSleeveAndHemAlterations('coats-jackets', 'one-size')).toBe(true)
    expect(offersSleeveAndHemAlterations('trousers', 'one-size')).toBe(true)
    expect(offersSleeveAndHemAlterations('oxford-shirts', 'shirt')).toBe(false)
    // A piece sized as a shirt is a shirt, whatever its category's address.
    expect(offersSleeveAndHemAlterations('coats-jackets', 'shirt')).toBe(false)
    expect(offersSleeveAndHemAlterations('knitwear', 'one-size')).toBe(false)
    expect(offersSleeveAndHemAlterations('accessories', 'one-size')).toBe(false)
  })

  it('go with no piece in the catalogue: the shop sells shirts, which the pages never promise to alter', () => {
    for (const p of PRODUCTS) expect(offersSleeveAndHemAlterations(p.category, p.sizeSystem), p.name).toBe(false)
  })
})

describe('collection introductions', () => {
  const MATERIALS = ['wool', 'loden', 'cotton', 'merino', 'lambswool', 'silk', 'linen', 'leather', 'poplin', 'cashmere', 'tweed', 'oxford', 'denim', 'chambray', 'seersucker', 'flannel']

  it('name only fabrics that a piece in the collection is made of', () => {
    const wrong: string[] = []
    for (const c of CATEGORIES) {
      const pieces = PRODUCTS.filter((p) => p.category === c.slug && (p.side === c.side || p.side === 'unisex'))
      // An empty collection says so ("Nothing here at the moment"); its line describes what is to come.
      if (!pieces.length) continue
      const made = pieces.map((p) => `${p.name} ${p.fabricLine} ${p.summary}`.toLowerCase()).join(' ')
      for (const word of MATERIALS) {
        if (new RegExp(`\\b${word}\\b`, 'i').test(c.description) && !made.includes(word)) wrong.push(`${c.side}/${c.slug}: ${word}`)
      }
    }
    expect(wrong).toEqual([])
  })

  it('promise no kinds of goods the shop does not sell: every collection is of shirts', () => {
    for (const c of CATEGORIES) {
      expect(c.description, c.slug).not.toMatch(/leather goods|bags|belts|scarves|coats?\b|knitwear|trousers|dresses/i)
      expect(c.name, c.slug).toMatch(/shirts$/)
    }
  })
})

describe('the brand package’s sample facts', () => {
  // DESIGN.md §16: facts in the brand samples and mocks wait for the owner to confirm them before any
  // reaches customer copy (a Bengaluru workshop, collar sizes, a three-shirt offer, a 2 pm cut-off,
  // Oxford washed before cutting, single-needle seams, a model's caption, the labels Pre-washed and
  // Easy iron).
  const UNCONFIRMED = /Bengaluru|collar sizes?\b|2,799|\b2 pm\b|washed before cutting|single-needle|Rohan|pre-washed|easy iron/i

  it('stay out of the starting catalogue: its products, fabrics and shirt types', () => {
    // The photographs' files and descriptions are left out: they name no fact.
    for (const p of PRODUCTS) expect(JSON.stringify({ ...p, images: [] }), p.name).not.toMatch(UNCONFIRMED)
    for (const f of FABRICS) expect(JSON.stringify(f), f.name).not.toMatch(UNCONFIRMED)
    for (const c of CATEGORIES) expect(JSON.stringify(c), c.slug).not.toMatch(UNCONFIRMED)
  })

  it('stay out of the home page’s starting words: the campaign and the making band', () => {
    expect(JSON.stringify(campaigns)).not.toMatch(UNCONFIRMED)
    expect(JSON.stringify(atelier)).not.toMatch(UNCONFIRMED)
  })
})
