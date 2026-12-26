import { createElement as h, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { messageName, recipientLabel, templateLabel, writtenSince } from '@/lib/admin-messages'
import {
  carriers,
  auditDetail,
  beforeReceipt,
  canCancelOrder,
  canCancelReturn,
  canMarkDelivered,
  courierToReimburse,
  daysBetween,
  exchangedOf,
  inSentence,
  itemsOfRefund,
  itemsRefunded,
  isAwb,
  isReturnNumber,
  istDateTime,
  istDateTimeValue,
  istDateValue,
  istDayStart,
  likePattern,
  nextOrderStep,
  nothingToRefund,
  newSizeGone,
  newSizeSentSince,
  newSizesToSend,
  newSizeShort,
  nextReturnStep,
  type ReturnFacts,
  normaliseAwb,
  orderNumberFromSearch,
  orderStands,
  receiptStays,
  refundBackTo,
  refundReasonLabel,
  refundReasonsFor,
  returnNumberFromSearch,
  returnOutcome,
  returnStands,
} from '@/lib/admin-orders'
import { ONE_SIZE } from '@/lib/sizes'
import { STARTING_RULES } from '@/lib/shop-rules'
import { startingSettings } from '@/lib/site/starting-settings'
import { packingFor, isOurFault, mayBeDamaged, returnTerms, STARTING_RETURN_REASONS } from '@/lib/return-terms'
import { addWorkingDays } from '@/lib/working-days'
import {
  maskedAccount,
  maskAccount,
  returnFeesNote,
  parseRupees,
  refundDestination,
  refundedTo,
  refundExpectedBy,
  refundRouteForStaff,
  refundRoutes,
  refundSpeed,
  refundTiming,
  refundWithin,
  refundSummary,
  rupeesInput,
  whyRefundDue,
  windowDays,
} from '@/lib/refunds'
import { formatWeekdayDate } from '@/lib/dates'
import { returnStatus } from '@/ui/admin/StatusChip'

vi.mock('@/app/actions/returns', () => ({ requestReturnAction: vi.fn(async () => ({ ok: false, message: '' })) }))

describe('the order of an order’s steps', () => {
  it('says where an order or a return stands in a sentence, never as a chip’s label', () => {
    const order = (status: Parameters<typeof orderStands>[0]) => `Order SF-0421 ${orderStands(status)}, so it cannot be packed.`
    expect(order('delivered')).toBe('Order SF-0421 has been delivered, so it cannot be packed.')
    expect(order('shipped')).toBe('Order SF-0421 has been dispatched, so it cannot be packed.')
    expect(order('pending_payment')).toBe('Order SF-0421 is awaiting payment, so it cannot be packed.')
    expect(orderStands('confirmed')).toBe('has not been packed yet')
    expect(orderStands('packed')).toBe('has not been dispatched yet')
    const stands = (status: Parameters<typeof returnStands>[0]['status'], sentBy: 'pickup' | 'customer') => `Return RT-0121 ${returnStands({ status, sentBy })}, so it can no longer be cancelled.`
    expect(stands('picked_up', 'pickup')).toBe('Return RT-0121 has been picked up, so it can no longer be cancelled.')
    expect(returnStands({ status: 'requested', sentBy: 'pickup' })).toBe('has not been picked up yet')
    // One the customer sends has no pickup: its parcel is awaited, and here once its items are to be checked again.
    expect(stands('picked_up', 'customer')).toBe('Return RT-0121 has arrived, so it can no longer be cancelled.')
    expect(returnStands({ status: 'pickup_scheduled', sentBy: 'customer' })).toBe('has not arrived yet')
    expect((['pickup_scheduled', 'picked_up', 'received'] as const).map((status) => returnStatus({ status, sentBy: 'customer' }).label)).toEqual(['Awaiting the parcel', 'To be checked', 'Received'])
    expect((['pickup_scheduled', 'picked_up'] as const).map((status) => returnStatus({ status, sentBy: 'pickup' }).label)).toEqual(['Pickup scheduled', 'Picked up'])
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
    const line = { exchangeSize: null as string | null, accepted: null as boolean | null, quantity: 1, receivedQuantity: null as number | null, newSizeQuantity: null as number | null }
    const refund: ReturnFacts = { status: 'pickup_scheduled', sentBy: 'pickup', refundAmount: 14_500_00, exchangeAt: 'pickup', exchangeSentOn: null, sentBackAt: null, notWantedAt: null, lines: [line] }
    const exchange: ReturnFacts = { ...refund, refundAmount: 0, lines: [{ ...line, exchangeSize: 'M' }] }
    expect(nextReturnStep(refund)).toBe('pick_up')
    expect(nextReturnStep({ ...refund, sentBy: 'customer' })).toBe('receive')
    expect(nextReturnStep({ ...refund, status: 'picked_up' })).toBe('receive')
    expect(nextReturnStep({ ...refund, status: 'received' })).toBe('refund')
    expect(nextReturnStep({ ...exchange, status: 'received' })).toBe('exchange')
    expect(nextReturnStep({ ...refund, status: 'refunded' })).toBeNull()

    // A new size sent on its own is due from the moment the old one is collected, and completes the exchange.
    const after: ReturnFacts = { ...exchange, exchangeAt: 'after' }
    expect(newSizesToSend(after)).toBe(false)
    expect(newSizesToSend({ ...after, status: 'picked_up' })).toBe(true)
    // One the customer sent is here then, with its items to be checked again: the new size goes once they have been.
    expect(newSizesToSend({ ...after, status: 'picked_up', sentBy: 'customer' })).toBe(false)
    expect(nextReturnStep({ ...after, status: 'picked_up', sentBy: 'customer' })).toBe('receive')
    expect(nextReturnStep({ ...after, status: 'received' })).toBe('send_new_size')
    expect(nextReturnStep({ ...after, status: 'received', exchangeSentOn: '2026-10-30' })).toBe('exchange')
    expect(newSizeGone({ ...after, status: 'received' })).toBe(false)
    expect(newSizeGone({ ...exchange, status: 'picked_up' })).toBe(true)
    // With another item to refund, the new size goes first: until then it can sell out. A return refunded before it is still waiting for it.
    const both: ReturnFacts = { ...after, status: 'received', refundAmount: 14_500_00, lines: [line, { ...line, exchangeSize: 'M' }] }
    expect(nextReturnStep(both)).toBe('send_new_size')
    expect(nextReturnStep({ ...both, exchangeSentOn: '2026-10-30' })).toBe('refund')
    expect(nextReturnStep({ ...both, status: 'refunded' })).toBe('send_new_size')

    // What is refused is sent back, unless the customer does not want it; with nothing else due the return is then closed.
    const refused = [{ ...line, accepted: false, receivedQuantity: 1 }]
    expect(nextReturnStep({ ...refund, status: 'received', refundAmount: 0, lines: refused })).toBe('send_back')
    expect(nextReturnStep({ ...refund, status: 'received', refundAmount: 0, lines: refused, sentBackAt: new Date() })).toBe('close')
    expect(nextReturnStep({ ...refund, status: 'received', refundAmount: 0, lines: refused, notWantedAt: new Date() })).toBe('close')
    expect(nextReturnStep({ ...refund, status: 'refunded', lines: [line, ...refused] })).toBe('send_back')
    expect(nextReturnStep({ ...refund, status: 'refunded', lines: [line, ...refused], notWantedAt: new Date() })).toBeNull()
    // Nothing came of it: there is nothing to send back.
    const missing = { ...line, accepted: true, receivedQuantity: 0 }
    expect(nextReturnStep({ ...refund, status: 'received', refundAmount: 0, lines: [missing] })).toBe('close')
    // An exchange is made of an item that came back and was accepted. When none did, the return is closed.
    const [came, notAccepted, notSent] = [{ ...line, accepted: true, receivedQuantity: 1 }, refused[0]!, missing].map((l) => ({ ...l, exchangeSize: 'M' }))
    for (const exchangeAt of ['pickup', 'after'] as const) {
      const checked = { ...exchange, status: 'received' as const, exchangeAt }
      expect(nextReturnStep({ ...checked, lines: [notAccepted!, notSent!] }), exchangeAt).toBe('send_back')
      expect(nextReturnStep({ ...checked, sentBackAt: new Date(), lines: [notAccepted!, notSent!] }), exchangeAt).toBe('close')
      expect(nextReturnStep({ ...checked, exchangeSentOn: '2026-10-30', sentBackAt: new Date(), lines: [came!, notAccepted!, notSent!] }), exchangeAt).toBe('exchange')
      // Unless its new size had been given before the parcel was opened: the exchange has been made.
      expect(nextReturnStep({ ...checked, lines: [{ ...notSent!, newSizeQuantity: 1 }] }), exchangeAt).toBe('exchange')
    }
    expect(canCancelReturn('pickup_scheduled')).toBe(true)
    expect(canCancelReturn('picked_up')).toBe(false)
  })

  it('exchanges what is booked, and once the parcel is opened what came of it and was accepted', () => {
    const [two, tie] = [{ exchangeSize: 'L', quantity: 2 }, { exchangeSize: 'One size', quantity: 2 }].map((item) => ({ ...item, accepted: null as boolean | null, receivedQuantity: null as number | null, newSizeQuantity: null as number | null }))
    expect(exchangedOf([two!, { ...two!, exchangeSize: null, quantity: 1 }, tie!])).toEqual([{ size: 'L', quantity: 2 }, { size: 'One size', quantity: 2 }])
    const checked = [
      { ...tie!, accepted: true, receivedQuantity: 1 },
      { ...two!, accepted: false, receivedQuantity: 2 },
      { ...two!, accepted: true, receivedQuantity: 0 },
    ]
    expect(exchangedOf(checked)).toEqual([{ size: 'One size', quantity: 1 }])
    // Once the new sizes have gone to the customer, they stay exchanged, whatever comes.
    expect(exchangedOf([{ ...two!, accepted: true, receivedQuantity: 0, newSizeQuantity: 2 }, { ...tie!, accepted: true, receivedQuantity: 1, newSizeQuantity: 2 }])).toEqual([{ size: 'L', quantity: 2 }, { size: 'One size', quantity: 2 }])
  })

  it('says what a return gave the customer: nothing when it was closed or cancelled', () => {
    expect((['received', 'refunded', 'exchanged', 'closed', 'cancelled'] as const).map((status) => returnOutcome({ status, resolution: 'refund' }))).toEqual(['Refund', 'Refund', 'Exchange', 'None', 'None'])
    expect((['requested', 'received', 'exchanged', 'closed'] as const).map((status) => returnOutcome({ status, resolution: 'exchange' }))).toEqual(['Exchange', 'Exchange', 'Exchange', 'None'])
  })

  it('lets staff reimburse the customer’s courier by itself once the parcel is here and no refund is due', () => {
    const sent = { status: 'received' as ReturnFacts['status'], sentBy: 'customer' as const, refundAmount: 0, courierPaidAt: null }
    for (const status of ['received', 'refunded', 'exchanged', 'closed'] as const) expect(courierToReimburse({ ...sent, status }), status).toBe(true)
    for (const status of ['requested', 'pickup_scheduled', 'cancelled'] as const) expect(courierToReimburse({ ...sent, status }), status).toBe(false)
    // While a refund is due it is recorded with that; it is paid once, and never for a pickup.
    expect(courierToReimburse({ ...sent, refundAmount: 799_00 })).toBe(false)
    expect(courierToReimburse({ ...sent, courierPaidAt: new Date() })).toBe(false)
    expect(courierToReimburse({ ...sent, sentBy: 'pickup' })).toBe(false)
  })

  it('knows which items each refund of a return is for', () => {
    const item = (id: number, more: object = {}) => ({ id, exchangeSize: null as string | null, accepted: true, quantity: 1, receivedQuantity: 1, newSizeQuantity: null as number | null, refundId: null as string | null, ...more })
    const ids = (lines: readonly { id: number }[]) => lines.map((l) => l.id)
    const others = [item(8, { exchangeSize: 'M' }), item(9, { accepted: false }), item(10, { receivedQuantity: 0 })]
    // One refund: every item refunded, whether it is still due or paid.
    const one = [item(1), item(2), ...others]
    expect([ids(itemsOfRefund(one, null)), ids(itemsOfRefund(one, 'first'))]).toEqual([[1, 2], [1, 2]])
    // An item refunded after the others: they are marked with the first refund.
    const two = [item(1, { refundId: 'first' }), item(2), ...others]
    expect([ids(itemsOfRefund(two, 'first')), ids(itemsOfRefund(two, null)), ids(itemsOfRefund(two, 'second'))]).toEqual([[1], [2], [2]])
    // Refunded: the items of the refunds paid, never one for which nothing was left, or that the return was closed without.
    expect([ids(itemsRefunded(one, [])), ids(itemsRefunded(one, [{ id: 'first' }]))]).toEqual([[], [1, 2]])
    expect([ids(itemsRefunded(two, [{ id: 'first' }])), ids(itemsRefunded(two, [{ id: 'first' }, { id: 'second' }]))]).toEqual([[1], [1, 2]])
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
    expect(parseRupees('750,50')).toBeNull()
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

  it('says why cancelling leaves nothing to refund, from what was paid', () => {
    const full = { paymentId: 'p1', amount: 68_500_00 }
    expect(nothingToRefund(refundSummary([{ ...card, taken: false }], []))).toBe('No payment was taken, so no refund is due.')
    expect(nothingToRefund(refundSummary([card], [{ ...full, status: 'processed' }]))).toBe('The payment has already been refunded in full, so no further refund is due.')
    expect(nothingToRefund(refundSummary([card], [{ ...full, status: 'pending' }]))).toBe('A refund of ₹68,500 is already due, so no further refund is added.')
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
    expect(formatWeekdayDate(refundExpectedBy(new Date('2026-10-30T06:30:00Z'), 'slow', { refundWindow: '5 to 7 working days', fastRefundWindow: '3 working days' }))).toBe('Saturday 7 November')
  })

  it('tells the customer the time for how they paid, both where that is not known, and one time once', () => {
    const windows = { fastRefundWindow: '3 working days', refundWindow: '5 to 7 working days' }
    expect(refundWithin(refundTiming('original', 'upi'), windows)).toBe('within 3 working days')
    expect(refundWithin(refundTiming('original', 'netbanking'), windows)).toBe('within 5 to 7 working days')
    expect(refundWithin(refundTiming('upi', 'cod'), windows)).toBe('within 3 working days')
    expect(refundWithin(refundTiming('original', null), windows)).toBe('within 3 working days for UPI and within 5 to 7 working days for cards and net banking')
    // Paid in cash, and the account for the refund still to be given.
    expect(refundWithin(refundTiming('original', 'cod'), windows)).toBe('within 3 working days for UPI and within 5 to 7 working days for bank accounts')
    const same = { fastRefundWindow: '5 working days', refundWindow: '5 working days' }
    for (const timing of ['fast', 'slow', 'account', 'either'] as const) expect(refundWithin(timing, same)).toBe('within 5 working days')
  })

  it('tells of refunds made together: every place they go, and both times where they differ', () => {
    const card = { method: 'original' as const, paidBy: 'card' as const, cardLast4: '4417' }
    const upi = { method: 'original' as const, paidBy: 'upi' as const, upiId: 'ananya@okicici' }
    expect(refundRoutes([])).toBeNull()
    expect(refundRoutes([upi])).toEqual({ destination: 'the UPI account you paid from (ananya@okicici)', timing: 'fast' })
    expect(refundRoutes([card, card])).toEqual({ destination: 'your card ending 4417', timing: 'slow' })
    expect(refundRoutes([card, { ...card, cardLast4: '1111' }])).toEqual({ destination: 'your card ending 4417 and your card ending 1111', timing: 'slow' })
    expect(refundRoutes([upi, card])).toEqual({ destination: 'the UPI account you paid from (ananya@okicici) and your card ending 4417', timing: 'either' })
  })

  it('says of cash that it is paid in cash, as it goes to no account', () => {
    const [cash, card] = [{ method: 'original' as const, paidBy: 'cash' as const }, { method: 'original' as const, paidBy: 'card' as const, cardLast4: '4417' }]
    const says = (...refunds: Parameters<typeof refundRoutes>[0]) => refundedTo(refundRoutes(refunds)!)
    expect(refundRoutes([cash])).toEqual({ destination: null, timing: 'slow' })
    expect(says(cash)).toBe('in cash')
    expect(says(card)).toBe('to your card ending 4417')
    expect(says(cash, card)).toBe('to your card ending 4417 and in cash')
    // Unless the customer gave an account for it.
    expect(says({ method: 'upi', paidBy: 'cash', payee: { kind: 'upi', upiId: 'meera@okaxis' } })).toBe('to UPI ID me••••@okaxis')
  })

  it('names where the money goes, for the customer and for staff, never showing a whole account number', () => {
    expect(refundDestination({ method: 'original', paidBy: 'card', cardLast4: '4417' })).toBe('your card ending 4417')
    expect(refundDestination({ method: 'original', paidBy: 'upi', upiId: 'ananya@okicici' })).toBe('the UPI account you paid from (ananya@okicici)')
    expect(refundDestination({ method: 'upi', paidBy: 'cod', payee: { kind: 'upi', upiId: 'meera@okaxis' } })).toBe('UPI ID me••••@okaxis')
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
  it('offers a late delivery on every order, and a cancellation only once it is cancelled', () => {
    const offered = (status: string) => refundReasonsFor({ status }).map((r) => r.value)
    expect(offered('delivered')).toEqual(['goodwill', 'late_express', 'faulty', 'wrong_item', 'duplicate_payment', 'other'])
    expect(offered('cancelled')).toEqual(['goodwill', 'late_express', 'faulty', 'wrong_item', 'duplicate_payment', 'cancelled', 'other'])
    // The stored value is the one it always had, for the refunds already given.
    expect(refundReasonLabel('late_express')).toBe('Delivery arrived late')
  })

  it('says of money that came for an order that did not wait for it what became of the order', () => {
    expect([whyRefundDue(true), whyRefundDue(false)]).toEqual(['for an order already placed', 'after the order was cancelled'])
    // Recorded with an order as it is cancelled, which had been placed.
    expect(refundReasonLabel('refund_due')).toBe('Payment received for an order already placed')
  })
})

describe('a return and the order’s fees', () => {
  // The return page once said the fees were never refunded on a return, while the help page and the
  // terms promised them back for a faulty item or the wrong one (STITCHFORD.md §5).
  const both = { delivery: 79_00, cod: 49_00 }

  it('puts the fault with us for damaged, wrong, misdescribed and late items, as the return kept it', () => {
    expect(STARTING_RETURN_REASONS.filter((r) => r.fault).map((r) => r.words)).toEqual(['Not as described', 'Arrived damaged', 'Wrong item sent', 'Delivery arrived late'])
    // A return booked before the answer was kept is read by its words.
    expect(isOurFault({ reason: 'Arrived damaged' })).toBe(true)
    expect(isOurFault({ reason: 'Too big' })).toBe(false)
    // What was decided when it was booked stands, whatever the reason is called now.
    expect(isOurFault({ reason: 'Arrived damaged', ourFault: false })).toBe(false)
    expect(isOurFault({ reason: 'A button came off', ourFault: true })).toBe(true)
    expect(mayBeDamaged('Arrived damaged')).toBe(true)
    expect(mayBeDamaged('Too small')).toBe(false)
  })

  it('tells the customer the fees stay paid unless the fault is ours, and that they come back when it is', () => {
    expect(returnFeesNote(both, 0)).toBe('The ₹79 delivery charge and the ₹49 cash on delivery fee are not refunded on a return, unless an item is damaged, faulty, not as described or not what you ordered, or the order arrived late for a reason within our control.')
    expect(returnFeesNote({ delivery: 79_00, cod: 0 }, 0)).toBe('The ₹79 delivery charge is not refunded on a return, unless an item is damaged, faulty, not as described or not what you ordered, or the order arrived late for a reason within our control.')
    expect(returnFeesNote({ delivery: 0, cod: 49_00 }, 0)).toBe('The ₹49 cash on delivery fee is not refunded on a return, unless an item is damaged, faulty, not as described or not what you ordered, or the order arrived late for a reason within our control.')
    expect(returnFeesNote(both, 1)).toBe('We will also refund the ₹79 delivery charge and the ₹49 cash on delivery fee once we have checked the item.')
    expect(returnFeesNote({ delivery: 79_00, cod: 0 }, 2)).toBe('We will also refund the ₹79 delivery charge once we have checked the items.')
    // An order that paid no fees has nothing to say.
    expect(returnFeesNote({ delivery: 0, cod: 0 }, 1)).toBeNull()
  })

  it('shows an account kept for a refund masked', () => {
    expect(maskedAccount({ kind: 'upi', upiId: 'ananyarao@okaxis' })).toBe('UPI ID an••••@okaxis')
    expect(maskedAccount({ kind: 'bank', accountName: 'Ananya Rao', accountNumber: '50100123459012', ifsc: 'HDFC0000123' })).toBe('Bank account •••• 9012, HDFC0000123')
  })

  it('shows the customer the note for the reasons chosen on the return page, and where to send the parcel', async () => {
    const { ReturnRequest } = await import('@/app/(shop)/account/orders/[number]/return/ReturnRequest')
    const line = {
      orderLineId: 1,
      name: 'The Cuban Collar Shirt',
      shortName: 'Cuban Collar Shirt',
      called: 'Cuban Collar Shirt',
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
      exchangeNote: 'No other size of this item is in stock in this colour.',
      note: null,
    }
    const terms = returnTerms(startingSettings.policies)
    const page = (change: Partial<ComponentProps<typeof ReturnRequest>> = {}) =>
      renderToStaticMarkup(
        h(ReturnRequest, {
          orderNumber: 'SF-0420',
          lines: [line],
          nothingLeft: 'All items in this order have been returned or have a return in progress.',
          reasons: STARTING_RETURN_REASONS,
          pickupDates: [{ value: '2026-12-14', label: 'Monday 14 December' }],
          address: { fullName: 'Meera Iyer', lines: ['22 Hill Road'], landmark: null, mobile: '99002 10001' },
          sendTo: { name: 'Stitchford (Stitchford Clothing Private Limited)', address: 'Gala 6, Bhiwandi, Maharashtra 421302', phone: '98200 11223' },
          careEmail: 'care@stitchford.com',
          refund: { destination: 'your card ending 1111', detail: 'Card ending 1111.', timing: 'within 5 to 7 working days of the item reaching us' },
          contact: { mobile: '99002 10001', byMobile: 'by SMS', email: null },
          pickupHours: 'between 10 am and 6 pm',
          account: null,
          checkDays: 2,
          packing: packingFor(startingSettings.policies, 'pickup'),
          terms,
          exchangeAt: 'pickup',
          carrier: 'Delhivery',
          helpHref: '/help/returns',
          helpLabel: 'Chat with us on WhatsApp',
          fees: { delivery: 79_00, cod: 0 },
          refundable: 778_00,
          ...change,
        }),
      )
    // The only item starts chosen, before a reason is given.
    const html = page()
    expect(html).toContain('The ₹79 delivery charge is not refunded on a return, unless an item is damaged, faulty, not as described or not what you ordered, or the order arrived late for a reason within our control.')
    expect(html).toContain('Monday 14 December')
    expect(html).not.toContain('Gala 6, Bhiwandi')
    // A parcel the customer sends has an address and a courier charge, and no date to choose.
    const sent = page({ terms: { ...terms, by: 'customer', courierCap: 300_00 }, pickupDates: [], packing: packingFor(startingSettings.policies, 'customer'), exchangeAt: 'after' })
    expect(sent).toContain('Gala 6, Bhiwandi, Maharashtra 421302')
    expect(sent.replace(/<[^>]+>/g, '')).toContain('Please email a photograph of the courier receipt to care@stitchford.com, and we will reimburse the courier charge, up to ₹300.')
    expect(sent).not.toMatch(/pickup|Hill Road/i)
    expect(page().replace(/<[^>]+>/g, '')).toContain('Please pack each item in its original bag, with all tags attached. The courier will bring the return label.')
    expect(page({ packing: '' })).not.toContain('original bag')
    // Paid in cash: the account is asked for, and a call promised only while none is given.
    const cash = page({ account: { times: { upi: 'Within 3 working days after we receive your return', bank: 'Within 5 to 7 working days after we receive your return' }, call: 'We will call you on 99002 10001 for your account details before the pickup.' } })
    for (const words of ['Where should we send your refund?', 'UPI ID', 'Bank account', 'By phone', 'We will call you on 99002 10001 for your account details before the pickup.']) expect(cash).toContain(words)
    expect(cash).not.toContain('Refund to your card')
    // Two of an item for exchange only: a size with one left is named, and cannot be chosen for both.
    const [m, xl] = [{ size: 'M', label: 'Size M (40)', stock: 1 }, { size: 'XL', label: 'Size XL (44)', stock: 2 }]
    const two = { ...line, available: 2, ordered: 2, refunds: [699_00, 1_398_00], sizeOrder: ['M', 'L', 'XL'], exchangeOnly: true }
    const exchange = page({ lines: [{ ...two, exchangeSizes: [m, xl] }] })
    expect(exchange).toContain('Size XL (44) is available. The courier will deliver it when collecting the Cuban Collar Shirt. Only 1 left in M (40).')
    expect(exchange).toContain('<option value="M" disabled="">Size M (40), only 1 left</option><option value="XL">Size XL (44)</option>')
    expect(page({ lines: [{ ...two, exchangeSizes: [m] }] })).toContain('Only 1 left in M (40). Please reduce the quantity.')
    expect(page({ lines: [{ ...two, exchangeSizes: [m, { ...xl, stock: 1 }] }] })).toContain('Only 1 left in each of M (40) and XL (44). Please reduce the quantity.')
    // One that comes in one size has a replacement, and no new size, also before its reason is chosen.
    const oneSize = { ...two, size: 'One size', sizeLabel: 'One size', sizeOrder: ['One size'], exchangeSizes: [{ size: 'One size', label: 'One size', stock: 5 }] }
    expect(page({ lines: [oneSize] })).toContain('The replacements, delivered when the courier collects the Cuban Collar Shirt (quantity 2).')
    expect(page({ lines: [{ ...oneSize, available: 1 }] })).toContain('The replacement, delivered when the courier collects the Cuban Collar Shirt (quantity 1 of 2).')
    expect(page({ lines: [{ ...two, exchangeSizes: [xl] }] })).toContain('The new size, delivered when the courier collects the Cuban Collar Shirt (quantity 2).')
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
    expect(auditDetail('return.received', { lines: [{ name: 'The Denim Shirt', restocked: 0, refusal: 'The item has been worn', note: null }] })).toBe('The Denim Shirt: not accepted. The item has been worn.')
    // Of an old return, without the reason.
    expect(auditDetail('return.received', { lines: [{ name: 'The Denim Shirt', restocked: 0, accepted: false }] })).toBe('The Denim Shirt: not accepted.')
    expect(auditDetail('return.picked_up', { handedOver: ['M'] })).toBe('Size M delivered at pickup.')
    expect(auditDetail('return.picked_up', { collectedOn: '2026-10-29', handedOver: ['M', 'L'] })).toBe('Collected on Thursday 29 October. Size M and size L delivered at pickup.')
    // An item that comes in one size has none to name.
    expect(auditDetail('return.picked_up', { handedOver: ['One size'] })).toBe('A replacement delivered at pickup.')
    expect(auditDetail('return.picked_up', { handedOver: ['M', 'M', 'One size', 'One size'] })).toBe('Size M and replacements delivered at pickup.')
    expect(auditDetail('return.item_changed', { name: 'The Tie', size: 'One size' })).toBe('The Tie: exchange.')
    expect(auditDetail('return.item_changed', { name: 'The Oxford Shirt', size: 'L' })).toBe('The Oxford Shirt: exchange for size L.')
    expect(auditDetail('return.item_changed', { name: 'The Oxford Shirt', size: 'L', address: true })).toBe('The Oxford Shirt: exchange for size L. Address added.')
    expect(auditDetail('order.packed', {})).toBeNull()
    expect(auditDetail('order.tracking_removed', { label: 'In transit', location: 'Pune hub', arrives: '2026-10-31', reason: 'wrong order' })).toBe('In transit, Pune hub. Delivery date changed back to Saturday 31 October. Wrong order.')
    expect(inSentence('Today, 10:12 am')).toBe('today, 10:12 am')
    expect(inSentence('21 October, 6 pm')).toBe('21 October, 6 pm')
  })

  it('names messages and recipients', () => {
    expect(templateLabel('order-dispatched')).toBe('Order dispatched')
    expect(templateLabel('some-new-message')).toBe('Some new message')
    expect(recipientLabel('+919820041873')).toBe('+91 98200 41873')
    expect(recipientLabel('ananya.rao@gmail.com')).toBe('ananya.rao@gmail.com')
    // The same message by email and by SMS: the buttons beside them have names of their own.
    expect(messageName({ template: 'order-confirmed', recipient: 'ananya.rao@gmail.com' })).toBe('Order confirmed to ananya.rao@gmail.com')
    expect(messageName({ template: 'order-confirmed', recipient: '+919820041873' })).toBe('Order confirmed to +91 98200 41873')
  })
})

describe('a step undone', () => {
  it('leaves something to put right with the customer only when they were told of it since', () => {
    const at = (time: string) => new Date(`2026-12-20T${time}:00+05:30`)
    const messages = [{ template: 'return-refunded', createdAt: at('12:00') }, { template: 'return-received', createdAt: at('10:00') }]
    expect(writtenSince(messages, 'return-received', { createdAt: at('10:00') })).toBe(true)
    // Received again since, with the message switched off by then.
    expect(writtenSince(messages, 'return-received', { createdAt: at('11:00') })).toBe(false)
    expect(writtenSince(messages, 'order-delivered', { createdAt: at('09:00') })).toBe(false)
    expect(writtenSince(messages, 'return-received', undefined)).toBe(false)
  })

  it('puts a return back to where its parcel was, until something has been paid or sent because it was received', () => {
    expect([beforeReceipt({ sentBy: 'customer' }), beforeReceipt({ sentBy: 'pickup' })]).toEqual(['pickup_scheduled', 'picked_up'])
    const ret = { number: 'RT-0419', courierPaidAt: null, sentBackAt: null }
    const nothing = { refund: false, newSize: false }
    expect(receiptStays(ret, nothing)).toBeNull()
    expect(receiptStays(ret, { ...nothing, refund: true })).toBe('A refund has been recorded for return RT-0419, so it stays marked as received.')
    expect(receiptStays({ ...ret, courierPaidAt: new Date() }, nothing)).toBe('The courier charge for return RT-0419 has been reimbursed, so it stays marked as received.')
    expect(receiptStays(ret, { ...nothing, newSize: true })).toBe('The exchange for return RT-0419 has been dispatched since it was received, so it stays marked as received.')
    expect(receiptStays({ ...ret, sentBackAt: new Date() }, nothing)).toBe('The items not accepted in return RT-0419 have been sent back, so it stays marked as received.')
    // Newest first: only a new size sent after the receipt counts.
    const history = (...actions: string[]) => actions.map((action) => ({ action }))
    expect(newSizeSentSince(history('return.new_size_sent', 'return.received'))).toBe(true)
    expect(newSizeSentSince(history('return.received', 'return.new_size_sent'))).toBe(false)
    expect(newSizeSentSince(history('return.received', 'return.receipt_undone', 'return.new_size_sent', 'return.received'))).toBe(false)
    expect(newSizeSentSince([])).toBe(false)
  })

  it('says in History what left stock again and why', () => {
    expect(auditDetail('return.receipt_undone', { order: 'SF-0419', note: 'Another parcel had come', outOfStock: 2, gone: 1 })).toBe('2 items taken out of stock. 1 item no longer in stock. Another parcel had come.')
    expect(auditDetail('return.receipt_undone', { order: 'SF-0419', note: 'Another parcel had come.' })).toBe('Another parcel had come.')
    expect(auditDetail('return.receipt_undone', { order: 'SF-0419', note: 'Wrong parcel', counted: 1, waiting: 2 })).toBe(
      '1 item not taken out, as the stock has been counted since. 2 customers to be told again that their size is back in stock. Wrong parcel.',
    )
    // Received again, its items checked once more.
    expect(auditDetail('return.received', { lines: [{ name: 'The Oxford Shirt', received: 1, booked: 1, restocked: 0, note: 'Stained' }], restocked: 0, gone: 1, waiting: 1 })).toBe(
      'The Oxford Shirt: not returned to stock. Stained. 1 item no longer in stock. 1 customer to be told again that their size is back in stock.',
    )
  })
})

describe('an exchange that cannot be made as it was booked', () => {
  it('says which new size is out of stock, or how many there are', () => {
    expect(newSizeShort({ size: 'L', stock: 0 })).toBe('New size L out of stock')
    expect(newSizeShort({ size: 'L', stock: 1 })).toBe('Only 1 of new size L in stock')
    expect(newSizeShort({ size: ONE_SIZE, stock: 0 })).toBe('Replacement out of stock')
    expect(newSizeShort({ size: ONE_SIZE, stock: 2 })).toBe('Only 2 replacements in stock')
  })
})
