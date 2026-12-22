/** What the shop says of items sold as not returnable (src/lib/refunds.ts), wherever a bag or an order is shown. */
import { describe, expect, it } from 'vitest'
import { noReturnsIn, receivedTooLate, REFUND_DUE, returnsLine } from '@/lib/refunds'

describe('items that cannot be returned', () => {
  const yes = { noReturns: true }
  it('are all, some or none of a bag', () => {
    expect(noReturnsIn([yes, yes])).toBe('all')
    expect(noReturnsIn([yes, {}])).toBe('some')
    expect(noReturnsIn([{}])).toBeUndefined()
    expect(noReturnsIn([])).toBeUndefined()
  })
  it('change the bag’s line on returns', () => {
    expect(returnsLine(15, [{}])).toBe('Free returns within 15 days, with doorstep pickup')
    expect(returnsLine(15, [yes, {}])).toBe('Free returns within 15 days, with doorstep pickup, except where stated')
    expect(returnsLine(15, [yes])).toBe('Returns are accepted if an item is faulty or not what you ordered')
  })
})

describe('a payment received after its order was given up', () => {
  it('is the amount to refund, and nothing while no money came', () => {
    const paid = { amount: 1_099_00, events: [{ type: 'created' }, { type: 'captured' }, { type: REFUND_DUE }] }
    expect(receivedTooLate([paid, { amount: 1_099_00, events: [{ type: 'created' }] }])).toBe(1_099_00)
    expect(receivedTooLate([{ amount: 1_099_00, events: [{ type: 'created' }, { type: 'captured' }] }])).toBe(0)
    expect(receivedTooLate([])).toBe(0)
  })
})
