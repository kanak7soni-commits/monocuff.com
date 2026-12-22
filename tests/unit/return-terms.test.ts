/** What the shop promises about sending items back (src/lib/return-terms.ts), wherever it is stated, and what one return costs. */
import { describe, expect, it } from 'vitest'
import {
  exceptClause,
  itemChoices,
  itemReturns,
  itemReturnsNote,
  limitedItemsSentence,
  limitedOrderSentence,
  limitedReturnsIn,
  returnCostSentence,
  returnFeeFor,
  returnsAndExchangesPhrase,
  returnsLine,
  returnsPhrase,
  returnTerms,
} from '@/lib/return-terms'
import { startingSettings } from '@/lib/site/starting-settings'

const free = returnTerms(startingSettings.policies)
const paid = { ...free, fee: 99_00 }
const noExchanges = { ...free, exchanges: false }
const none = { noReturns: true }
const exchange = { exchangeOnly: true }

describe('the promise', () => {
  it('starts as it always was: free, with exchanges', () => {
    expect(free).toEqual({ days: 15, fee: 0, exchanges: true })
    expect(returnsPhrase(free)).toBe('free returns within 15 days')
    expect(returnsAndExchangesPhrase(free)).toBe('free returns and exchanges within 15 days')
    expect(returnCostSentence(free)).toBe('Both are free, with doorstep pickup.')
  })
  it('states the fee, and leaves exchanges out while they are off', () => {
    expect(returnsPhrase(paid)).toBe('returns within 15 days for a fee of ₹99')
    expect(returnsAndExchangesPhrase(paid)).toBe('returns within 15 days for a fee of ₹99, and free exchanges')
    expect(returnCostSentence(paid)).toBe('Exchanges are free, and a fee of ₹99 is taken from the refund for a return. Both include doorstep pickup.')
    expect(returnsAndExchangesPhrase(noExchanges)).toBe('free returns within 15 days')
    expect(returnCostSentence(noExchanges)).toBe('Returns are free, with doorstep pickup.')
    expect(returnCostSentence({ ...paid, exchanges: false })).toBe('A fee of ₹99 is taken from the refund for a return, which includes doorstep pickup.')
  })
})

describe('items sold on other terms', () => {
  const policies = startingSettings.policies
  it('takes the stricter of the item’s own choice and the one for Sale items', () => {
    expect(itemReturns({ details: {}, onSale: true }, policies)).toEqual({})
    expect(itemReturns({ details: exchange, onSale: false }, policies)).toEqual(exchange)
    expect(itemReturns({ details: exchange, onSale: true }, { ...policies, saleReturns: 'none' })).toEqual(none)
    expect(itemReturns({ details: {}, onSale: true }, { ...policies, saleReturns: 'exchange' })).toEqual(exchange)
    expect(itemReturns({ details: {}, onSale: false }, { ...policies, saleReturns: 'none' })).toEqual({})
    // For exchange only, while the shop offers no exchanges.
    expect(itemReturns({ details: exchange, onSale: false }, { ...policies, exchangesOn: false })).toEqual(none)
  })
  it('says so under the item, and in the bag’s line on returns', () => {
    expect(itemReturnsNote({})).toBeNull()
    expect(itemReturnsNote(exchange)).toBe('Exchange only, unless faulty, delivered late or not what you ordered.')
    expect(returnsLine(free, [{}])).toBe('Free returns within 15 days, with doorstep pickup')
    expect(returnsLine(free, [none, {}])).toBe('Free returns within 15 days, with doorstep pickup, except where stated')
    expect(returnsLine(free, [none])).toBe('Returns are accepted if an item is faulty, delivered late or not what you ordered')
    expect(returnsLine(free, [exchange])).toBe('Free exchanges within 15 days, with doorstep pickup')
    expect(returnsLine(paid, [{}])).toBe('Returns within 15 days for a fee of ₹99, with doorstep pickup')
  })
  it('sums an order up', () => {
    expect(limitedReturnsIn([{}])).toBeUndefined()
    expect(limitedReturnsIn([])).toBeUndefined()
    expect(limitedReturnsIn([none, {}])).toEqual({ all: false, none: true, exchange: false })
    const both = limitedReturnsIn([none, exchange])!
    expect(both).toEqual({ all: true, none: true, exchange: true })
    expect(limitedOrderSentence(both)).toBe('The items in this order can be returned or exchanged only as stated with each item.')
    expect(exceptClause(limitedReturnsIn([exchange, {}]))).toBe(', except on items marked as exchange only')
    expect(limitedItemsSentence(limitedReturnsIn([none, {}])!)).toBe('Items marked as not returnable can be returned only if they are faulty, delivered late or not what you ordered.')
  })
  it('never limits a return for a fault of ours', () => {
    for (const item of [{}, none, exchange]) expect(itemChoices(item, true, true)).toEqual({ refund: true, exchange: true })
    expect(itemChoices(none, false, true)).toEqual({ refund: false, exchange: false })
    expect(itemChoices(exchange, false, true)).toEqual({ refund: false, exchange: true })
    // Exchanges switched off since the order: the item bought for exchange only may be refunded.
    expect(itemChoices(exchange, false, false)).toEqual({ refund: true, exchange: false })
  })
})

describe('the fee of one return', () => {
  it('is taken once from a refund, and never for our fault or an exchange', () => {
    expect(returnFeeFor(99_00, [{ refund: true, fault: false }, { refund: true, fault: false }])).toBe(99_00)
    expect(returnFeeFor(99_00, [{ refund: false, fault: false }])).toBe(0)
    expect(returnFeeFor(99_00, [{ refund: true, fault: false }, { refund: true, fault: true }])).toBe(0)
    expect(returnFeeFor(99_00, [])).toBe(0)
  })
})
