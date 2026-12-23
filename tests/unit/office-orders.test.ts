import { describe, expect, it } from 'vitest'
import { addressInline, nameAndCity } from '@/lib/address'
import type { Discount } from '@/lib/discounts'
import type { GstRule } from '@/lib/gst'
import { customerFields, newOrderFigures, pastLimits, type CustomerFields, type NewOrderChoices, type NewOrderLine } from '@/lib/new-order'
import { cashToCollect, collectedPhrase, handedOverAtStall, paidOnDelivery, returnsFromAccount, returnsThroughCare, STAFF_DISCOUNT_LABEL } from '@/lib/office-orders'
import { billingShown, detailsSeen, itemSeen, itemsSeen, lineLess, lineOf, orderFigures, parcelSeen } from '@/lib/order-changes'
import { deliveryHeadline, statusSentence, timelineFor } from '@/lib/order-status'
import { attemptLabel, BACK_LABEL, COMING_BACK_LABEL, currentScans, dateToPutBack, deliveryStays, isLateScan, LOST_LABEL, removableScan, stateAfter } from '@/lib/parcels'
import { priceLine } from '@/lib/pricing'
import { STARTING_RULES } from '@/lib/shop-rules'
import { trackingSteps } from '@/lib/tracking'

/*
 * What staff do with orders beyond the usual steps, as sums and words: an order taken in the office,
 * items taken out of one, and parcels that come back (src/lib/new-order.ts, order-changes.ts, parcels.ts).
 */

const FIVE: GstRule = { kind: 'fixed', ratePercent: 5 }
const rules = { ...STARTING_RULES, freeDeliveryFrom: 199_900, standardFee: 7_900, remoteFee: null, codFee: 4_900, codMaxOrder: 500_000, codMinOrder: 0, maxPerItem: 5, maxItems: 10, minOrder: 0 }
const now = new Date('2026-10-28T10:00:00+05:30')
const shirt = (variantId: number, unitPrice: number, quantity = 1): NewOrderLine => ({ variantId, unitPrice, quantity, gstRule: FIVE, productId: variantId, categoryId: 1, onSale: false })
const choices = (over: Partial<NewOrderChoices> = {}): NewOrderChoices => ({ source: 'phone', delivery: 'standard', handedOver: false, waiveFees: false, payment: 'cod', amountOff: null, ...over })
const shop = (offers: Discount[] = []) => ({ rules, offers, remote: false, stateCode: '29', now })
const twoFor1799: Discount = { id: 7, kind: 'offer', code: null, rule: { type: 'bundle', quantity: 2, price: 179_900 }, goods: 'shirts', minimumGoods: 0, firstOrderOnly: false, onlineOnly: false, categoryIds: [], productIds: null, includesSale: true, startsAt: null, endsAt: null }

describe('the cash a courier collects', () => {
  it('is the total of a cash on delivery order until it is delivered, and nothing for any other order', () => {
    const order = { paymentMethod: 'cod', status: 'out_for_delivery', total: 114_900 } as const
    expect(cashToCollect(order)).toBe(114_900)
    expect(cashToCollect({ ...order, status: 'confirmed' })).toBe(114_900)
    expect(cashToCollect({ ...order, status: 'delivered' })).toBeNull()
    // A discount that covers it all leaves nothing to keep ready.
    expect(cashToCollect({ ...order, total: 0 })).toBeNull()
    for (const paymentMethod of ['card', 'upi', 'netbanking', 'bank', 'cash'] as const) expect(cashToCollect({ ...order, paymentMethod }), paymentMethod).toBeNull()
    // A replacement is sent free of charge and has no way of payment.
    expect(cashToCollect({ ...order, paymentMethod: null })).toBeNull()
  })
})

describe('an order taken in the office', () => {
  it('adds up as checkout does: the goods, both fees and the GST by the state it goes to', () => {
    const { totals: t, discount } = newOrderFigures([shirt(1, 99_900)], choices(), shop())
    expect(discount).toBeNull()
    expect(t).toMatchObject({ subtotal: 99_900, deliveryFee: 7_900, codFee: 4_900, total: 112_700 })
    expect(t.split!.igst).toBe(t.tax)
    expect(t.split!.cgst).toBe(0)
  })

  it('gives the running offer, and in its place the amount staff take off, shared between the items', () => {
    const lines = [shirt(1, 99_900), shirt(2, 109_900)]
    const offered = newOrderFigures(lines, choices(), shop([twoFor1799]))
    expect(offered.discount).toMatchObject({ id: 7, amount: 29_900 })
    const off = newOrderFigures(lines, choices({ amountOff: 50_000 }), shop([twoFor1799]))
    expect(off.discount).toEqual({ id: null, label: STAFF_DISCOUNT_LABEL, amount: 50_000 })
    expect(off.lines.reduce((t, l) => t + (l.discount ?? 0), 0)).toBe(50_000)
    expect(off.totals.goods).toBe(159_800)
    // Never below ₹0.
    expect(newOrderFigures(lines, choices({ amountOff: 9_999_900, waiveFees: true }), shop()).totals.total).toBe(0)
  })

  it('gives an offer of free delivery, which takes nothing off the goods', () => {
    const freeDelivery: Discount = { ...twoFor1799, id: 8, rule: { type: 'delivery' }, goods: 'items' }
    const { discount, totals: t } = newOrderFigures([shirt(1, 99_900)], choices(), shop([freeDelivery]))
    expect(discount).toMatchObject({ id: 8, label: 'Free delivery', amount: 0 })
    expect(t).toMatchObject({ discount: 0, deliveryFee: 0, deliveryDiscount: 7_900, codFee: 4_900, total: 104_800 })
    // With no fee to charge there is none to take off, and the next best offer applies.
    expect(newOrderFigures([shirt(1, 99_900)], choices({ waiveFees: true }), shop([freeDelivery])).discount).toBeNull()
  })

  it('gives an offer for paying online to an order paid by UPI or bank transfer, not in cash', () => {
    const online: Discount = { ...twoFor1799, id: 9, rule: { type: 'percent', percent: 5, cap: null }, onlineOnly: true }
    const paid = (payment: NewOrderChoices['payment']) => newOrderFigures([shirt(1, 100_000)], choices({ payment }), shop([online])).discount
    expect(paid('upi')).toMatchObject({ id: 9, amount: 5_000, onlineOnly: true })
    expect(paid('cod')).toBeNull()
    expect(paid('cash')).toBeNull()
  })

  it('charges no fee when they are waived or the items are handed over, and nothing at all for a replacement', () => {
    expect(newOrderFigures([shirt(1, 99_900)], choices({ waiveFees: true }), shop()).totals.total).toBe(99_900)
    expect(newOrderFigures([shirt(1, 99_900)], choices({ source: 'stall', handedOver: true, payment: 'cash' }), shop()).totals.total).toBe(99_900)
    const free = newOrderFigures([shirt(1, 99_900, 2)], choices({ source: 'replacement', payment: 'cash' }), shop([twoFor1799]))
    expect(free).toMatchObject({ discount: null, totals: { subtotal: 0, tax: 0, total: 0, itemCount: 2 } })
  })

  it('says which of the shop’s limits it is past, and says none for a replacement', () => {
    const lines = [shirt(1, 99_900, 6)]
    const said = pastLimits(newOrderFigures(lines, choices(), shop()), lines, choices(), rules)
    expect(said).toEqual(['Customers can order up to 5 of one item.', 'Cash on delivery is offered on orders up to ₹5,000.'])
    const single = { ...rules, maxItems: 1 }
    expect(pastLimits(newOrderFigures(lines, choices(), shop()), lines, choices(), single)).toContain('Customers can order up to 1 item at a time.')
    const free = choices({ source: 'replacement', payment: 'cash' })
    expect(pastLimits(newOrderFigures(lines, free, shop()), lines, free, rules)).toEqual([])
  })
})

describe('the customer of an order taken in the office, as the number is typed', () => {
  const customer = (email: string, address: Partial<CustomerFields['address']> = {}): CustomerFields => ({ email, address: { fullName: '', pin: '', line1: '', line2: '', landmark: '', city: '', stateCode: '', ...address } })
  const nobody = customer('')
  const ananya = customer('ananya.rao@example.in', { fullName: 'Ananya Rao', pin: '400050', line1: 'Flat 12B', line2: 'Carter Road', landmark: 'Opposite the club', city: 'Mumbai', stateCode: '27' })
  const vikram = customer('vikram@example.in', { fullName: 'Vikram Shah', pin: '560001', line1: '22 Lavelle Road', line2: 'Ashok Nagar', city: 'Bengaluru', stateCode: '29' })

  it('is filled in from the one the number belongs to', () => {
    expect(customerFields(nobody, null, ananya)).toEqual(ananya)
    // One known by name only.
    expect(customerFields(nobody, null, customer('', { fullName: 'Ananya Rao' }))).toEqual(customer('', { fullName: 'Ananya Rao' }))
  })

  it('leaves nothing of the first customer once the number is corrected, whether the next is new or known', () => {
    expect(customerFields(ananya, ananya, null)).toEqual(nobody)
    expect(customerFields(ananya, ananya, vikram)).toEqual(vikram)
    // Known without an email address or a landmark: the first customer’s do not stay in their place.
    const plain = customer('', { ...vikram.address })
    expect(customerFields(ananya, ananya, plain)).toEqual(plain)
  })

  it('keeps what staff typed themselves, before the customer was found and over what was filled in', () => {
    const typed = customer('orders@example.in', { fullName: 'Rohan Mehta', pin: '110001', line1: '4 Janpath', city: 'New Delhi', stateCode: '07' })
    expect(customerFields(typed, null, ananya)).toEqual(typed)
    expect(customerFields(customer('', { fullName: 'Rohan' }), null, ananya)).toEqual({ ...ananya, address: { ...ananya.address, fullName: 'Rohan' } })
    // An address is one customer’s as a whole: never half typed and half somebody else’s.
    const corrected = { ...ananya, address: { ...ananya.address, line1: 'Flat 4A' } }
    expect(customerFields(corrected, ananya, null)).toEqual(customer('', { line1: 'Flat 4A' }))
    expect(customerFields(corrected, ananya, vikram)).toEqual(customer('vikram@example.in', { fullName: 'Vikram Shah', line1: 'Flat 4A' }))
  })

  it('keeps the city and state of a PIN code typed since, though they are the same as before', () => {
    const near = { ...ananya, address: { ...ananya.address, pin: '400001' } }
    expect(customerFields(near, ananya, null)).toEqual(customer('', { pin: '400001', city: 'Mumbai', stateCode: '27' }))
  })
})

describe('an item taken out of an order', () => {
  it('keeps the share of the discount already given to what stays, to the paisa', () => {
    const line = { quantity: 3, unitPrice: 99_900, discount: 10_000, gstRate: 5 }
    const kept = lineLess(line, 1)!
    const gone = lineOf(line, 1)
    expect(kept.quantity).toBe(2)
    expect(kept.discount + gone.discount).toBe(10_000)
    expect(kept.taxable + kept.tax).toBe(2 * 99_900 - kept.discount)
    expect(lineLess(line, 3)).toBeNull()
  })

  it('works the order’s figures out again with its fees as charged', () => {
    const priced = priceLine({ unitPrice: 99_900, quantity: 1, gstRule: FIVE, discount: 14_950 })
    const line = { quantity: 1, unitPrice: 99_900, discount: 14_950, gstRate: 5, tax: priced.tax }
    const f = orderFigures([line], { deliveryFee: 0, codFee: 4_900 }, { seller: '27', placeOfSupply: '27' })
    expect(f).toMatchObject({ subtotal: 99_900, discount: 14_950, total: 89_850, igst: 0 })
    expect(f.cgst + f.sgst).toBe(f.taxTotal)
  })
})

describe('what Edit details and the item steps are opened with', () => {
  const to = { fullName: 'Meera Iyer', line1: '22 Lavelle Road', line2: 'Ashok Nagar', landmark: null, city: 'Bengaluru', stateName: 'Karnataka', pin: '560001' }
  const office = { ...to, line1: '9 Residency Road', line2: 'Richmond Town', pin: '560025' }
  const order = { shippingAddress: to, billingAddress: null, mobile: '+919820041873', email: 'meera@example.in', gstin: null, estimatedDelivery: '2026-10-30' }

  it('fills in the billing name whenever the order has a billing address of its own, even under the same name', () => {
    expect(billingShown(order)).toEqual({ name: '', address: null })
    expect(billingShown({ ...order, billingAddress: office })).toEqual({ name: 'Meera Iyer', address: '9 Residency Road, Richmond Town, Bengaluru, Karnataka 560025' })
    expect(billingShown({ ...order, billingAddress: { ...to, fullName: 'Iyer Textiles' } })).toEqual({ name: 'Iyer Textiles', address: null })
    expect(billingShown({ ...order, billingAddress: { ...to, landmark: 'Opposite the park' } }).address).toContain('22 Lavelle Road')
  })

  it('tells one version of the details from the next, whichever of them changed', () => {
    const versions = [
      order,
      { ...order, shippingAddress: { ...to, landmark: 'Opposite the park' } },
      { ...order, shippingAddress: office },
      { ...order, billingAddress: to },
      { ...order, billingAddress: office },
      { ...order, gstin: '29ABCDE1234F1Z5' },
      { ...order, mobile: '+919820041999' },
      { ...order, email: '' },
      { ...order, estimatedDelivery: '2026-10-31' },
    ].map(detailsSeen)
    expect(new Set(versions).size).toBe(versions.length)
    expect(detailsSeen({ ...order })).toBe(versions[0])
  })

  it('tells an item from the same line with another size or quantity, and lists items in one order', () => {
    expect(new Set([itemSeen({ size: 'M', quantity: 2 }), itemSeen({ size: 'M', quantity: 1 }), itemSeen({ size: 'L', quantity: 2 })]).size).toBe(3)
    const [a, b] = [{ id: 4, size: 'M', quantity: 1 }, { id: 5, size: 'L', quantity: 1 }] as const
    expect(itemsSeen([b, a])).toBe(itemsSeen([a, b]))
    expect(itemsSeen([a])).not.toBe(itemsSeen([a, b]))
  })

  it('tells a parcel by its items and by all that its label says, and by nothing else of the order', () => {
    const items = [{ id: 4, size: 'M', quantity: 1 }] as const
    const parcels = [
      parcelSeen(order, items),
      parcelSeen(order, [{ id: 4, size: 'L', quantity: 1 }]),
      parcelSeen(order, [...items, { id: 5, size: 'M', quantity: 1 }]),
      parcelSeen({ ...order, mobile: '+919820041999' }, items),
      parcelSeen({ ...order, shippingAddress: office }, items),
      parcelSeen({ ...order, shippingAddress: { ...to, fullName: 'Another Name' } }, items),
      parcelSeen({ ...order, shippingAddress: { ...to, landmark: 'Opposite the park' } }, items),
    ]
    expect(new Set(parcels).size).toBe(parcels.length)
    const later = { ...order, email: '', estimatedDelivery: '2026-10-31' }
    expect(parcelSeen(later, items)).toBe(parcels[0])
  })
})

describe('a parcel that does not arrive the first time', () => {
  const at = (day: number, label: string) => ({ at: `2026-10-${day}T10:00:00.000Z`, label })
  const first = [at(20, 'Dispatched with Delhivery'), at(22, attemptLabel('no_one')), at(22, COMING_BACK_LABEL), at(25, BACK_LABEL)]

  it('reads each reason as the customer sees it', () => {
    expect(attemptLabel('no_one')).toBe('Delivery attempted: no one was available to receive the parcel')
    expect(attemptLabel('other')).toBe('Delivery attempted')
  })

  it('follows the parcel now on its way, and lets the latest update staff added be removed', () => {
    expect(currentScans([...first, at(26, 'Dispatched with Blue Dart')]).map((e) => e.label)).toEqual(['Dispatched with Blue Dart'])
    expect(removableScan(first)?.label).toBe(BACK_LABEL)
    expect(removableScan([at(20, 'Dispatched with Delhivery')])).toBeNull()
    expect(removableScan([...first, at(26, LOST_LABEL)])).toBeNull()
    expect(stateAfter(first.slice(0, 3))).toEqual({ status: 'shipped', parcel: 'coming_back' })
    expect(stateAfter([...first.slice(0, 1), at(21, 'Out for delivery')])).toEqual({ status: 'out_for_delivery', parcel: 'with_courier' })
  })

  it('keeps a parcel that turned back coming back past every hub, until the courier tries again', () => {
    const turned = [...first.slice(0, 3), at(23, 'In transit')]
    expect(stateAfter(turned)).toEqual({ status: 'shipped', parcel: 'coming_back' })
    expect(stateAfter([...turned, at(24, attemptLabel('other')), at(24, 'In transit')]).parcel).toBe('with_courier')
    expect(stateAfter([...turned, at(24, 'Out for delivery'), at(24, 'In transit')])).toEqual({ status: 'shipped', parcel: 'with_courier' })
    expect(stateAfter([...turned, at(24, attemptLabel('refused')), at(24, COMING_BACK_LABEL)]).parcel).toBe('coming_back')
    // A new parcel of the same order does not turn back because the first one did.
    expect(stateAfter([...first, at(26, 'Dispatched with Blue Dart'), at(27, 'In transit')]).parcel).toBe('with_courier')
  })

  it('leaves a parcel where the latest scan says it is when an earlier one is recorded after it', () => {
    const out = [at(20, 'Dispatched with Delhivery'), at(22, 'Out for delivery')]
    const still = { status: 'out_for_delivery', parcel: 'with_courier' }
    expect(stateAfter([...out, at(21, 'In transit')])).toEqual(still)
    expect(stateAfter([...out, at(21, 'In transit'), at(21, 'In transit')])).toEqual(still)
    expect(stateAfter([out[0]!, at(23, 'In transit'), at(22, 'Out for delivery')])).toEqual({ status: 'shipped', parcel: 'with_courier' })
    expect(stateAfter([...first.slice(0, 3), at(21, 'Out for delivery')])).toEqual({ status: 'shipped', parcel: 'coming_back' })
    expect(stateAfter([...out, at(21, attemptLabel('no_one'))])).toEqual(still)
    expect(stateAfter([...first.slice(0, 3), at(21, attemptLabel('no_one'))])).toEqual({ status: 'shipped', parcel: 'coming_back' })
    // That the parcel has turned back is what happens next, whatever time it has.
    expect(stateAfter([...out, at(21, attemptLabel('no_one')), at(21, COMING_BACK_LABEL)])).toEqual({ status: 'shipped', parcel: 'coming_back' })
    expect(stateAfter([...out, at(21, attemptLabel('no_one')), at(21, COMING_BACK_LABEL), at(23, 'In transit')])).toEqual({ status: 'shipped', parcel: 'coming_back' })
    expect(isLateScan([...out, at(21, 'Out for delivery')])).toBe(true)
    expect(isLateScan([...out, at(22, 'In transit')])).toBe(false)
    // The last one recorded can be removed, whichever time it has.
    expect(removableScan([...out, at(21, 'In transit')])?.label).toBe('In transit')
  })

  it('keeps scans of one minute in the order they were recorded, since staff type no seconds', () => {
    const now = { at: '2026-10-22T04:00:41.200Z', label: 'Dispatched with Own delivery' }
    const typed = { at: '2026-10-22T04:00:00.000Z', label: 'Out for delivery' }
    expect(stateAfter([now, typed])).toEqual({ status: 'out_for_delivery', parcel: 'with_courier' })
    expect(trackingSteps([now, typed]).map((s) => [s.label, s.state])).toEqual([
      ['Dispatched with Own delivery', 'done'],
      ['Out for delivery', 'current'],
      ['Delivered', 'upcoming'],
    ])
  })

  it('puts back the delivery date an update moved, unless the order has another one by now', () => {
    const attempt = { ...at(22, attemptLabel('no_one')), moved: { from: '2026-10-25', to: '2026-10-31' } }
    expect(dateToPutBack(attempt, '2026-10-31')).toBe('2026-10-25')
    expect(dateToPutBack(attempt, '2026-11-02')).toBeNull()
    expect(dateToPutBack(at(22, 'In transit'), '2026-10-31')).toBeNull()
  })

  it('lets Delivered be undone for a day, and says what stands in its way after that', () => {
    const markedAt = new Date('2026-10-28T09:00:00+05:30')
    const order = { number: 'SF-0421', markedAt, refundedAt: [], returnNumber: null, courierPaid: false }
    expect(deliveryStays(order, now)).toBeNull()
    // An item cancelled before the parcel left says nothing about the delivery.
    expect(deliveryStays({ ...order, refundedAt: [new Date('2026-10-26T10:00:00+05:30')] }, now)).toBeNull()
    expect(deliveryStays({ ...order, refundedAt: [new Date('2026-10-28T09:30:00+05:30')] }, now)).toContain('A refund has been recorded on order SF-0421 since')
    expect(deliveryStays({ ...order, returnNumber: 'RT-0121' }, now)).toContain('Return RT-0121 has been requested')
    expect(deliveryStays({ ...order, courierPaid: true }, now)).toContain('until that payment is removed')
    for (const late of [{ ...order, markedAt: new Date('2026-10-27T09:00:00+05:30') }, { ...order, markedAt: null }]) expect(deliveryStays(late, now)).toContain('more than a day ago')
  })

  it('tells the customer it was not delivered, with no step still to come', () => {
    const order = { status: 'packed' as const, estimatedDelivery: '2026-10-30', parcel: 'back' as const }
    expect(deliveryHeadline(order, now)).toBe('Delivery not completed')
    expect(statusSentence(order, now)).toBe('Delivery not completed. Your parcel has been returned to us, and we will contact you to arrange another delivery or, if you have paid, a full refund.')
    const timeline = timelineFor({ ...order, placedAt: now, createdAt: now, shipmentEvents: first })
    expect(timeline?.upcoming).toEqual([])
    expect(timeline?.events.at(-1)?.label).toBe(BACK_LABEL)
  })

  it('puts a stall sale’s delivery after its placing, whatever the hour', () => {
    const evening = new Date('2026-10-28T18:30:00+05:30')
    const timeline = timelineFor({ status: 'delivered', placedAt: evening, createdAt: evening, estimatedDelivery: '2026-10-28', shipmentEvents: null })
    expect(timeline?.events).toEqual([
      { at: evening.toISOString(), label: 'Order placed' },
      { at: evening.toISOString(), label: 'Delivered' },
    ])
  })
})

describe('words for how an order was paid and handed over', () => {
  it('says how cash on delivery was collected', () => {
    expect(collectedPhrase('upi_shop')).toBe('by UPI')
    expect(paidOnDelivery([{ status: 'captured', collectedAs: 'upi' }])).toBe('by UPI on delivery')
    expect(paidOnDelivery([{ status: 'created' }])).toBe('in cash on delivery')
  })

  it('leaves returns of a replacement or a stall sale to customer care', () => {
    expect(returnsThroughCare({ source: 'replacement', shippingAddress: { line1: '22 Lavelle Road' } })).toBe(true)
    expect(returnsThroughCare({ source: 'stall', shippingAddress: { line1: '' } })).toBe(true)
    expect(returnsThroughCare({ source: 'phone', shippingAddress: { line1: '22 Lavelle Road' } })).toBe(false)
    // The rest are asked for in the account, by a customer who has one.
    const own = { userId: 'ananya', source: 'shop', shippingAddress: { line1: '22 Lavelle Road' } } as const
    expect(returnsFromAccount(own)).toBe(true)
    expect(returnsFromAccount({ ...own, userId: null })).toBe(false)
    expect(returnsFromAccount({ ...own, source: 'replacement' })).toBe(false)
    expect(handedOverAtStall({ source: 'stall', status: 'delivered', shipment: null })).toBe(true)
  })

  it('writes an address without its blank lines, and a name alone without a city', () => {
    expect(addressInline({ line1: '', line2: '', city: '', stateName: 'Maharashtra', pin: '' })).toBe('Maharashtra')
    expect(addressInline({ line1: '22 Lavelle Road', line2: 'Ashok Nagar', city: 'Bengaluru', stateName: 'Karnataka', pin: '560001' })).toBe('22 Lavelle Road, Ashok Nagar, Bengaluru, Karnataka 560001')
    expect(nameAndCity('Ananya Rao', 'Mumbai')).toBe('Ananya Rao, Mumbai')
    expect(nameAndCity('Rohan Mehta', '')).toBe('Rohan Mehta')
  })
})
