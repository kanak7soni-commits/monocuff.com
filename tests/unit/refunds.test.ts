/** Payments that came too late (src/lib/refunds.ts): what an order's pages say will be refunded. */
import { describe, expect, it } from 'vitest'
import { receivedTooLate, REFUND_DUE } from '@/lib/refunds'

describe('a payment received after its order was given up', () => {
  it('is the amount to refund, and nothing while no money came', () => {
    const paid = { amount: 1_099_00, events: [{ type: 'created' }, { type: 'captured' }, { type: REFUND_DUE }] }
    expect(receivedTooLate([paid, { amount: 1_099_00, events: [{ type: 'created' }] }])).toBe(1_099_00)
    expect(receivedTooLate([{ amount: 1_099_00, events: [{ type: 'created' }, { type: 'captured' }] }])).toBe(0)
    expect(receivedTooLate([])).toBe(0)
  })
})
