/** What a customer reads of an order's money (src/lib/order-payment.ts): what was really paid, and each refund. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cancelWithCare, onlineCancellation } from '@/lib/cancel-online'
import { cancelledRefund, orderMoney } from '@/lib/order-payment'
import { REFUND_DUE } from '@/lib/refunds'
import { startingSettings } from '@/lib/site/starting-settings'

const WINDOWS = { fastRefundWindow: '3 working days', refundWindow: '5 to 7 working days' }
const upi = { id: 'a', amount: 1_925_00, method: 'upi' as const, status: 'captured', cardLast4: null, upiId: 'ananyarao@okicici', events: [{ type: 'created' }, { type: 'captured' }] }
const card = { id: 'b', amount: 1_925_00, method: 'card' as const, status: 'cancelled', cardLast4: '4417', upiId: null, events: [{ type: 'created' }, { type: 'captured' }, { type: REFUND_DUE }] }
const refund = { paymentId: 'a', amount: 641_67, method: 'original' as const, payee: null, reason: 'items_cancelled', status: 'pending' as const, processedAt: null, returnNumber: null }
const paidOn = { status: 'processed' as const, processedAt: new Date('2026-10-27T11:00:00+05:30') }

describe('an order’s money, as its customer reads it', () => {
  beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-10-28T09:00:00+05:30'), toFake: ['Date'] }))
  afterEach(() => void vi.useRealTimers())

  it('is what the payment took, with the refund of a cancelled item to come and then made', () => {
    const due = orderMoney({ paymentMethod: 'upi', payments: [upi], refunds: [refund] }, WINDOWS)
    expect(due).toMatchObject({ paid: 1_925_00, late: 0, refundedInFull: false })
    expect(due.notes).toEqual(['We will refund ₹641.67 to the UPI account you paid from (ananyarao@okicici) within 3 working days, for the cancelled part of your order.'])
    expect(orderMoney({ paymentMethod: 'upi', payments: [upi], refunds: [{ ...refund, ...paidOn }] }, WINDOWS).notes).toEqual([
      '₹641.67 refunded to the UPI account you paid from (ananyarao@okicici) on 27 October, for the cancelled part of your order.',
    ])
    // Read in another year, the day has its own.
    vi.setSystemTime(new Date('2027-01-02T09:00:00+05:30'))
    expect(orderMoney({ paymentMethod: 'upi', payments: [upi], refunds: [{ ...refund, ...paidOn }] }, WINDOWS).notes[0]).toContain('on 27 October 2026, for')
  })

  it('names a return by its number and where the money went, and keeps the office’s other reasons to itself', () => {
    const cash = { ...upi, method: 'cod' as const, upiId: null }
    const refunds = [
      { ...refund, ...paidOn, reason: 'returned', returnNumber: 'RT-0121', method: 'bank' as const, payee: { kind: 'bank' as const, accountName: 'Ananya Rao', accountNumber: '50100123459012', ifsc: 'HDFC0000123' } },
      { ...refund, ...paidOn, amount: 100_00, reason: 'goodwill', method: 'upi' as const, payee: { kind: 'upi' as const, upiId: 'ananya@okaxis' } },
    ]
    expect(orderMoney({ paymentMethod: 'cod', payments: [cash], refunds }, WINDOWS).notes).toEqual([
      '₹641.67 refunded to your bank account ending 9012 on 27 October, for return RT-0121.',
      '₹100 refunded to UPI ID an••••@okaxis on 27 October.',
    ])
  })

  it('says of an order paid in cash that its refund is paid in cash', () => {
    const cash = { ...upi, method: 'cash' as const, upiId: null }
    const back = { ...refund, amount: cash.amount, reason: 'cancelled' }
    const read = (refunds: Parameters<typeof orderMoney>[0]['refunds'], payments: Parameters<typeof orderMoney>[0]['payments'] = [cash]) => {
      const order = { paymentMethod: 'cash' as const, payments, refunds }
      const money = orderMoney(order, WINDOWS)
      return [cancelledRefund(order, money, WINDOWS), ...money.notes]
    }
    expect(read([back])).toEqual(['Your payment will be refunded in cash within 5 to 7 working days.', 'We will refund ₹1,925 in cash within 5 to 7 working days.'])
    expect(read([{ ...back, ...paidOn }])).toEqual(['Your payment has been refunded in full.', '₹1,925 refunded in cash on 27 October.'])
    // With a card payment refunded as well, each part goes back the way it was paid.
    expect(read([back], [cash, card])[0]).toBe('Your payment will be refunded to your original payment method within 5 to 7 working days.')
  })

  it('counts a payment that came too late apart, owed until its refund is recorded', () => {
    const back = { ...refund, paymentId: 'b', amount: 1_925_00, reason: 'refund_due' }
    expect(orderMoney({ paymentMethod: 'upi', payments: [card], refunds: [] }, WINDOWS)).toMatchObject({ paid: 0, late: 1_925_00, lateOwed: true, refundedInFull: false })
    expect(orderMoney({ paymentMethod: 'upi', payments: [card], refunds: [back] }, WINDOWS)).toMatchObject({ late: 1_925_00, lateOwed: false, refundedInFull: false })
    expect(orderMoney({ paymentMethod: 'upi', payments: [card], refunds: [{ ...back, ...paidOn }] }, WINDOWS)).toMatchObject({ lateOwed: false, refundedInFull: true })
  })

  it('names what was received on top of the order’s own payment, which is kept', () => {
    const back = { ...refund, paymentId: 'b', amount: 1_925_00, reason: 'refund_due' }
    const twice = orderMoney({ paymentMethod: 'upi', payments: [card, upi], refunds: [{ ...back, ...paidOn }] }, WINDOWS)
    expect(twice).toMatchObject({ paid: 1_925_00, late: 1_925_00, refundedInFull: false })
    expect(twice.notes).toEqual(['We also received ₹1,925 for this order.', '₹1,925 refunded to your card ending 4417 on 27 October.'])
    // To pay in cash on delivery, with a payment begun before that arriving late.
    expect(orderMoney({ paymentMethod: 'cod', payments: [card], refunds: [] }, WINDOWS).notes).toEqual(['We also received ₹1,925 for this order, which will be refunded in full.'])
  })

  it('a cancelled order says its payment will be refunded until all of it has been', () => {
    const rest = { ...refund, reason: 'cancelled', amount: 1_283_33 }
    const first = { ...refund, ...paidOn }
    const says = (order: Parameters<typeof orderMoney>[0] & { placedAt?: Date | null }) => cancelledRefund(order, orderMoney(order, WINDOWS), WINDOWS)
    expect(says({ paymentMethod: 'upi', payments: [upi], refunds: [first, rest] })).toBe('Your payment will be refunded to your original payment method within 3 working days.')
    expect(says({ paymentMethod: 'upi', payments: [{ ...card, status: 'captured', events: [] }], refunds: [] })).toContain('within 5 to 7 working days.')
    // A card payment refunded to a UPI ID, and an order with nothing to say how it was paid.
    expect(says({ paymentMethod: 'card', payments: [{ ...card, status: 'captured', events: [] }], refunds: [{ ...refund, paymentId: 'b', amount: card.amount, method: 'upi', payee: { kind: 'upi', upiId: 'ananya@okaxis' } }] })).toContain('within 3 working days.')
    expect(says({ paymentMethod: null, payments: [], refunds: [] })).toBe('Any payment made will be refunded to your original payment method within 3 working days for UPI and within 5 to 7 working days for cards and net banking.')
    expect(says({ paymentMethod: 'upi', payments: [upi], refunds: [first, { ...rest, ...paidOn }] })).toBe('Your payment has been refunded in full.')
    expect(says({ paymentMethod: 'upi', payments: [], refunds: [] })).toContain('Any payment made will be refunded')
    // Nothing is taken for an order to pay on delivery, or for one of ₹0, unless a payment begun before that arrived.
    expect(says({ paymentMethod: 'cod', payments: [], refunds: [] })).toBe('You have not been charged.')
    expect(says({ paymentMethod: 'cod', payments: [card], refunds: [] })).toContain('Your payment will be refunded')
    const free = { paymentMethod: null, total: 0 }
    expect(cancelledRefund(free, orderMoney({ ...free, payments: [], refunds: [] }, WINDOWS), WINDOWS)).toBe('You have not been charged.')
    expect(cancelledRefund(free, orderMoney({ ...free, payments: [card], refunds: [] }, WINDOWS), WINDOWS)).toContain('Your payment will be refunded')
    // Nor for one given up before it was paid for, though a bank can still show it.
    const never = { paymentMethod: 'upi' as const, placedAt: null, refunds: [] }
    expect(says({ ...never, payments: [] })).toBe('You have not been charged. If your bank shows a deduction, it will be reversed within 5 to 7 working days.')
    expect(says({ ...never, payments: [card] })).toContain('Your payment will be refunded')
  })

  it('before they cancel it themselves, is what is left to refund', () => {
    const policies = { ...startingSettings.policies, customerCancelOn: true }
    /** On the order's own page, and in Track an order, which names no amount. */
    const says = (paymentMethod: 'upi' | 'cod' | null, payments: Parameters<typeof orderMoney>[0]['payments'], refunds: Parameters<typeof orderMoney>[0]['refunds'] = []) => {
      const [order, money] = [{ status: 'confirmed' as const, source: 'shop' as const, paymentMethod }, orderMoney({ paymentMethod, payments, refunds }, WINDOWS)]
      return [onlineCancellation(order, policies, money), onlineCancellation(order, policies, money, { amounts: false })]
    }
    const both = (words: string) => [words, words]
    expect(says('upi', [upi])).toEqual(both('We will refund the full amount you paid within 3 working days.'))
    expect(says('upi', [upi], [refund])).toEqual(both('We will refund the full amount you paid within 3 working days.'))
    expect(says('upi', [upi], [{ ...refund, ...paidOn }])).toEqual(['We will refund the remaining ₹1,283.33 of your payment within 3 working days.', 'We will refund the remaining amount of your payment within 3 working days.'])
    expect(says('upi', [upi], [{ ...refund, ...paidOn, amount: upi.amount, reason: 'other' }])).toEqual(both('Your payment has already been refunded in full.'))
    expect(says('cod', [])).toEqual(both('You have not been charged.'))
    // Cash on delivery, with a payment begun before that arriving late.
    expect(says('cod', [card])).toEqual(both('We will refund the full amount you paid within 5 to 7 working days.'))
    // An order of ₹0, which staff took with a discount that covers all of it.
    expect(says(null, [])).toEqual(both('You have not been charged.'))
  })

  it('is not read by the step itself, which asks only whether the order can still be cancelled', () => {
    const policies = { ...startingSettings.policies, customerCancelOn: true }
    for (const paymentMethod of ['upi', 'card', 'cod', null] as const) {
      expect(onlineCancellation({ status: 'confirmed', source: 'shop', paymentMethod }, policies)).not.toBeNull()
      for (const status of ['pending_payment', 'packed', 'shipped', 'delivered', 'cancelled'] as const) expect(onlineCancellation({ status, source: 'shop', paymentMethod }, policies), status).toBeNull()
      expect(onlineCancellation({ status: 'confirmed', source: 'replacement', paymentMethod }, policies)).toBeNull()
      expect(onlineCancellation({ status: 'confirmed', source: 'shop', paymentMethod }, { ...policies, customerCancelOn: false })).toBeNull()
    }
  })

  it('without a button to cancel it, an order says how it is changed or cancelled until it is dispatched', () => {
    const CARE = 'To change or cancel this order, please contact customer care before it is dispatched. Cancellation is free of charge.'
    const says = (status: Parameters<typeof cancelWithCare>[0]['status'], customerCancelOn = false, source: 'shop' | 'replacement' = 'shop') => {
      const order = { status, source, paymentMethod: 'cod' as const }
      return cancelWithCare(order, onlineCancellation(order, { ...startingSettings.policies, customerCancelOn }))
    }
    expect(says('confirmed')).toBe(CARE)
    expect(says('packed')).toBe(CARE)
    // Where customers cancel online, the button is there until the order is packed.
    expect(says('confirmed', true)).toBeNull()
    expect(says('packed', true)).toBe(CARE)
    for (const status of ['pending_payment', 'shipped', 'out_for_delivery', 'delivered', 'cancelled'] as const) expect(says(status), status).toBeNull()
    expect(says('confirmed', false, 'replacement')).toBeNull()
    // Packed again because its parcel came back: it was dispatched, and the page says what happens to it.
    const back = { status: 'packed', source: 'shop', parcel: 'back' } as const
    expect(cancelWithCare(back, null)).toBeNull()
    expect(cancelWithCare({ ...back, parcel: null }, null)).toBe(CARE)
  })
})
