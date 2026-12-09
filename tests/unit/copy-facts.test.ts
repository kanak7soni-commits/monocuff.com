/**
 * Facts that the copy states in one place and the code decides in another must agree: the banks
 * named for no-cost EMI and the cards offered at checkout, the pieces that come with complimentary
 * sleeve and hem alterations, and the fabrics a collection's introduction promises.
 */
import { describe, expect, it } from 'vitest'
import { standIn } from '@/content/facts'
import { offersSleeveAndHemAlterations } from '@/lib/product-page'
import { CATEGORIES, PRODUCTS } from '@/server/data/catalogue'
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
  it('are offered on coats and trousers, never on knitwear, slips or gloves', () => {
    expect(offersSleeveAndHemAlterations('coats-jackets', 'women-letter')).toBe(true)
    expect(offersSleeveAndHemAlterations('coats-jackets', 'men-chest')).toBe(true)
    expect(offersSleeveAndHemAlterations('trousers', 'men-chest')).toBe(true)
    expect(offersSleeveAndHemAlterations('knitwear', 'women-letter')).toBe(false)
    expect(offersSleeveAndHemAlterations('dresses', 'women-letter')).toBe(false)
    expect(offersSleeveAndHemAlterations('accessories', 'glove')).toBe(false)
  })

  it('go with every coat in the catalogue, as the collection page says ("Every coat includes…")', () => {
    for (const p of PRODUCTS.filter((p) => p.category === 'coats-jackets')) {
      expect(offersSleeveAndHemAlterations(p.category, p.sizeSystem), p.name).toBe(true)
    }
  })
})

describe('collection introductions', () => {
  const MATERIALS = ['wool', 'loden', 'cotton', 'merino', 'lambswool', 'silk', 'linen', 'leather', 'poplin', 'cashmere', 'tweed']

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

  it('promise no kinds of goods the collection does not hold', () => {
    const accessories = CATEGORIES.filter((c) => c.slug === 'accessories')
    for (const c of accessories) expect(c.description).not.toMatch(/leather goods|bags|belts|scarves/i)
  })
})
