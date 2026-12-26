/** What the shop promises about sending items back (src/lib/return-terms.ts), wherever it is stated, and what one return costs. */
import { describe, expect, it } from 'vitest'
import {
  courierChargeOf,
  courierChargePhrase,
  courierChargePolicy,
  courierChargeSentence,
  doesNotFitSentence,
  exceptClause,
  feeDeducted,
  itemChoices,
  itemReturns,
  itemReturnsNote,
  limitedItemsSentence,
  limitedOrderSentence,
  limitedReturnsIn,
  newSizesBy,
  noMoreReturns,
  promisedReturns,
  promisedWay,
  refundsInTurn,
  returnCostSentence,
  returnRefund,
  returnsAndExchangesPhrase,
  returnsClause,
  returnsLine,
  returnsPhrase,
  returnsSentence,
  returnTerms,
  sendingSentences,
} from '@/lib/return-terms'
import { startingSettings } from '@/lib/site/starting-settings'

const free = returnTerms(startingSettings.policies)
const paid = { ...free, fee: 99_00 }
const noExchanges = { ...free, exchanges: false }
/** The customer sends the parcel, and is repaid the courier up to ₹500 or not at all. */
const sent = { ...free, by: 'customer' as const }
const sentUnpaid = { ...sent, courierCap: 0 }
const none = { noReturns: true }
const exchange = { exchangeOnly: true }

describe('the promise', () => {
  it('starts as it always was: free, with exchanges', () => {
    expect(free).toEqual({ days: 15, fee: 0, exchanges: true, by: 'pickup', courierCap: 500_00 })
    expect(returnsPhrase(free)).toBe('free returns within 15 days')
    expect(returnsAndExchangesPhrase(free)).toBe('free returns and exchanges within 15 days')
    expect(returnCostSentence(free)).toBe('Both are free, with doorstep pickup.')
  })
  it('states the fee, and leaves exchanges out while they are off', () => {
    expect(returnsPhrase(paid)).toBe('returns within 15 days for a fee of ₹99')
    expect(returnsAndExchangesPhrase(paid)).toBe('returns within 15 days for a fee of ₹99, and free exchanges')
    expect(returnCostSentence(paid)).toBe('Exchanges are free, and a fee of ₹99 is deducted from the refund for a return. Both include doorstep pickup.')
    expect(returnsAndExchangesPhrase(noExchanges)).toBe('free returns within 15 days')
    expect(returnCostSentence(noExchanges)).toBe('Returns are free, with doorstep pickup.')
    expect(returnCostSentence({ ...paid, exchanges: false })).toBe('A fee of ₹99 is deducted from the refund for a return. Doorstep pickup is included.')
  })
  it('calls nothing free, and names no pickup, while the customer sends the parcel', () => {
    expect(returnsPhrase(sent)).toBe('returns within 15 days')
    expect(returnsSentence(sent)).toBe('Returns within 15 days.')
    expect(returnsAndExchangesPhrase(sent)).toBe('returns and exchanges within 15 days')
    expect(returnsAndExchangesPhrase({ ...sent, fee: 99_00 })).toBe('returns within 15 days for a fee of ₹99, and exchanges')
    expect(returnsClause(sent)).toBe('items can be returned within 15 days')
    expect(returnsClause(free)).toBe('returns are free within 15 days, with doorstep pickup')
    expect(returnsLine(sent, [{}])).toBe('Returns within 15 days')
    expect(returnsLine(sent, [exchange])).toBe('Exchanges within 15 days')
    const all = [sent, sentUnpaid].flatMap((terms) => [terms, { ...terms, fee: 99_00 }, { ...terms, exchanges: false }]).flatMap((terms) => [
      returnsSentence(terms),
      returnsAndExchangesPhrase(terms),
      returnsClause(terms),
      returnCostSentence(terms),
      doesNotFitSentence(terms, true),
      doesNotFitSentence(terms, false),
      returnsLine(terms, [{}]),
    ])
    for (const words of all) expect(words).not.toMatch(/free|pickup|collect/i)
  })
  it('says who pays the courier, and that a fault of ours costs nothing', () => {
    expect(returnCostSentence(sent)).toBe(
      'You will need to send the parcel to us by tracked courier, and we will reimburse the courier charge, up to ₹500. If the item is faulty, delivered late or not what you ordered, we will reimburse the courier charge in full.',
    )
    expect(returnCostSentence({ ...sentUnpaid, fee: 99_00 })).toBe(
      'You will need to send the parcel to us by tracked courier, at your own cost. A fee of ₹99 is deducted from the refund for a return. If the item is faulty, delivered late or not what you ordered, there is no fee, and we will reimburse the courier charge in full.',
    )
    expect(sendingSentences(free)).toBe('')
    expect(doesNotFitSentence(free, true)).toBe('If an item does not fit, request an exchange or a refund from your account and choose a date for doorstep pickup.')
    expect(doesNotFitSentence(free, false)).toBe('If an item does not fit, contact customer care to arrange an exchange or a refund, with doorstep pickup.')
    expect(doesNotFitSentence({ ...sent, exchanges: false }, true)).toMatch(/^If an item does not fit, request a return from your account\. You will need to send the parcel to us by tracked courier, and /)
  })
  it('names no pickup for an order without an address, sold at a stall', () => {
    const stall = { ...free, noAddress: true }
    expect(returnsSentence(stall)).toBe('Free returns within 15 days.')
    expect(returnCostSentence(stall)).toBe('Both are free.')
    expect(returnCostSentence({ ...stall, fee: 99_00 })).toBe('Exchanges are free, and a fee of ₹99 is deducted from the refund for a return.')
    expect(returnCostSentence({ ...stall, fee: 99_00, exchanges: false })).toBe('A fee of ₹99 is deducted from the refund for a return.')
  })
  it('is kept with an order as it was when placed', () => {
    const { policies } = startingSettings
    expect(promisedReturns(policies)).toEqual({ returnDays: 15, returnFee: 0, returnCourierCap: null })
    expect(promisedReturns({ ...policies, returnsBy: 'customer' })).toEqual({ returnDays: 15, returnFee: 0, returnCourierCap: 500_00 })
    // An order without an amount was promised the pickup, whatever the shop does now; ₹0 is an amount.
    expect(promisedWay(null, { ...policies, returnsBy: 'customer' } as typeof policies)).toEqual({ by: 'pickup', courierCap: 500_00 })
    expect(promisedWay(0, policies)).toEqual({ by: 'customer', courierCap: 0 })
  })
})

describe('an order of which nothing more can come back', () => {
  const order = { left: true, refused: false, newSizeBy: null, closesOn: new Date('2026-10-21T23:59:59.999+05:30') }
  const on = (day: string) => new Date(`${day}+05:30`)

  it('says so in place of the promise, from the end of the last day', () => {
    expect(noMoreReturns(order, on('2026-10-21T23:59:00'))).toBeNull()
    expect(noMoreReturns(order, on('2026-10-22T00:00:00'))).toBe('The return window closed on Wednesday 21 October. If an item has a manufacturing defect, please contact customer care.')
    expect(noMoreReturns(order, on('2027-01-05T10:00:00'))).toContain('closed on Wednesday 21 October 2026.')
  })

  it('speaks first of the items, once every one is back or in a return', () => {
    for (const day of ['2026-10-10T10:00:00', '2026-11-10T10:00:00']) {
      expect(noMoreReturns({ ...order, left: false }, on(day))).toBe('All items in this order have been returned or have a return in progress.')
      expect(noMoreReturns({ ...order, left: false, refused: true }, on(day))).toBe('A return has already been requested for every item in this order.')
    }
  })

  it('says until when a new size can be returned', () => {
    const exchanged = { ...order, left: false, newSizeBy: on('2026-10-14T12:00:00') }
    const all = 'All items in this order have been returned or have a return in progress.'
    expect(noMoreReturns(exchanged, on('2026-10-10T10:00:00'))).toBe(`${all} If the new size does not fit, please contact customer care by Wednesday 21 October, and we will arrange its return.`)
    expect(noMoreReturns(exchanged, on('2026-10-22T10:00:00'))).toBe(all)
    expect(noMoreReturns({ ...exchanged, left: true }, on('2026-10-10T10:00:00'))).toBeNull()
    // The last day itself counts; a new size that comes after it is not to be reported before it.
    expect(noMoreReturns({ ...exchanged, newSizeBy: on('2026-10-21T12:00:00') }, on('2026-10-20T10:00:00'))).toContain('by Wednesday 21 October')
    expect(noMoreReturns({ ...exchanged, newSizeBy: on('2026-10-22T12:00:00') }, on('2026-10-20T10:00:00'))).toBe(all)
  })

  it('knows when the customer has the new size: at the pickup, or a week after it was sent on its own', () => {
    const [pickup, after] = [
      { exchangeAt: 'pickup', pickupDate: '2026-10-14', sentOn: null },
      { exchangeAt: 'after', pickupDate: '2026-10-14', sentOn: '2026-10-16' },
    ] as const
    expect(newSizesBy([pickup])).toEqual(on('2026-10-14T12:00:00'))
    expect(newSizesBy([after])).toEqual(on('2026-10-23T12:00:00'))
    expect(newSizesBy([after, pickup])).toEqual(on('2026-10-23T12:00:00'))
    // One still to be sent has no day yet; one exchanged without a pickup is there.
    expect(newSizesBy([pickup, { ...after, sentOn: null }])).toBeNull()
    expect(newSizesBy([{ ...pickup, pickupDate: null }])!.getTime()).toBe(0)
    expect(newSizesBy([])).toBeNull()
  })
})

describe('the courier charge of a parcel the customer sends', () => {
  const { policies } = startingSettings
  const [own, ours] = [{ reason: 'Too big', ourFault: false }, { reason: 'Arrived damaged', ourFault: true }]
  it('is repaid up to the limit the order was placed with, and in full when the fault is ours', () => {
    expect(courierChargeOf(300_00, [own], policies)).toEqual({ cap: 300_00, fault: false })
    expect(courierChargeOf(0, [own, ours], policies)).toEqual({ cap: 0, fault: true })
    // An order promised a pickup whose customer sends the parcel after all: the limit in the settings.
    expect(courierChargeOf(null, [own], policies)).toEqual({ cap: 500_00, fault: false })
    // Found on receipt not to be as the customer said.
    expect(courierChargeOf(0, [{ ...ours, accepted: false }], policies)).toEqual({ cap: 0, fault: false })
    // Nor one that was not in the parcel.
    expect(courierChargeOf(0, [own, { ...ours, accepted: true, receivedQuantity: 0 }], policies)).toEqual({ cap: 0, fault: false })
  })
  it('is said in a sentence, in a few words and for every return', () => {
    const [upTo, unpaid, full] = [{ cap: 500_00, fault: false }, { cap: 0, fault: false }, { cap: 0, fault: true }]
    expect(courierChargeSentence(upTo, 'care@example.in')).toBe('Please email a photograph of the courier receipt to care@example.in, and we will reimburse the courier charge, up to ₹500.')
    expect(courierChargeSentence(full, 'care@example.in')).toBe('Please email a photograph of the courier receipt to care@example.in, and we will reimburse the courier charge in full.')
    expect(courierChargeSentence(unpaid, 'care@example.in')).toBe('The courier charge is payable by you.')
    expect([upTo, unpaid, full].map((charge) => courierChargePhrase(charge, 'the customer'))).toEqual(['reimbursed up to ₹500', 'payable by the customer', 'reimbursed in full'])
    expect(courierChargePolicy(500_00)).toBe(
      'Email us a photograph of the courier receipt, and we will reimburse the courier charge, up to ₹500, separately from your refund, to a UPI ID or bank account in your name. If the item is faulty, delivered late or not what you ordered, we will reimburse the courier charge in full.',
    )
    expect(courierChargePolicy(0)).toBe(
      'The courier charge is payable by you. If the item is faulty, delivered late or not what you ordered, email us a photograph of the courier receipt, and we will reimburse the courier charge in full, separately from your refund, to a UPI ID or bank account in your name.',
    )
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
    expect(limitedOrderSentence(both)).toBe('The items in this order can be returned or exchanged only as stated with each item in your order details.')
    expect(exceptClause(limitedReturnsIn([exchange, {}]))).toBe(', except on items marked as exchange only')
    expect(limitedItemsSentence(limitedReturnsIn([none, {}])!)).toBe('Items marked as not returnable in your order details are accepted for return only if they are faulty, delivered late or not what you ordered.')
  })
  it('never limits a return for a fault of ours', () => {
    for (const item of [{}, none, exchange]) expect(itemChoices(item, true, true)).toEqual({ refund: true, exchange: true })
    expect(itemChoices(none, false, true)).toEqual({ refund: false, exchange: false })
    expect(itemChoices(exchange, false, true)).toEqual({ refund: false, exchange: true })
    // Exchanges switched off since the order: the item bought for exchange only may be refunded.
    expect(itemChoices(exchange, false, false)).toEqual({ refund: true, exchange: false })
  })
})

describe('what a return refunds', () => {
  const [linen, oxford] = [{ paid: 1_199_00, refund: true, fault: false }, { paid: 999_00, refund: true, fault: false }]
  const PLENTY = 10_000_00
  it('is what was paid for its items less one fee, and none for our fault, an exchange or a free item', () => {
    expect(returnRefund([linen, oxford], 99_00, PLENTY)).toEqual({ amount: 2_099_00, fee: 99_00, limited: false })
    expect(returnRefund([linen, { ...oxford, refund: false }], 99_00, PLENTY)).toEqual({ amount: 1_100_00, fee: 99_00, limited: false })
    expect(returnRefund([linen, { ...oxford, fault: true }], 99_00, PLENTY)).toEqual({ amount: 2_198_00, fee: 0, limited: false })
    expect(returnRefund([{ ...linen, refund: false }], 99_00, PLENTY)).toEqual({ amount: 0, fee: 0, limited: false })
    expect(returnRefund([{ ...linen, paid: 0 }], 99_00, 0)).toEqual({ amount: 0, fee: 0, limited: false })
    expect(returnRefund([], 99_00, PLENTY)).toEqual({ amount: 0, fee: 0, limited: false })
    // Never below nothing.
    expect(returnRefund([{ ...linen, paid: 50_00 }], 99_00, PLENTY)).toEqual({ amount: 0, fee: 99_00, limited: false })
  })
  it('is never more than is left of what was received for the order, and then the fee is not what limits it', () => {
    expect(returnRefund([linen], 99_00, 1_100_00)).toEqual({ amount: 1_100_00, fee: 99_00, limited: false })
    expect(returnRefund([linen], 99_00, 1_099_00)).toEqual({ amount: 1_099_00, fee: 0, limited: true })
    expect(returnRefund([linen], 0, 0)).toEqual({ amount: 0, fee: 0, limited: true })
  })
  it('shares out what is left among the items refunded, the first coming first', () => {
    expect(refundsInTurn([linen, oxford], PLENTY)).toEqual([1_199_00, 999_00])
    expect(refundsInTurn([linen, oxford], 1_500_00)).toEqual([1_199_00, 301_00])
    expect(refundsInTurn([linen, oxford], 500_00)).toEqual([500_00, 0])
    // One that is exchanged says what it would refund, and leaves the rest to the other.
    expect(refundsInTurn([{ ...linen, refund: false }, oxford], 1_500_00)).toEqual([1_199_00, 999_00])
  })
})

describe('the fee of one return', () => {
  it('is what the refund was less by, however much of it staff gave back', () => {
    expect(feeDeducted(99_00, 799_00, 700_00)).toBe(99_00)
    expect(feeDeducted(99_00, 799_00, 799_00)).toBe(0)
    expect(feeDeducted(99_00, 799_00, 750_00)).toBe(49_00)
    // A refund lower still, for a reason staff wrote.
    expect(feeDeducted(99_00, 799_00, 500_00)).toBe(99_00)
    expect(feeDeducted(0, 799_00, 500_00)).toBe(0)
  })
  it('is all of it, or none, when staff rounded the amount to rupees', () => {
    // An item worth ₹1,438.02: ₹1,339.02 is due after the fee of ₹99.
    expect(feeDeducted(99_00, 1_438_02, 1_339_02)).toBe(99_00)
    expect(feeDeducted(99_00, 1_438_02, 1_339_00)).toBe(99_00)
    expect(feeDeducted(99_00, 1_438_02, 1_339_50)).toBe(99_00)
    expect(feeDeducted(99_00, 1_438_02, 1_438_00)).toBe(0)
    expect(feeDeducted(99_00, 1_438_98, 1_438_00)).toBe(0)
    // A rupee or more was meant.
    expect(feeDeducted(99_00, 1_438_00, 1_437_00)).toBe(1_00)
    expect(feeDeducted(99_00, 1_438_00, 1_340_00)).toBe(98_00)
  })
})
