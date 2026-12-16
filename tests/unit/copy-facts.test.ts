/**
 * Facts that the copy states in one place and the code decides in another must agree: the pieces
 * that come with complimentary sleeve and hem alterations, the fabrics a collection's
 * introduction promises, and what the money rules make free.
 */
import { describe, expect, it } from 'vitest'
import { atelier, campaigns } from '@/content/campaign'
import { collectionDescription } from '@/content/collections'
import { factValues, startingFacts } from '@/lib/site/facts'
import { startingSettings } from '@/lib/site/starting-settings'
import { helpPagesWith } from '@/content/help'
import { legalPagesWith } from '@/content/legal'
import { offersSleeveAndHemAlterations } from '@/lib/product-page'
import { CATEGORIES, FABRICS, PRODUCTS } from '@/server/data/catalogue'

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
  // reaches customer copy (a Bengaluru workshop, collar sizes, a three-shirt offer, Oxford washed
  // before cutting, single-needle seams, a model's caption, the labels Pre-washed and Easy iron). The
  // samples' first 2 pm cut-off is gone too: standard orders leave the next working day (MONOCUFF.md §5).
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

describe('what the returns pages promise to pay back', () => {
  const pages = [...helpPagesWith(startingFacts), ...legalPagesWith(startingFacts)]
  const words = pages.flatMap((page) => page.blocks.map((block) => JSON.stringify(block))).join(' ')

  it('pays the courier charge for a return sent by the customer apart from the refund, which can be no more than was paid', () => {
    // The office refunds no more than an order took (src/server/admin/refunds.ts), so a courier
    // charge promised "with your refund" could not be paid once the items had been refunded.
    expect(words).not.toMatch(/courier charge[^.]*with your refund/i)
    expect(words).toMatch(/courier charge back, up to ₹[\d,]+, separately from your refund/)
  })

  it('refunds to the original payment, never to a store credit nothing could be spent on (MONOCUFF.md §5)', () => {
    // The terms once listed the store's credit as a way to pay, spent "with our client advisors or at our atelier".
    expect(words).not.toMatch(/ credit instead of a refund|credit for its value|spent on orders placed with/i)
    const terms = legalPagesWith(startingFacts).find((page) => page.slug === 'terms')!
    const ways = terms.blocks.flatMap((block) => (block.type === 'list' ? block.items.map((item) => (typeof item === 'string' ? item : item.text)) : []))
    expect(ways.some((item) => /^Cash on delivery/.test(item))).toBe(true)
    expect(ways.filter((item) => /\bcredit$/i.test(item))).toEqual([])
  })

  it('gives the delivery charge and the cash on delivery fee back for a faulty item, as the return page says', () => {
    expect(words).toMatch(/refund you in full, including any delivery charge and cash on delivery fee/)
    expect(words).toMatch(/not refunded on a return, unless (the|an) item is faulty or not what you ordered/)
  })
})

describe('the free-delivery rule in the starting pages', () => {
  const words = (settings: typeof startingSettings) => {
    const f = factValues(settings)
    return [...helpPagesWith(f), ...legalPagesWith(f)].flatMap((page) => [page.description ?? '', page.intro ?? '', ...page.blocks.map((block) => JSON.stringify(block))]).join(' ')
  }

  it('states the threshold and the fee as the settings have them', () => {
    expect(words(startingSettings)).toMatch(/Standard delivery is free on orders of ₹999 or more, and ₹79 below that/)
  })

  it('says delivery is free on every order once the fee or the threshold is ₹0, never "₹0 or more" or "₹0 below that"', () => {
    // The pages once read "free on orders of ₹0 or more, and ₹79 on smaller orders".
    for (const change of [{ standardFee: 0 }, { freeDeliveryFrom: 0 }]) {
      const text = words({ ...startingSettings, policies: { ...startingSettings.policies, ...change } })
      expect(text).toMatch(/Standard delivery is free on every order/)
      expect(text).not.toMatch(/₹0\b/)
    }
  })
})

describe('a collection’s description for search results', () => {
  it('falls back to the free returns, not free delivery, which starts at an amount (MONOCUFF.md §5)', () => {
    const fallback = collectionDescription(null, 'Linen shirts', 'monocuff')
    expect(fallback).toBe('Linen shirts from monocuff, with free returns across India.')
    expect(fallback).not.toMatch(/delivery/i)
    // An introduction long enough to describe the collection is used instead.
    expect(collectionDescription('Linen shirts woven in Kerala and cut for the heat. More below.', 'Linen shirts', 'monocuff')).toBe(
      'Linen shirts woven in Kerala and cut for the heat.',
    )
  })
})
