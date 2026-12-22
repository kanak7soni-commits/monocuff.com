/** What the shop says of items sold as not returnable (src/lib/refunds.ts), wherever a bag or an order is shown. */
import { describe, expect, it } from 'vitest'
import { noReturnsIn, returnsLine } from '@/lib/refunds'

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
