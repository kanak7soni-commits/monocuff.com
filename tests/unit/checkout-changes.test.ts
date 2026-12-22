import { describe, expect, it } from 'vitest'
import { laterArrivalRefusal, returnsRefusal, sameLineSet, totalChangedRefusal } from '@/lib/checkout-changes'

describe('what checkout showed against the order', () => {
  it('compares the lines as sizes and quantities, in any order', () => {
    const a = [
      { variantId: 3, quantity: 1 },
      { variantId: 9, quantity: 2 },
    ]
    expect(sameLineSet(a, [...a].reverse())).toBe(true)
    expect(sameLineSet(a, [{ variantId: 3, quantity: 1 }, { variantId: 9, quantity: 1 }])).toBe(false)
    expect(sameLineSet(a, [{ variantId: 3, quantity: 1 }, { variantId: 8, quantity: 2 }])).toBe(false)
    expect(sameLineSet(a, a.slice(0, 1))).toBe(false)
    expect(sameLineSet([], [])).toBe(true)
  })

  it('says the new total with the amount apart, for a .price span', () => {
    const words = totalChangedRefusal(20_000_00)
    expect(words.text).toBe('Your total is now ₹20,000. You have not been charged. Please review your order and place it again.')
    expect(`${words.lead}₹20,000${words.tail}`).toBe(words.text)
    expect(words.total).toBe(20_000_00)
  })

  it('says a later delivery date', () => {
    expect(laterArrivalRefusal('Wednesday 6 January')).toBe('Your order will now arrive on Wednesday 6 January. You have not been charged. Please review your order and place it again.')
  })

  it('says return terms that have become stricter, and nothing when they are as shown or better', () => {
    const again = 'You have not been charged. Please review your order and place it again.'
    const [oxford, denim] = [{ variantId: 1, name: 'The Oxford Shirt' }, { variantId: 2, name: 'The Denim Shirt' }]
    const shown = { lines: [{ variantId: 1 }, { variantId: 2 }], fee: 0, by: 'pickup' as const }
    const now = (lines: Parameters<typeof returnsRefusal>[0]['lines'], fee = 0, by: 'pickup' | 'customer' = 'pickup') => returnsRefusal({ lines, fee, by }, shown)
    expect(now([oxford, denim])).toBeNull()
    expect(now([{ ...oxford, noReturns: true }, denim])).toBe(`The Oxford Shirt can no longer be returned or exchanged, unless faulty, delivered late or not what you ordered. ${again}`)
    expect(now([{ ...oxford, noReturns: true }, { ...denim, noReturns: true }], 99_00)).toBe(`The Oxford Shirt and the Denim Shirt can no longer be returned or exchanged, unless faulty, delivered late or not what you ordered. ${again}`)
    expect(now([{ ...oxford, noReturns: true }, { ...denim, exchangeOnly: true }])).toBe(
      `The Oxford Shirt can no longer be returned or exchanged, unless faulty, delivered late or not what you ordered. The Denim Shirt can now only be exchanged for another size, unless faulty, delivered late or not what you ordered. ${again}`,
    )
    expect(now([oxford, denim], 99_00)).toBe(`A fee of ₹99 now applies to returns. ${again}`)
    expect(now([oxford, denim], 0, 'customer')).toBe(`Doorstep pickup is no longer available for returns, which customers now send to us by tracked courier. ${again}`)
    // As shown already, better than shown, and a page from before the fee and the way back were shown.
    expect(returnsRefusal({ lines: [{ ...oxford, exchangeOnly: true }], fee: 0, by: 'pickup' }, { lines: [{ variantId: 1, noReturns: true }], fee: 99_00, by: 'customer' })).toBeNull()
    expect(returnsRefusal({ lines: [oxford], fee: 99_00, by: 'customer' }, { lines: [{ variantId: 1 }] })).toBeNull()
    // Nothing in the bag could be sent back.
    expect(returnsRefusal({ lines: [{ ...oxford, noReturns: true }], fee: 0, by: 'customer' }, { lines: [{ variantId: 1, noReturns: true }], fee: 0, by: 'pickup' })).toBeNull()
  })
})
