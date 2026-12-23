/** What is said of refunds (src/lib/refunds.ts): payments that came too late, and what an amount holds. */
import { describe, expect, it } from 'vitest'
import { feesBeside, feesLeft, receivedTooLate, REFUND_DUE, refundInWords, returnFeesNote } from '@/lib/refunds'

describe('a payment received after its order was given up', () => {
  it('is the amount to refund, and nothing while no money came', () => {
    const paid = { amount: 1_099_00, events: [{ type: 'created' }, { type: 'captured' }, { type: REFUND_DUE }] }
    expect(receivedTooLate([paid, { amount: 1_099_00, events: [{ type: 'created' }] }])).toBe(1_099_00)
    expect(receivedTooLate([{ amount: 1_099_00, events: [{ type: 'created' }, { type: 'captured' }] }])).toBe(0)
    expect(receivedTooLate([])).toBe(0)
  })
})

describe('the amount of a refund', () => {
  it('says in a sentence what makes it other than the price of the items', () => {
    expect(refundInWords({ amount: 1_099_00 })).toBe('₹1,099')
    expect(refundInWords({ amount: 1_099_00, fees: null, returnFee: 0 })).toBe('₹1,099')
    expect(refundInWords({ amount: 1_148_00, fees: 'the ₹49 cash on delivery fee' })).toBe('₹1,148, including the ₹49 cash on delivery fee,')
    expect(refundInWords({ amount: 999_00, returnFee: 100_00 })).toBe('₹999, after deducting the ₹100 return fee,')
    expect(refundInWords({ amount: 1_048_00, fees: 'the ₹49 cash on delivery fee', returnFee: 100_00 })).toBe('₹1,048, including the ₹49 cash on delivery fee and after deducting the ₹100 return fee,')
  })
})

describe('the order’s fees', () => {
  const charged = { delivery: 79_00, cod: 49_00 }
  it('are offered with a return until an earlier refund gave them back', () => {
    expect(feesLeft(charged, [])).toEqual(charged)
    const left = feesLeft(charged, [{ delivery: 0, cod: 49_00 }, { delivery: 0, cod: 0 }])
    expect(left).toEqual({ delivery: 79_00, cod: 0 })
    expect(returnFeesNote(left, 1)).toBe('We will also refund the ₹79 delivery charge once we have checked the item.')
    expect(returnFeesNote(feesLeft(charged, [charged]), 1)).toBeNull()
  })
  it('are offered with a refund only when all of them can be refunded beside it', () => {
    expect(feesBeside(charged, 1_199_00, 1_327_00)).toEqual(charged)
    expect(feesBeside(charged, 1_199_00, 1_326_99)).toEqual({ delivery: 0, cod: 0 })
  })
})
