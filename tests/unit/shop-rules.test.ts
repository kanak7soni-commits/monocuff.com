import { describe, expect, it } from 'vitest'
import { couriersOn, courierTrackingUrl, OWN_DELIVERY, parcelCodeKind, parcelCourier, trackingAddressOf, triedTrackingUrl, usualCourier, withCourier } from '@/lib/courier'
import { formatWeekdayDate } from '@/lib/dates'
import { deliveryOptions, dispatchDate, isRemote } from '@/lib/delivery'
import { overLimits } from '@/lib/order-limits'
import { totals } from '@/lib/pricing'
import { deliveryChargesPhrase, expressChargeClause, expressChargePhrase, lowStockOf, sizeStockNote, stockLine } from '@/lib/product-display'
import { refundExpectedBy } from '@/lib/refunds'
import { shopRules, STARTING_RULES } from '@/lib/shop-rules'
import { factValues } from '@/lib/site/facts'
import { factsFollowing } from '@/lib/site/setting-facts'
import { deliverySettingsSchema, policiesSettingsSchema, type DeliverySettings, type PoliciesSettings } from '@/lib/site/settings'
import { deliveryFromForm, deliveryToForm, errorsByField, listText, policiesFromForm, policiesToForm } from '@/lib/site/settings-forms'
import { startingSettings } from '@/lib/site/starting-settings'
import { addWorkingDays, dispatchPhrase, MONDAY_TO_SATURDAY, weekdaysPhrase } from '@/lib/working-days'

/*
 * The shop's own rules that the office sets: working days and holidays, where it delivers, its
 * couriers, the limits of an order, the stock messages and checkout's optional parts (Settings,
 * Policies and Delivery). Each starts as the shop always worked.
 */

const at = (iso: string) => new Date(iso)
/** Thursday 29 October 2026, 11 am in India. */
const thursday = at('2026-10-29T05:30:00Z')
const diwali = { name: 'Diwali', from: '2026-10-30', to: '2026-11-02' }
const policies = (change: Partial<PoliciesSettings>): PoliciesSettings => ({ ...startingSettings.policies, ...change })
const delivery = (change: Partial<DeliverySettings>): DeliverySettings => ({ ...startingSettings.delivery, ...change })
const line = (unitPrice: number, quantity = 1) => ({ unitPrice, quantity, gstRule: { kind: 'apparel' } as const })

describe('working days', () => {
  it('count the shop’s days for dispatch and the courier’s for delivery, holidays left out of both', () => {
    const calendar = { dispatchDays: [1, 2, 3, 4, 5], courierDays: [1, 2, 3, 4, 5, 6, 0], holidays: [] }
    expect(formatWeekdayDate(addWorkingDays(thursday, 2, 'shop', calendar))).toBe('Monday 2 November')
    expect(formatWeekdayDate(addWorkingDays(thursday, 2, 'courier', calendar))).toBe('Saturday 31 October')
    expect(formatWeekdayDate(addWorkingDays(thursday, 1, 'shop', { ...calendar, holidays: [diwali] }))).toBe('Tuesday 3 November')
    expect(formatWeekdayDate(addWorkingDays(thursday, 1, 'courier', { ...calendar, holidays: [diwali] }))).toBe('Tuesday 3 November')
  })

  it('date dispatch and delivery together when a holiday is added, and refunds by the bank’s days, whatever the shop’s', () => {
    const rules = { ...STARTING_RULES, holidays: [diwali] }
    expect(formatWeekdayDate(dispatchDate(thursday, STARTING_RULES))).toBe('Friday 30 October')
    expect(formatWeekdayDate(dispatchDate(thursday, rules))).toBe('Tuesday 3 November')
    const metro = STARTING_RULES.standardDays.metro
    expect(deliveryOptions('400050', '27', thursday, rules)[0]!.arrives).toEqual(addWorkingDays(dispatchDate(thursday, rules), metro, 'courier', rules))
    const windows = { refundWindow: '5 working days', fastRefundWindow: '1 working day' }
    // Diwali weekend closes the shop, not the bank: Thursday and one working day is Friday.
    expect(formatWeekdayDate(refundExpectedBy(thursday, 'fast', windows))).toBe('Friday 30 October')
  })

  it('dispatch the same day before the cut-off when an order takes no days to prepare', () => {
    const rules = { ...STARTING_RULES, prepareDays: 0, dispatchCutoffHour: 12 }
    expect(formatWeekdayDate(dispatchDate(thursday, rules))).toBe('Thursday 29 October')
    expect(formatWeekdayDate(dispatchDate(at('2026-10-29T06:30:00Z'), rules))).toBe('Friday 30 October')
    // Sunday is not a dispatch day, whatever the hour.
    expect(formatWeekdayDate(dispatchDate(at('2026-11-01T04:30:00Z'), rules))).toBe('Monday 2 November')
    expect(formatWeekdayDate(dispatchDate(thursday, { ...STARTING_RULES, prepareDays: 3 }))).toBe('Monday 2 November')
  })

  it('are said in words', () => {
    expect(weekdaysPhrase(MONDAY_TO_SATURDAY)).toBe('Monday to Saturday')
    expect(weekdaysPhrase([0, 1, 2, 3, 4, 5])).toBe('Monday to Friday and Sunday')
    expect(weekdaysPhrase([2, 4])).toBe('Tuesday and Thursday')
    // One day alone, of every week: "Our working days are Wednesdays".
    expect(weekdaysPhrase([3])).toBe('Wednesdays')
    expect(dispatchPhrase({ prepareDays: 1, dispatchCutoffHour: 12 })).toBe('on the next working day')
    expect(dispatchPhrase({ prepareDays: 3, dispatchCutoffHour: 12 })).toBe('within 3 working days')
    expect(dispatchPhrase({ prepareDays: 0, dispatchCutoffHour: 14 })).toBe('on the same working day if placed before 2 pm, or on the next working day')
  })
})

describe('fees for remote areas and free express', () => {
  const rules = shopRules({ ...startingSettings, policies: policies({ remoteFee: 149_00, expressOn: true, expressFreeFrom: 2_000_00 }) })

  it('are charged by totals(), and stated with the other fees', () => {
    expect(isRemote('790001', rules)).toBe(true)
    expect(totals([line(500_00)], rules, { remote: true }).deliveryFee).toBe(149_00)
    expect(totals([line(500_00)], rules).deliveryFee).toBe(79_00)
    expect(totals([line(1_000_00)], rules, { remote: true }).deliveryFee).toBe(0)
    // With no fee of its own, a remote PIN code pays the standard fee.
    expect(totals([line(500_00)], STARTING_RULES, { remote: true }).deliveryFee).toBe(79_00)
    expect(totals([line(1_999_00)], rules, { delivery: 'express' }).deliveryFee).toBe(startingSettings.policies.expressFee)
    expect(totals([line(2_000_00)], rules, { delivery: 'express' }).deliveryFee).toBe(0)
    expect(deliveryChargesPhrase(policies({ remoteFee: 149_00 }))).toContain('(₹149 in remote areas)')
    expect(expressChargePhrase(policies({ expressFreeFrom: 2_000_00 }))).toContain('₹2,000')
  })

  it('are nothing where express is free from ₹0: no fee is named beside "free on orders of ₹0"', () => {
    const always = policies({ expressOn: true, expressFreeFrom: 0 })
    expect(always.expressFee).toBeGreaterThan(0)
    expect(expressChargePhrase(always)).toBe('₹0')
    expect(expressChargeClause(always)).toBe('free of charge')
    const free = shopRules({ ...startingSettings, policies: always })
    expect(free.expressFee).toBe(0)
    expect(totals([line(100_00)], free, { delivery: 'express' }).deliveryFee).toBe(0)
  })
})

describe('the limits of an order', () => {
  const limits = { maxPerItem: 3, maxItems: 5, minOrder: 1_000_00 }
  it('say what to change, one thing at a time', () => {
    const oxford = { title: 'The Oxford Shirt in Sky', quantity: 4 }
    expect(overLimits({ lines: [oxford], goods: 5_000_00 }, limits)).toBe('You can order up to 3 of each item. Please reduce the quantity of the Oxford Shirt in Sky to continue.')
    expect(overLimits({ lines: [{ ...oxford, quantity: 3 }, { title: 'B', quantity: 3 }], goods: 5_000_00 }, limits)).toBe('You can order up to 5 items at a time. Please remove 1 item to continue.')
    expect(overLimits({ lines: [{ ...oxford, quantity: 1 }], goods: 699_00 }, limits)).toBe('The minimum order value is ₹1,000. Please add items worth ₹301 or more to continue.')
    expect(overLimits({ lines: [{ ...oxford, quantity: 3 }], goods: 3_000_00 }, limits)).toBeNull()
    expect(overLimits({ lines: [{ ...oxford, quantity: 5 }], goods: 1_00 }, STARTING_RULES)).toBeNull()
  })
})

describe('stock messages', () => {
  it('follow the numbers set, and say only "Sold out" when low stock is not shown', () => {
    const more = lowStockOf(policies({ lowStockSize: 5, lowStockProduct: 8 }))
    expect(sizeStockNote(5, more)).toBe('Only 5 left')
    expect(stockLine([{ size: 'M', stock: 7 }], more)).toBe('Only 7 left in M')
    const quiet = lowStockOf(policies({ lowStockShown: false }))
    expect(sizeStockNote(1, quiet)).toBeNull()
    expect(sizeStockNote(0, quiet)).toBe('Sold out')
    expect(stockLine([{ size: 'M', stock: 1 }], quiet)).toBeNull()
  })
})

describe('couriers', () => {
  const couriers = [
    { name: 'Blue Dart', trackingUrl: 'https://track.example.in/{number}?lang=en', on: false },
    { name: 'DTDC', trackingUrl: '', on: true },
  ]
  it('keep a dispatched order’s own delivery code, and promise none to one sent without', () => {
    expect(parcelCodeKind(null, 'shop')).toBe('shop')
    expect(parcelCodeKind({ deliveryCode: '4821' }, 'none')).toBe('shop')
    // Typed at dispatch and sent then, it is not one the courier may still send.
    expect(parcelCodeKind({ deliveryCode: '4821' }, 'courier')).toBe('shop')
    expect(parcelCodeKind({ deliveryCode: null }, 'shop')).toBe('none')
    expect(parcelCodeKind({ deliveryCode: null }, 'courier')).toBe('courier')
  })
  it('try a tracking address with a number as it is typed, once both can be opened', () => {
    expect(triedTrackingUrl(' https://track.example.in/{number} ', ' 7731 2 ')).toBe('https://track.example.in/7731%202')
    for (const [address, number] of [
      ['https://track.example.in/{number}', ' '],
      ['https://track.example.in/', '7731'],
      ['http://track.example.in/{number}', '7731'],
      ['javascript:alert({number})', '7731'],
      ['', '7731'],
    ] as const) expect(triedTrackingUrl(address, number)).toBeNull()
  })
  it('link a parcel to the courier’s own page, also after the courier is turned off', () => {
    expect(courierTrackingUrl(couriers, 'Blue Dart', '7731 2')).toBe('https://track.example.in/7731%202?lang=en')
    expect(courierTrackingUrl(couriers, 'DTDC', '77312')).toBeNull()
    expect(courierTrackingUrl(couriers, 'Gone', '77312')).toBeNull()
    // Renamed or removed since, the parcel keeps the address it was sent with; one in the list has the list's.
    const sent = 'https://old.example.in/{number}'
    expect(courierTrackingUrl(couriers, 'Gone', '77312', sent)).toBe('https://old.example.in/77312')
    expect(courierTrackingUrl(couriers, 'Blue Dart', '77312', sent)).toBe('https://track.example.in/77312?lang=en')
    expect(courierTrackingUrl(couriers, 'DTDC', '77312', sent)).toBeNull()
    expect(parcelCourier({ carrier: 'Gone', awb: '77312', trackingAddress: sent }, { couriers }).trackingUrl).toBe('https://old.example.in/77312')
    expect(parcelCourier({ carrier: OWN_DELIVERY, awb: null }, { couriers })).toEqual({ carrier: OWN_DELIVERY, awb: null, trackingUrl: null })
    // Kept with a parcel: the address of its courier in the list, or what it had while the courier has gone.
    expect(trackingAddressOf(couriers, 'Blue Dart', { carrier: 'Blue Dart', trackingAddress: sent })).toBe(couriers[0]!.trackingUrl)
    expect(trackingAddressOf(couriers, 'DTDC')).toBeNull()
    expect(trackingAddressOf(couriers, 'Gone', { carrier: 'Gone', trackingAddress: sent })).toBe(sent)
    expect(trackingAddressOf(couriers, 'Another', { carrier: 'Gone', trackingAddress: sent })).toBeNull()
    expect(trackingAddressOf(couriers, null, { carrier: null, trackingAddress: null })).toBeNull()
    expect(usualCourier({ couriers })).toBe('DTDC')
    expect(couriersOn({ couriers })).toEqual(['DTDC'])
    expect(couriersOn({ couriers: couriers.map((c) => ({ ...c, on: true })) })).toEqual(['Blue Dart', 'DTDC'])
    // None on (a hand-made document): the first is named rather than nobody.
    expect(couriersOn({ couriers: [couriers[0]!] })).toEqual(['Blue Dart'])
    expect(withCourier('DTDC', '77312')).toBe('with DTDC (AWB 77312)')
    expect(withCourier(OWN_DELIVERY, null)).toBe('with our own delivery team')
  })
})

describe('the settings as they are stored and typed', () => {
  it('read a Delivery document stored with one courier, and start as the shop worked', () => {
    const older = { expressPrefixes: ['400'], expressCities: 'Mumbai', standardDays: { metro: 3, sameState: 3, rest: 5, remote: 7 }, remotePrefixes: ['79'], carrier: 'Shree Maruti' }
    const now = deliverySettingsSchema.parse(older)
    expect(now.couriers.map((c) => c.name)).toEqual(['Shree Maruti', 'Blue Dart', 'Delhivery', 'DTDC', 'India Post'])
    expect(now).toMatchObject({ dispatchDays: MONDAY_TO_SATURDAY, courierDays: MONDAY_TO_SATURDAY, holidays: [], prepareDays: 1, notServed: [], deliveryCode: 'shop' })
    expect(now).not.toHaveProperty('carrier')
    // Named as one of the usual couriers in other letters, or delivering itself, it adds no second entry.
    const named = (carrier: string) => deliverySettingsSchema.parse({ ...older, carrier }).couriers.map((c) => c.name)
    expect(named('DELHIVERY')).toEqual(['DELHIVERY', 'Blue Dart', 'DTDC', 'India Post'])
    expect(named('Own delivery')).toEqual(['Blue Dart', 'Delhivery', 'DTDC', 'India Post'])
  })

  it('travel through the office’s form unchanged', () => {
    const d = delivery({ holidays: [diwali], couriers: [{ name: 'DTDC', trackingUrl: 'https://x.example/{number}', on: true }], pinCodes: [{ pin: '400099', town: 'Mumbai', state: '27' }], notServed: ['79', '744'] })
    expect(deliverySettingsSchema.parse(deliveryFromForm(deliveryToForm(d)))).toEqual(d)
    const p = policies({ remoteFee: 149_00, expressFreeFrom: null, maxItems: 12, minOrder: 500_00, guestOn: false, lowStockShown: false })
    expect(policiesSettingsSchema.parse(policiesFromForm(policiesToForm(p)))).toEqual(p)
  })

  const refusals = (change: Record<string, string>) => {
    const result = deliverySettingsSchema.safeParse(deliveryFromForm({ ...deliveryToForm(startingSettings.delivery), ...change }))
    return result.success ? {} : errorsByField(Object.fromEntries(result.error.issues.map((i) => [i.path.join('.'), i.message])))
  }

  it('are refused beside the field that needs a change', () => {
    expect(refusals({ dispatchDays: '' })).toEqual({ dispatchDays: 'Choose at least one day for dispatch.' })
    expect(refusals({ holidays: listText([{ name: 'Holi', from: '2027-03-22', to: '' }]) })).toEqual({})
    expect(refusals({ holidays: listText([{ name: 'Holi', from: '2027-03-22', to: '2027-03-20' }]) })).toEqual({ 'holidays.0.to': 'Enter a last day on or after the first day.' })
    expect(refusals({ couriers: listText([{ name: 'A courier', trackingUrl: 'http://x.example/{number}', on: true }]) })['couriers.0.trackingUrl']).toMatch(/starts with https/)
    expect(refusals({ couriers: listText([{ name: 'own delivery', trackingUrl: '', on: true }]) })['couriers.0.name']).toMatch(/Own delivery is always offered/)
    expect(refusals({ couriers: listText([{ name: 'A', trackingUrl: '', on: false }]) })).toEqual({ couriers: 'Offer at least one courier to staff.' })
    expect(refusals({ pinCodes: listText([{ pin: '12', town: 'Mumbai', state: 'XX' }]) })).toMatchObject({ 'pinCodes.0.pin': expect.any(String), 'pinCodes.0.state': 'Choose the state.' })
    expect(refusals({ holidays: listText([{ name: 'Holi', from: '', to: '' }]) })).toEqual({ 'holidays.0.from': 'Enter the first day.' })
    expect(refusals({ couriers: '[null]' })).toEqual({ couriers: 'Offer at least one courier to staff.' })
    expect(refusals({ notServed: '79, abc' })).toHaveProperty('notServed')
  })

  it('refuse a remote fee nobody could be charged, and words in place of a number', () => {
    const save = (change: Record<string, string>) => policiesSettingsSchema.safeParse(policiesFromForm({ ...policiesToForm(startingSettings.policies), ...change }))
    expect(save({ remoteFee: '149' }).success).toBe(true)
    expect(save({ remoteFee: '0' }).success).toBe(false)
    expect(save({ remoteFee: '149', standardFee: '0' }).error?.issues[0]?.path).toEqual(['remoteFee'])
    expect(save({ maxItems: 'none' }).error?.issues[0]?.path).toEqual(['maxItems'])
    expect(save({ expressFreeFrom: 'x' }).error?.issues[0]?.path).toEqual(['expressFreeFrom'])
    expect(save({ maxPerItem: '21' }).error?.issues[0]?.path).toEqual(['maxPerItem'])
  })
})

describe('the facts written pages use', () => {
  it('follow the working days, the delivery code and the GSTIN choice', () => {
    const facts = factValues({
      ...startingSettings,
      delivery: delivery({ dispatchDays: [1, 2, 3, 4, 5], prepareDays: 2, deliveryCode: 'courier', couriers: [{ name: 'DTDC', trackingUrl: '', on: true }, { name: 'India Post', trackingUrl: '', on: true }, { name: 'Blue Dart', trackingUrl: '', on: false }] }),
      policies: policies({ maxPerItem: 8, gstinOn: false }),
    })
    expect(facts).toMatchObject({ dispatchTime: 'within 2 working days', dispatchDays: 'Monday to Friday', courierDays: 'Monday to Saturday', carrier: 'DTDC', couriers: 'DTDC and India Post', maxPerItem: '8' })
    expect(facts.deliveryCodeSent).toMatch(/^The courier may send/)
    expect(facts.businessInvoice).not.toMatch(/at checkout/)
    expect(facts.howToCancel).toBe('To cancel, please call or message customer care as soon as possible.')
    expect(factValues({ ...startingSettings, policies: policies({ customerCancelOn: true }) }).howToCancel).toContain('[Track an order](/track)')
  })

  it('are listed beside the setting they follow', () => {
    expect(factsFollowing('delivery', 'dispatchDays', startingSettings)).toContain('dispatchDays')
    expect(factsFollowing('delivery', 'prepareDays', startingSettings)).toContain('dispatchTime')
    expect(factsFollowing('delivery', 'couriers', startingSettings)).toEqual(expect.arrayContaining(['carrier', 'couriers']))
    expect(factsFollowing('delivery', 'deliveryCode', startingSettings)).toContain('deliveryCodeSent')
    expect(factsFollowing('policies', 'remoteFee', startingSettings)).not.toEqual([])
    expect(factsFollowing('policies', 'gstinOn', startingSettings)).toContain('businessInvoice')
    expect(factsFollowing('policies', 'customerCancelOn', startingSettings)).toEqual(['howToCancel'])
  })
})
