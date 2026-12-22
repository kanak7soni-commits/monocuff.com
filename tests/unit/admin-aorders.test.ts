import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { recipientLabel, templateLabel } from '@/lib/admin-messages'
import {
  carriers,
  auditDetail,
  canCancelOrder,
  canCancelReturn,
  canMarkDelivered,
  daysBetween,
  inSentence,
  isAwb,
  isReturnNumber,
  istDateTime,
  istDateTimeValue,
  istDateValue,
  istDayStart,
  likePattern,
  nextOrderStep,
  nextReturnStep,
  normaliseAwb,
  orderNumberFromSearch,
  orderStands,
  refundBackTo,
  refundReasonLabel,
  refundReasonsFor,
  returnNumberFromSearch,
  returnStands,
} from '@/lib/admin-orders'
import { STARTING_RULES } from '@/lib/shop-rules'
import { startingSettings } from '@/lib/site/starting-settings'
import { addWorkingDays } from '@/lib/working-days'
import {
  FAULT_REASONS,
  feesToRefundByHand,
  isFaultReason,
  maskAccount,
  RETURN_REASONS,
  returnFeesNote,
  parseRupees,
  refundDestination,
  refundExpectedBy,
  refundRouteForStaff,
  refundSpeed,
  refundSummary,
  rupeesInput,
  windowDays,
} from '@/lib/refunds'
import { formatWeekdayDate } from '@/lib/dates'

vi.mock('@/app/actions/returns', () => ({ requestReturnAction: vi.fn(async () => ({ ok: false, message: '' })) }))

describe('the order of an order’s steps', () => {
  it('says where an order or a return stands in a sentence, never as a chip’s label', () => {
    const order = (status: Parameters<typeof orderStands>[0]) => `Order SF-0421 ${orderStands(status)}, so it cannot be packed.`
    expect(order('delivered')).toBe('Order SF-0421 has been delivered, so it cannot be packed.')
    expect(order('shipped')).toBe('Order SF-0421 has been dispatched, so it cannot be packed.')
    expect(order('pending_payment')).toBe('Order SF-0421 is awaiting payment, so it cannot be packed.')
    expect(orderStands('confirmed')).toBe('has not been packed yet')
    expect(orderStands('packed')).toBe('has not been dispatched yet')
    expect(`Return RT-0121 ${returnStands('picked_up')}, so it can no longer be cancelled.`).toBe('Return RT-0121 has been picked up, so it can no longer be cancelled.')
    expect(returnStands('requested')).toBe('has not been picked up yet')
  })

  it('offers the next step by status, and cancelling only before the courier has it', () => {
    expect(nextOrderStep('confirmed')).toBe('pack')
    expect(nextOrderStep('packed')).toBe('ship')
    expect(nextOrderStep('shipped')).toBe('track')
    expect(nextOrderStep('out_for_delivery')).toBe('deliver')
    expect(nextOrderStep('delivered')).toBeNull()
    expect(nextOrderStep('cancelled')).toBeNull()
    expect(nextOrderStep('pending_payment')).toBeNull()
    expect(['confirmed', 'packed', 'shipped', 'delivered'].map((s) => canCancelOrder(s as never))).toEqual([true, true, false, false])
    expect(['packed', 'shipped', 'out_for_delivery', 'delivered'].map((s) => canMarkDelivered(s as never))).toEqual([false, true, true, false])
  })

  it('takes a return from pickup to refund, or to exchanged when nothing is refunded', () => {
    expect(nextReturnStep('pickup_scheduled', 14_500_00)).toBe('pick_up')
    expect(nextReturnStep('picked_up', 14_500_00)).toBe('receive')
    expect(nextReturnStep('received', 14_500_00)).toBe('refund')
    expect(nextReturnStep('received', 0)).toBe('exchange')
    expect(nextReturnStep('refunded', 14_500_00)).toBeNull()
    expect(canCancelReturn('pickup_scheduled')).toBe(true)
    expect(canCancelReturn('picked_up')).toBe(false)
  })

  it('offers the couriers that are on, the usual one first, and the shop’s own delivery', () => {
    const couriers = startingSettings.delivery.couriers
    expect(carriers(couriers)).toEqual(['Delhivery', 'Blue Dart', 'DTDC', 'India Post', 'Own delivery'])
    expect(carriers([{ name: 'Shree Maruti', trackingUrl: '', on: true }, { ...couriers[0]!, on: false }])).toEqual(['Shree Maruti', 'Own delivery'])
  })
})

describe('what staff type', () => {
  it('reads an AWB however it is typed', () => {
    expect(normaliseAwb(' 7731 2045-881 ')).toBe('77312045881')
    expect(isAwb('77312045881')).toBe(true)
    expect(isAwb('1234')).toBe(false)
    expect(isAwb('7731 2045')).toBe(false)
  })

  it('reads times and days typed in India Standard Time', () => {
    expect(istDateTime('2026-10-29T14:15')?.toISOString()).toBe('2026-10-29T08:45:00.000Z')
    expect(istDateTime('29/10/2026')).toBeNull()
    expect(istDateTimeValue(new Date('2026-10-29T08:45:00Z'))).toBe('2026-10-29T14:15')
    expect(istDateValue(new Date('2026-10-29T20:00:00Z'))).toBe('2026-10-30')
    expect(istDayStart('2026-10-30')?.toISOString()).toBe('2026-10-29T18:30:00.000Z')
    expect(istDayStart('2026-02-30')).toBeNull()
    expect(daysBetween('2026-10-29', '2026-11-02')).toBe(4)
    expect(daysBetween('2026-10-29', '2026-10-28')).toBe(-1)
  })

  it('reads order and return numbers from a search', () => {
    expect(orderNumberFromSearch('sf 421')).toBe('SF-0421')
    expect(orderNumberFromSearch('SF-0421')).toBe('SF-0421')
    expect(orderNumberFromSearch('421')).toBe('SF-0421')
    expect(orderNumberFromSearch('ananya')).toBeNull()
    expect(returnNumberFromSearch('rt120')).toBe('RT-0120')
    expect(isReturnNumber('RT-0120')).toBe(true)
    expect(isReturnNumber('RT-12')).toBe(false)
    expect(likePattern('50%_off\\')).toBe('%50\\%\\_off\\\\%')
  })

  it('reads rupees, with commas and the sign, and nothing else', () => {
    expect(parseRupees('68,500')).toBe(68_500_00)
    expect(parseRupees('₹1,48,000')).toBe(1_48_000_00)
    expect(parseRupees('750.5')).toBe(750_50)
    expect(parseRupees('-5')).toBeNull()
    expect(parseRupees('12.345')).toBeNull()
    expect(parseRupees('a lot')).toBeNull()
    expect(rupeesInput(68_500_00)).toBe('68500')
    expect(rupeesInput(750_50)).toBe('750.50')
  })
})

describe('refunds', () => {
  const card = { id: 'p1', amount: 68_500_00, method: 'card' as const, taken: true, refundDue: false }

  it('never leaves more to refund than was paid less what has been refunded', () => {
    const none = refundSummary([card], [])
    expect(none).toMatchObject({ paid: 68_500_00, refunded: 0, refundable: 68_500_00, paymentStatus: 'paid' })
    const partly = refundSummary([card], [{ paymentId: 'p1', amount: 12_800_00, status: 'processed' }])
    expect(partly).toMatchObject({ refundable: 55_700_00, processed: 12_800_00, pending: 0, paymentStatus: 'partially_refunded' })
    const waiting = refundSummary([card], [{ paymentId: 'p1', amount: 68_500_00, status: 'pending' }])
    expect(waiting).toMatchObject({ refundable: 0, pending: 68_500_00, paymentStatus: 'paid' })
    const over = refundSummary([card], [{ paymentId: 'p1', amount: 70_000_00, status: 'processed' }])
    expect(over.refundable).toBe(0)
    expect(over.paymentStatus).toBe('refunded')
  })

  it('counts a payment taken after the order closed as owed back, apart from the order’s own', () => {
    const late = { id: 'p2', amount: 8_900_00, method: 'upi' as const, taken: true, refundDue: true }
    const failed = { id: 'p3', amount: 8_900_00, method: 'card' as const, taken: false, refundDue: false }
    const summary = refundSummary([failed, late], [])
    expect(summary).toMatchObject({ paid: 8_900_00, due: 8_900_00, refundable: 8_900_00, paymentStatus: null })
    expect(refundSummary([failed, late], [{ paymentId: 'p2', amount: 8_900_00, status: 'processed' }]).due).toBe(0)
  })

  it('says when a refund arrives: UPI fast, cards and banks slower, working days only', () => {
    expect(refundSpeed('original', 'upi')).toBe('fast')
    expect(refundSpeed('original', 'card')).toBe('slow')
    expect(refundSpeed('upi', 'cod')).toBe('fast')
    expect(refundSpeed('bank', 'cod')).toBe('slow')
    expect(windowDays('5 to 7 working days')).toBe(7)
    expect(windowDays('3 working days')).toBe(3)
    // Friday 30 October plus three working days skips Sunday 1 November.
    expect(formatWeekdayDate(addWorkingDays(new Date('2026-10-30T06:30:00Z'), 3, 'shop', STARTING_RULES))).toBe('Tuesday 3 November')
    expect(formatWeekdayDate(refundExpectedBy(new Date('2026-10-30T06:30:00Z'), 'slow', { refundWindow: '5 to 7 working days', fastRefundWindow: '3 working days' }, STARTING_RULES))).toBe('Saturday 7 November')
  })

  it('names where the money goes, for the customer and for staff, never showing a whole account number', () => {
    expect(refundDestination({ method: 'original', paidBy: 'card', cardLast4: '4417' })).toBe('your card ending 4417')
    expect(refundDestination({ method: 'original', paidBy: 'upi', upiId: 'ananya@okicici' })).toBe('the UPI account you paid from (ananya@okicici)')
    expect(refundDestination({ method: 'upi', paidBy: 'cod', payee: { kind: 'upi', upiId: 'meera@okaxis' } })).toBe('UPI ID meera@okaxis')
    const bank = { kind: 'bank' as const, accountName: 'Meera Iyer', accountNumber: '123456789012', ifsc: 'HDFC0000123' }
    expect(refundDestination({ method: 'bank', paidBy: 'cod', payee: bank })).toBe('your bank account ending 9012')
    expect(refundRouteForStaff('bank', bank)).toBe('Bank account •••• 9012, HDFC0000123')
    expect(maskAccount('1234 5678 9012')).toBe('•••• 9012')
    expect(refundBackTo({ method: 'card', cardLast4: '1111' })).toBe('the card ending 1111')
    expect(refundBackTo({ method: 'cod' })).toBe('a UPI ID or bank account in the customer’s name')
    expect(refundReasonLabel('returned')).toBe('Items returned')
    expect(refundReasonLabel('something new')).toBe('Other reason')
  })
})

describe('why a refund is given', () => {
  it('offers late express delivery only for an order sent by express, and a cancellation only once it is cancelled', () => {
    // Express is off to start with (STITCHFORD.md §5), yet every order once offered "Late express delivery".
    const offered = (status: string, deliveryMethod: string) => refundReasonsFor({ status, deliveryMethod }).map((r) => r.value)
    expect(offered('delivered', 'standard')).toEqual(['goodwill', 'faulty', 'wrong_item', 'duplicate_payment', 'other'])
    expect(offered('delivered', 'express')).toEqual(['goodwill', 'late_express', 'faulty', 'wrong_item', 'duplicate_payment', 'other'])
    expect(offered('cancelled', 'standard')).toEqual(['goodwill', 'faulty', 'wrong_item', 'duplicate_payment', 'cancelled', 'other'])
  })
})

describe('a return and the order’s fees', () => {
  // The return page once said the fees were never refunded on a return, while the help page and the
  // terms promised them back for a faulty item or the wrong one (STITCHFORD.md §5).
  const both = { delivery: 79_00, cod: 49_00 }

  it('puts the fault with us for damaged, wrong and misdescribed items only, among the reasons offered', () => {
    expect([...FAULT_REASONS]).toEqual(['Not as described', 'Arrived damaged', 'Wrong item sent'])
    for (const reason of FAULT_REASONS) expect(RETURN_REASONS).toContain(reason)
    expect(RETURN_REASONS.filter((r) => !isFaultReason(r))).toEqual(['Too big', 'Too small', 'Changed my mind'])
    expect(isFaultReason('')).toBe(false)
    expect(isFaultReason(null)).toBe(false)
  })

  it('tells the customer the fees stay paid unless the fault is ours, and that they come back when it is', () => {
    expect(returnFeesNote(both, [])).toBe('The ₹79 delivery charge and the ₹49 cash on delivery fee are not refunded on a return, unless an item is damaged, faulty, not as described or not what you ordered.')
    expect(returnFeesNote(both, ['Too big', 'Changed my mind'])).toBe(returnFeesNote(both, []))
    expect(returnFeesNote({ delivery: 79_00, cod: 0 }, ['Too small'])).toBe('The ₹79 delivery charge is not refunded on a return, unless an item is damaged, faulty, not as described or not what you ordered.')
    expect(returnFeesNote({ delivery: 0, cod: 49_00 }, [''])).toBe('The ₹49 cash on delivery fee is not refunded on a return, unless an item is damaged, faulty, not as described or not what you ordered.')
    expect(returnFeesNote(both, ['Too big', 'Arrived damaged'])).toBe('We will also refund the ₹79 delivery charge and the ₹49 cash on delivery fee once we have checked the item.')
    expect(returnFeesNote({ delivery: 79_00, cod: 0 }, ['Wrong item sent', 'Not as described'])).toBe('We will also refund the ₹79 delivery charge once we have checked the items.')
    // An order that paid no fees has nothing to say.
    expect(returnFeesNote({ delivery: 0, cod: 0 }, ['Arrived damaged'])).toBeNull()
  })

  it('asks staff to refund the fees by hand only for an item refunded because the fault is ours', () => {
    expect(feesToRefundByHand(both, [{ reason: 'Arrived damaged', exchange: false }, { reason: 'Arrived damaged', exchange: false }, { reason: 'Wrong item sent', exchange: false }])).toEqual({
      amount: 128_00,
      words: 'the ₹79 delivery charge and the ₹49 cash on delivery fee',
      reasons: ['Arrived damaged', 'Wrong item sent'],
    })
    // An exchange sends a replacement instead; a change of mind keeps the fees paid.
    expect(feesToRefundByHand(both, [{ reason: 'Arrived damaged', exchange: true }, { reason: 'Changed my mind', exchange: false }])).toBeNull()
    expect(feesToRefundByHand({ delivery: 0, cod: 0 }, [{ reason: 'Arrived damaged', exchange: false }])).toBeNull()
  })

  it('shows the customer the note for the reasons chosen on the return page', async () => {
    const { ReturnRequest } = await import('@/app/(shop)/account/orders/[number]/return/ReturnRequest')
    const line = {
      orderLineId: 1,
      name: 'The Cuban Collar Shirt',
      shortName: 'Cuban Collar Shirt',
      fabricLine: 'Cotton poplin',
      colourName: 'Ecru',
      size: 'L',
      sizeLabel: 'Size L',
      paid: 699_00,
      refunds: [699_00],
      available: 1,
      ordered: 1,
      image: { src: '/images/products/placeholders/shirt.svg', alt: 'An ecru shirt with a Cuban collar', swatch: false },
      sizeOrder: ['L'],
      exchangeSizes: [],
      exchangeNote: null,
      note: null,
    }
    const html = renderToStaticMarkup(
      h(ReturnRequest, {
        orderNumber: 'SF-0420',
        lines: [line],
        reasons: [...RETURN_REASONS],
        pickupDates: [{ value: '2026-12-14', label: 'Monday 14 December' }],
        address: { fullName: 'Meera Iyer', lines: ['22 Hill Road'], landmark: null, mobile: '99002 10001' },
        refund: { destination: 'your card ending 1111', detail: 'Card ending 1111.', timing: 'within 5 to 7 working days of the item reaching us' },
        contact: { mobile: '99002 10001', email: null },
        pickupHours: 'between 10 am and 6 pm',
        checkDays: 2,
        returnDays: 15,
        carrier: 'Delhivery',
        helpHref: '/help/returns',
        helpLabel: 'Chat with us on WhatsApp',
        fees: { delivery: 79_00, cod: 0 },
      }),
    )
    // The only item starts chosen, before a reason is given.
    expect(html).toContain('The ₹79 delivery charge is not refunded on a return, unless an item is damaged, faulty, not as described or not what you ordered.')
  })
})

describe('the office’s words', () => {
  it('writes the audit trail in words', () => {
    expect(auditDetail('order.shipped', { carrier: 'Delhivery', awb: '77312045881', arrives: '2026-10-31' })).toBe('Delhivery, AWB 77312045881. Arrives Saturday 31 October.')
    expect(auditDetail('order.cancelled', { reason: 'customer', restocked: 2, refund: 68_500_00 })).toBe('Customer request. 2 items returned to stock. Refund of ₹68,500 due.')
    expect(auditDetail('refund.issued', { amount: 12_800_00, method: 'bank', payee: { account: '•••• 9012', ifsc: 'HDFC0000123' }, reason: 'goodwill' })).toBe(
      '₹12,800 to bank account •••• 9012, HDFC0000123. Goodwill gesture.',
    )
    expect(auditDetail('return.received', { lines: [{ name: 'The Denim Shirt', restocked: false, note: 'Pulled thread' }] })).toBe('The Denim Shirt: not returned to stock. Pulled thread.')
    expect(auditDetail('return.picked_up', { handedOver: ['M'] })).toBe('Size M delivered at pickup.')
    expect(auditDetail('order.packed', {})).toBeNull()
    expect(inSentence('Today, 10:12 am')).toBe('today, 10:12 am')
    expect(inSentence('21 October, 6 pm')).toBe('21 October, 6 pm')
  })

  it('names messages and recipients', () => {
    expect(templateLabel('order-dispatched')).toBe('Order dispatched')
    expect(templateLabel('some-new-message')).toBe('Some new message')
    expect(recipientLabel('+919820041873')).toBe('+91 98200 41873')
    expect(recipientLabel('ananya.rao@gmail.com')).toBe('ananya.rao@gmail.com')
  })
})
