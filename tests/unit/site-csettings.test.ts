import { describe, expect, it } from 'vitest'
import { usableMethods } from '@/app/(checkout)/checkout/PaymentOptions'
import { carriers } from '@/lib/admin-orders'
import { formatWeekdayDate } from '@/lib/dates'
import { daysByZone, deliveryOptions, dispatchDate, isExpressEligible, zoneFor } from '@/lib/delivery'

import { isInterState, orderReturnDays, orderSeller, sellerSnapshot } from '@/lib/invoice'
import { titleTemplate } from '@/lib/metadata'
import { orderTotals } from '@/lib/order-summary'
import { totals } from '@/lib/pricing'
import { deliveryParagraphs } from '@/lib/product-page'
import { refundExpectedBy, refundWindow } from '@/lib/refunds'
import { shopRules, STARTING_RULES } from '@/lib/shop-rules'
import { factValues, withFacts } from '@/lib/site/facts'
import { factsFollowing } from '@/lib/site/setting-facts'
import {
  brandOf,
  contactSettingsSchema,
  deliverySettingsSchema,
  derivedSettings,
  menusSettingsSchema,
  officeNameUnderWordmark,
  policiesProblems,
  policiesSettingsSchema,
  sellerStateCode,
  sellerStateName,
  storeSettingsSchema,
  storeWording,
  type SiteSettings,
} from '@/lib/site/settings'
import {
  contactFromForm,
  contactToForm,
  deliveryFromForm,
  deliveryToForm,
  errorsByField,
  listFrom,
  paiseFrom,
  policiesFromForm,
  policiesToForm,
  rupeesText,
  storeFromForm,
  storeToForm,
  wholeNumber,
} from '@/lib/site/settings-forms'
import { STARTING_PACKING, STARTING_RETURN_REASONS } from '@/lib/return-terms'
import { startingSettings } from '@/lib/site/starting-settings'
import { organizationNode, productJsonLd, shippingDetailsNode, type ProductLdInput } from '@/lib/structured-data'

/*
 * The store's settings passed into the shop's pure functions (delivery, pricing and totals, the
 * payment limits, refunds, the GST state from the GSTIN, the product page's delivery words,
 * structured data), and the office's settings forms (rupees and lists as typed, back into
 * documents the schemas accept). The starting settings give today's shop; every test then changes
 * one value and sees the shop follow it.
 */

/** The starting settings with some groups changed. */
function settingsWith(change: { [G in keyof SiteSettings]?: Partial<SiteSettings[G]> }): SiteSettings {
  const next = structuredClone(startingSettings)
  for (const [group, values] of Object.entries(change)) Object.assign((next as Record<string, object>)[group]!, values)
  return next
}

const apparel = { kind: 'apparel' } as const
// Monday 26 October 2026, 10:00 and 12:00 IST.
const mondayTen = new Date('2026-10-26T04:30:00Z')
const mondayNoon = new Date('2026-10-26T06:30:00Z')

describe('delivery follows the Delivery and Policies settings', () => {
  it('offers express where the prefixes say, at the fee set, only while it is switched on', () => {
    const delivery = { ...startingSettings.delivery, expressPrefixes: ['380', '400'], remotePrefixes: ['18'] }
    const rules = shopRules(settingsWith({ delivery, policies: { expressOn: true, expressFee: 900_00 } }))
    expect(isExpressEligible('380015', rules)).toBe(true)
    expect(isExpressEligible('560001', rules)).toBe(false)
    const [, express] = deliveryOptions('380015', '24', mondayTen, rules)
    expect(express).toMatchObject({ method: 'express' })
    expect(totals([{ unitPrice: 699_00, quantity: 1, gstRule: apparel }], rules, { delivery: 'express' }).deliveryFee).toBe(900_00)
    expect(deliveryOptions('560001', '29', mondayTen, rules)).toHaveLength(1)
    // Switched off (as it starts): no express anywhere, the prefixes notwithstanding.
    const off = shopRules(settingsWith({ delivery, policies: { expressOn: false, expressFee: 900_00 } }))
    expect(deliveryOptions('380015', '24', mondayTen, off)).toEqual([expect.objectContaining({ method: 'standard' })])
    expect(STARTING_RULES.expressOn).toBe(false)
  })

  it('sends express orders the same day before the cut-off hour set, and standard ones the next working day', () => {
    const elevenAm = shopRules(settingsWith({ policies: { expressOn: true, expressCutoffHour: 11 } }))
    expect(formatWeekdayDate(dispatchDate(mondayTen, elevenAm, 'express'))).toBe('Monday 26 October')
    expect(formatWeekdayDate(dispatchDate(mondayNoon, elevenAm, 'express'))).toBe('Tuesday 27 October')
    expect(formatWeekdayDate(dispatchDate(mondayNoon, STARTING_RULES, 'express'))).toBe('Monday 26 October')
    for (const rules of [elevenAm, STARTING_RULES]) expect(formatWeekdayDate(dispatchDate(mondayTen, rules))).toBe('Tuesday 27 October')
  })

  it('works out the zone from the prefixes and the seller’s state, with the days set for it', () => {
    const settings = settingsWith({
      contact: { gstin: '29ABCDE1234F1Z5' },
      delivery: { ...startingSettings.delivery, standardDays: { metro: 2, sameState: 4, rest: 6, remote: 9 } },
    })
    const rules = shopRules(settings)
    expect(zoneFor('781001', '18', rules)).toBe('remote')
    expect(zoneFor('560001', '29', rules)).toBe('metro')
    expect(zoneFor('570001', '29', rules)).toBe('sameState')
    // Maharashtra is no longer the home state.
    expect(zoneFor('411001', '27', rules)).toBe('rest')
    // Out on Tuesday, the next working day, and four working days to the rest of Karnataka.
    const [standard] = deliveryOptions('570001', '29', mondayTen, rules)
    expect(formatWeekdayDate(standard!.arrives)).toBe('Saturday 31 October')
  })
})

describe('the payment limits and totals follow the Policies settings', () => {
  it('allows UPI and cash on delivery within the limits set, at checkout and once the order is placed, and never EMI', () => {
    const rules = shopRules(settingsWith({ policies: { upiMaxPerTransaction: 60_000_00, codMaxOrder: 70_000_00 } }))
    const t = totals([{ unitPrice: 68_500_00, quantity: 1, gstRule: apparel }], rules)
    expect(t).toMatchObject({ upiAvailable: false, codAvailable: true })
    expect(usableMethods(rules, t, true)).toEqual(['card', 'netbanking', 'cod'])
    expect(usableMethods(rules, t, false)).toEqual(['card', 'netbanking'])
    const stored = { subtotal: 68_500_00, discount: 0, deliveryMethod: 'standard' as const, deliveryFee: 0, deliveryDiscount: 0, codFee: 0, feeGstRate: 18, deliveryFeeTax: 0, codFeeTax: 0, taxTotal: 7_339_29, total: 68_500_00, lines: [{ quantity: 1 }] }
    expect(orderTotals(stored, rules)).toMatchObject({ upiAvailable: false, codAvailable: true })
  })

  it('charges the delivery and cash on delivery fees set, free from the amount set', () => {
    const rules = shopRules(settingsWith({ policies: { freeDeliveryFrom: 1_499_00, standardFee: 99_00, codFee: 39_00, codMaxOrder: 1_200_00 } }))
    const one = [{ unitPrice: 1_149_00, quantity: 1, gstRule: apparel }]
    expect(totals(one, rules)).toMatchObject({ deliveryFee: 99_00, freeDeliveryShortfall: 350_00, total: 1_248_00, codAvailable: false })
    expect(totals(one, rules, { payment: 'cod' })).toMatchObject({ codFee: 39_00, total: 1_287_00 })
    expect(totals([{ ...one[0]!, quantity: 2 }], rules)).toMatchObject({ deliveryFee: 0, total: 2_298_00 })
  })
})

describe('the seller’s GST state follows the GSTIN', () => {
  it('reads the state from the GSTIN’s first two digits', () => {
    expect(sellerStateCode('29ABCDE1234F1Z5')).toBe('29')
    expect(sellerStateName('29ABCDE1234F1Z5')).toBe('Karnataka')
    expect(sellerStateName(startingSettings.contact.gstin)).toBe('Maharashtra')
    expect(derivedSettings(settingsWith({ contact: { gstin: '07ABCDE1234F1Z5' } })).sellerStateCode).toBe('07')
  })

  it('writes customer care’s hours for their place: inside a sentence, or on a line of their own', () => {
    const hoursOf = (hours: string) => {
      const { hours: inside, hoursAlone } = derivedSettings(settingsWith({ contact: { clientServices: { ...startingSettings.contact.clientServices, hours } } }))
      return [inside, hoursAlone]
    }
    expect(hoursOf('Every day, 9 am to 8 pm IST')).toEqual(['every day, 9 am to 8 pm IST', 'Every day, 9 am to 8 pm IST'])
    expect(hoursOf('Daily, 9 am to 8 pm IST')[0]).toBe('daily, 9 am to 8 pm IST')
    expect(hoursOf('weekdays, 10 am to 6 pm')).toEqual(['weekdays, 10 am to 6 pm', 'Weekdays, 10 am to 6 pm'])
    for (const days of ['Monday to Saturday, 10 am to 7 pm IST', 'Mon–Sat, 10 am to 7 pm', 'Wednesdays, 10 am to noon', 'IST 9 am to 6 pm', '24 hours a day']) expect(hoursOf(days)).toEqual([days, days])
    // The words staff insert from Settings follow it.
    const values = factValues(settingsWith({ contact: { clientServices: { ...startingSettings.contact.clientServices, hours: 'Every day, 9 am to 8 pm IST' } } }))
    expect(values.hours).toBe('every day, 9 am to 8 pm IST')
    expect(withFacts('Our customer care team is available {{hours}}.', values)).toBe('Our customer care team is available every day, 9 am to 8 pm IST.')
    // Where they open a text or a sentence, with a capital: the contact page's Opening hours.
    expect(withFacts('{{hours}}.', values)).toBe('Every day, 9 am to 8 pm IST.')
    expect(withFacts('Please call us. **{{ hours }}**', values)).toBe('Please call us. **Every day, 9 am to 8 pm IST**')
    expect(withFacts('{{phone}}, {{hours}}', values)).toBe(`${startingSettings.contact.clientServices.phone}, every day, 9 am to 8 pm IST`)
  })

  it('keeps the reply times, pickup hours and refund times for the middle of a sentence, however they are typed', () => {
    const promisesFrom = (typed: Partial<SiteSettings['policies']['promises']>) => {
      const { policies } = startingSettings
      return policiesSettingsSchema.parse({ ...policies, promises: { ...policies.promises, ...typed } }).promises
    }
    const typed = {
      whatsappReply: 'Within one hour',
      emailReply: 'Within 1 working day.',
      pickupHours: 'Between 10 am and 6 pm',
      refundWindow: 'Within 5 to 7 working days',
      fastRefundWindow: 'up to 3 working days',
    }
    const promises = promisesFrom(typed)
    expect(promises).toMatchObject({
      whatsappReply: 'within one hour',
      emailReply: 'within 1 working day',
      pickupHours: 'between 10 am and 6 pm',
      refundWindow: '5 to 7 working days',
      fastRefundWindow: '3 working days',
    })
    const values = factValues(settingsWith({ policies: { promises } }))
    expect(withFacts('We reply {{whatsappReply}}. Refunds arrive within {{refundWindow}}.', values)).toBe('We reply within one hour. Refunds arrive within 5 to 7 working days.')
    // Where they open a sentence, with a capital.
    expect(withFacts('{{emailReply}}, you will have our answer.', values)).toBe('Within 1 working day, you will have our answer.')
    // Written for it already, or starting with a name: as typed.
    for (const pickupHours of ['between 10 a.m. and 6 p.m.', 'Monday to Friday, 10 am to 6 pm']) expect(promisesFrom({ pickupHours })).toMatchObject({ pickupHours })
    expect(promisesFrom({})).toEqual(startingSettings.policies.promises)
    // One working day, several working days, whichever was typed.
    const days = (fastRefundWindow: string) => promisesFrom({ fastRefundWindow }).fastRefundWindow
    for (const [as, read] of [
      ['1 working days', '1 working day'],
      ['Within 1 working days', '1 working day'],
      ['1 working day', '1 working day'],
      ['3 working day', '3 working days'],
      ['1 to 2 working day', '1 to 2 working days'],
      ['0 to 1 working days', '0 to 1 working days'],
      ['11 working days', '11 working days'],
    ] as const) expect(days(as), as).toBe(read)
  })

  it('charges CGST and SGST within the seller’s state, IGST elsewhere', () => {
    const karnataka = shopRules(settingsWith({ contact: { gstin: '29ABCDE1234F1Z5' } }))
    const line = [{ unitPrice: 42_500_00, quantity: 1, gstRule: apparel }]
    expect(totals(line, karnataka, { placeOfSupplyStateCode: '29' }).split!.igst).toBe(0)
    expect(totals(line, karnataka, { placeOfSupplyStateCode: '27' }).split!.igst).toBeGreaterThan(0)
    expect(totals(line, STARTING_RULES, { placeOfSupplyStateCode: '27' }).split!.igst).toBe(0)
  })

  it('keeps the seller with an order, so a new GSTIN applies to new orders only', () => {
    const kept = sellerSnapshot(startingSettings.contact)
    expect(kept).toEqual({ legalName: startingSettings.contact.legalName, registeredOffice: startingSettings.contact.registeredOffice, gstin: '27ABCDE1234F1Z5', stateCode: '27' })
    const karnataka = sellerSnapshot(settingsWith({ contact: { gstin: '29ABCDE1234F1Z5' } }).contact)
    expect(orderSeller({ seller: kept }).gstin).toBe('27ABCDE1234F1Z5')
    expect(orderSeller({ seller: karnataka }).stateCode).toBe('29')
    // An order placed before sellers were kept was sold under the starting content, whatever the settings say now.
    expect(orderSeller({ seller: null })).toEqual(kept)
    expect(orderReturnDays({ returnDays: 15 })).toBe(15)
    expect(orderReturnDays({ returnDays: null })).toBe(startingSettings.policies.returnDays)
    // The tax split stored with the order decides, whatever the seller's state is now.
    expect(isInterState({ igst: 100, cgst: 0, sgst: 0, placeOfSupply: '27' }, { stateCode: '27' })).toBe(true)
    expect(isInterState({ igst: 0, cgst: 50, sgst: 50, placeOfSupply: '07' }, { stateCode: '29' })).toBe(false)
    expect(isInterState({ igst: 0, cgst: 0, sgst: 0, placeOfSupply: '07' }, { stateCode: '29' })).toBe(true)
  })
})

describe('refunds and the product page follow the promises', () => {
  it('dates a refund by the window set', () => {
    const windows = { refundWindow: '2 to 4 working days', fastRefundWindow: '1 working day' }
    expect(refundWindow('slow', windows)).toBe('2 to 4 working days')
    // Friday 30 October plus four working days skips Sunday.
    expect(formatWeekdayDate(refundExpectedBy(new Date('2026-10-30T06:30:00Z'), 'slow', windows))).toBe('Wednesday 4 November')
    expect(formatWeekdayDate(refundExpectedBy(new Date('2026-10-30T06:30:00Z'), 'fast', windows))).toBe('Saturday 31 October')
  })

  it('states the delivery, returns and cash-on-delivery words with the values set', () => {
    const settings = settingsWith({
      policies: {
        returnDays: 21,
        freeDeliveryFrom: 1_499_00,
        standardFee: 99_00,
        expressOn: true,
        expressFee: 900_00,
        expressCutoffHour: 11,
        codMaxOrder: 70_000_00,
        codFee: 59_00,
        promises: { ...startingSettings.policies.promises, refundWindow: '2 to 4 working days' },
      },
      delivery: { ...startingSettings.delivery, expressCities: 'Mumbai and Pune', standardDays: { metro: 2, sameState: 3, rest: 6, remote: 9 } },
    })
    const [delivery, returns, cod] = deliveryParagraphs(68_500_00, 'Shirt', settings)
    expect(delivery).toBe(
      'Standard delivery is free on orders of ₹1,499 or more, and ₹99 below that. Orders are dispatched on the next working day. Delivery to most PIN codes takes 2 to 6 working days from dispatch. Express next-day delivery is available in Mumbai and Pune for ₹900 when you order by 11 am.',
    )
    expect(returns).toBe('Free returns within 21 days, with doorstep pickup. Refunds are made to your original payment method after we receive the shirt: within 3 working days for UPI, and within 2 to 4 working days for cards and net banking.')
    expect(cod).toBe('Cash on delivery is available on orders up to ₹70,000, for a fee of ₹59.')
    // Standard delivery free whatever the order, express off and no fee for cash: nothing said of them.
    const plain = settingsWith({ policies: { freeDeliveryFrom: 0, expressOn: false, codFee: 0 } })
    expect(deliveryParagraphs(699_00, 'Shirt', plain)[0]).toBe('Standard delivery is free on every order. Orders are dispatched on the next working day. Delivery to most PIN codes takes 3 to 5 working days from dispatch.')
    expect(deliveryParagraphs(699_00, 'Shirt', plain)[2]).toBe('Cash on delivery is available on orders up to ₹3,000, free of charge.')
  })

  it('counts the days within the home state only where a PIN code has them: all of Delhi is an express city, and all of Assam remote', () => {
    const range = (gstin: string) => {
      const settings = settingsWith({ contact: { gstin }, delivery: { standardDays: { metro: 3, sameState: 1, rest: 5, remote: 7 } } })
      const { deliveryTime } = shippingDetailsNode(settings, 699_00) as unknown as { deliveryTime: { transitTime: { minValue: number; maxValue: number } } }
      return [/takes (.+?) from dispatch/.exec(deliveryParagraphs(699_00, 'Shirt', settings)[0]!)![1], deliveryTime.transitTime.minValue, deliveryTime.transitTime.maxValue]
    }
    expect(range('27ABCDE1234F1Z5')).toEqual(['1 to 5 working days', 1, 7])
    for (const gstin of ['07ABCDE1234F1Z5', '18ABCDE1234F1Z5']) expect(range(gstin)).toEqual(['3 to 5 working days', 3, 7])
    const rules = shopRules(settingsWith({ contact: { gstin: '07ABCDE1234F1Z5' } }))
    expect(zoneFor('110001', '07', rules)).toBe('metro')
    expect(daysByZone(rules)).toEqual({ metro: 3, rest: 5, remote: 7 })
    // Those of the express cities and of the remote areas, while there are any.
    expect(daysByZone({ ...rules, remotePrefixes: [] })).toEqual({ metro: 3, rest: 5 })
    expect(daysByZone({ ...rules, expressPrefixes: [] })).toEqual({ sameState: 3, rest: 5, remote: 7 })
    const nowhereRemote = settingsWith({ delivery: { standardDays: { metro: 3, sameState: 4, rest: 5, remote: 7 }, remotePrefixes: [] } })
    expect(shippingDetailsNode(nowhereRemote, 699_00)).toMatchObject({ deliveryTime: { transitTime: { minValue: 3, maxValue: 5 } } })
  })
})

describe('the refund times written pages state', () => {
  it('names each payment method’s time, and one time once', () => {
    const { promises } = startingSettings.policies
    expect(factValues(startingSettings)).toMatchObject({
      refundTimes: 'within 3 working days for UPI and within 5 to 7 working days for cards and net banking',
      codRefundTimes: 'Within 3 working days to a UPI ID, or within 5 to 7 working days to a bank account',
    })
    const same = settingsWith({ policies: { promises: { ...promises, fastRefundWindow: '5 working days', refundWindow: '5 working days' } } })
    expect(factValues(same)).toMatchObject({ refundTimes: 'within 5 working days', codRefundTimes: 'Within 5 working days' })
  })

  it('names an account in place of the original payment method while cash on delivery is the only one', () => {
    const only = (...on: string[]) => settingsWith({ policies: { payMethods: startingSettings.policies.payMethods.map((way) => ({ ...way, on: on.includes(way.method) })) } })
    expect(factValues(only('cod'))).toMatchObject({
      refundPlace: 'a UPI ID or bank account in your name',
      refundTimes: 'within 3 working days for UPI and within 5 to 7 working days for bank accounts',
    })
    for (const settings of [startingSettings, only('upi', 'cod')]) {
      expect(factValues(settings)).toMatchObject({ refundPlace: 'your original payment method', refundTimes: 'within 3 working days for UPI and within 5 to 7 working days for cards and net banking' })
    }
    // Whichever are on now, the screen names the pages that a change to them reaches.
    for (const settings of [startingSettings, only('cod'), only('upi')]) expect(factsFollowing('policies', 'payMethods', settings)).toEqual(expect.arrayContaining(['paymentMethods', 'refundPlace', 'refundTimes']))
  })
})

describe('the items sold on other return terms', () => {
  it('can be exchanged only while exchanges are offered', () => {
    expect(factValues(startingSettings).limitedReturns).toBe('cannot be returned, or can only be exchanged for another size')
    expect(factValues(settingsWith({ policies: { exchangesOn: false } })).limitedReturns).toBe('cannot be returned')
  })
})

describe('the store’s details everywhere', () => {
  it('names the store, its company and its courier as set', () => {
    const settings = settingsWith({ store: { name: 'Loom & Co' }, contact: { legalName: 'Loom and Company LLP', gstin: '29ABCDE1234F1Z5' } })
    expect(titleTemplate(settings.store.name)).toBe('%s | Loom & Co')
    expect(organizationNode(settings)).toMatchObject({ name: 'Loom & Co', legalName: 'Loom and Company LLP', taxID: '29ABCDE1234F1Z5' })
    const product = { slug: 'x', name: 'The Shirt', fabricLine: 'in cotton', summary: 'A shirt.', side: 'women', price: 100_00, priorPrice: null, rating: null, reviewCount: 0, category: { name: 'Coats' }, fabric: null, colours: [], details: { styleCode: '1', countryOfOrigin: 'India' }, images: [] } as unknown as ProductLdInput
    const offer = (productJsonLd(product, settingsWith({ policies: { returnDays: 15 } })) as Record<string, unknown>).offers as Record<string, Record<string, unknown>>
    expect(offer.hasMerchantReturnPolicy!.merchantReturnDays).toBe(15)
    expect(carriers([{ name: 'Blue Dart', trackingUrl: '', on: true }])[0]).toBe('Blue Dart')
  })

  it('words the description and the default title for the sides open now (SIDES.md §12.4)', () => {
    const main = { description: startingSettings.store.description, title: 'Stitchford: men’s shirts' }
    expect(storeWording(startingSettings)).toEqual(main)
    // Stitchford starts with no words for one side: its own words stand while it sells men's clothing alone.
    expect(storeWording({ ...startingSettings, sides: { women: false, men: true } })).toEqual(main)
    // Words written for one side (Settings, Store details) replace the main ones while only that side is open.
    const written = settingsWith({ store: { oneSide: { description: { men: 'Oxford, linen, poplin and denim shirts for men, cut and sewn in India, from ₹699.' }, titleLine: { men: 'shirts for men' } } } })
    const men = storeWording({ ...written, sides: { women: false, men: true } })
    expect(men.title).toBe('Stitchford: shirts for men')
    expect(men.description).toMatch(/cut and sewn in India/)
    // A side without words of its own keeps the main words, as does the shop with both sides open.
    expect(storeWording({ ...written, sides: { women: true, men: false } })).toEqual(main)
    expect(storeWording({ ...written, sides: { women: true, men: true } })).toEqual(main)
  })

  it('names the office under the wordmark without saying the store’s name twice', () => {
    const brand = brandOf(startingSettings)
    expect(officeNameUnderWordmark(brand, startingSettings.store.officeName)).toBe('office')
    expect(officeNameUnderWordmark(brand, '  Stitchford Back Office ')).toBe('Back Office')
    // Any other name stays whole, and so does a name that is only the store's.
    expect(officeNameUnderWordmark({ ...brand, name: 'Loom & Co', wordmark: 'LOOM' }, 'Back office')).toBe('Back office')
    expect(officeNameUnderWordmark(brand, 'Stitchford')).toBe('Stitchford')
    expect(officeNameUnderWordmark(brand, 'Stitchfords office')).toBe('Stitchfords office')
  })

  // The shop sells men's clothing only (STITCHFORD.md §3): the facts say so whatever the stored sides.
  it('says the shop sells men’s clothing in the side facts, whatever the stored sides', () => {
    const facts = (sides: SiteSettings['sides']) => factValues({ ...startingSettings, sides })
    for (const sides of [{ women: true, men: true }, { women: true, men: false }, { women: false, men: true }]) {
      expect(facts(sides)).toMatchObject({ sidesPhrase: 'men', clothingPhrase: 'men’s clothing' })
    }
  })
})

/** A copy of an object without some of its keys. */
function omit<T extends object>(value: T, keys: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)))
}

describe('a Policies document stored before EMI, gift notes, gift cards, alterations, fittings and careers were taken out (STITCHFORD.md §5, §8)', () => {
  /** As the office saved it then, with an owner's own values beside the starting ones. */
  const older = {
    returnDays: 21,
    alterationDays: 30,
    expressFee: 750_00,
    expressCutoffHour: 13,
    upiMaxPerTransaction: 1_00_000_00,
    codMaxOrder: 3_000_00,
    giftCardFrom: 5_000_00,
    emiMinOrder: 15_000_00,
    emiNoCostMonths: [3, 6],
    emiInterestMonths: [9, 12],
    emiAnnualInterestRate: 0.15,
    promises: {
      noCostEmiBanks: 'HDFC Bank, ICICI Bank, Axis Bank and SBI',
      returnCheckDays: 2,
      refundWindow: '4 to 6 working days',
      fastRefundWindow: '3 working days',
      whatsappReply: 'within the hour during opening times',
      giftNoteCharacters: 200,
      pickupHours: 'between 10 am and 6 pm',
      emailReply: 'within one working day',
      selfShipCap: 500_00,
      damageReportHours: 48,
      faultMonths: 12,
      giftCardValidityMonths: 12,
      alterationTurnaround: 'seven working days',
      fittingLength: 'about half an hour',
      deliveryAttempts: 3,
      careersEmail: 'careers@example.in',
      accessibilityReplyDays: 2,
      inactiveAccountYears: 3,
    },
  }
  const REMOVED = ['alterationDays', 'giftCardFrom', 'emiMinOrder', 'emiNoCostMonths', 'emiInterestMonths', 'emiAnnualInterestRate']
  const REMOVED_PROMISES = ['noCostEmiBanks', 'giftNoteCharacters', 'giftCardValidityMonths', 'alterationTurnaround', 'fittingLength', 'careersEmail']

  it('still parses, keeps every other value and leaves out the ones taken out', () => {
    const parsed = policiesSettingsSchema.parse(older)
    for (const key of REMOVED) expect(parsed).not.toHaveProperty(key)
    for (const key of REMOVED_PROMISES) expect(parsed.promises).not.toHaveProperty(key)
    // Saved before the fees, the express switch, the order limits and checkout's choices too: they take the starting values (STITCHFORD.md §5).
    expect(parsed).toEqual({ ...omit(older, REMOVED), ...STARTING_FEES, ...STARTING_PAY, ...STARTING_ORDERS, ...STARTING_RETURNS, promises: omit(older.promises, REMOVED_PROMISES) })
  })

  it('gives the shop its rules from the values it keeps, with nothing for EMI', () => {
    const rules = shopRules({ ...startingSettings, policies: policiesSettingsSchema.parse(older) })
    expect(rules).toMatchObject({ upiMaxPerTransaction: 1_00_000_00, codMaxOrder: 3_000_00, expressFee: 750_00 })
    expect(Object.keys(rules).filter((key) => /emi/i.test(key))).toEqual([])
  })

  it('is judged only on the values it keeps', () => {
    // EMI lengths both no-cost and with interest were refused before; they are no longer read. Nor is
    // an alteration window, an alteration time, a fitting's length or a careers address, however written.
    expect(policiesSettingsSchema.safeParse({ ...older, emiInterestMonths: [3, 6] }).success).toBe(true)
    expect(policiesSettingsSchema.safeParse({ ...older, alterationDays: -1, promises: { ...older.promises, fittingLength: '', careersEmail: 'not an address' } }).success).toBe(true)
    expect(policiesSettingsSchema.safeParse({ ...older, returnDays: 2 }).success).toBe(false)
  })

  it('offers none of them in the office’s form, and saves the form without them', () => {
    const form = policiesToForm(policiesSettingsSchema.parse(older))
    for (const key of ['alterationDays', 'promises.alterationTurnaround', 'promises.fittingLength', 'promises.careersEmail']) expect(form).not.toHaveProperty(key)
    const saved = policiesSettingsSchema.parse(policiesFromForm(form))
    expect(saved).not.toHaveProperty('alterationDays')
    for (const key of ['alterationTurnaround', 'fittingLength', 'careersEmail']) expect(saved.promises).not.toHaveProperty(key)
  })
})

describe('contact and menus documents stored before the atelier and the services column were taken out (STITCHFORD.md §8)', () => {
  it('still parse, keep every other value and leave out the atelier', () => {
    const older = {
      ...startingSettings.contact,
      atelier: { name: 'Stitchford Atelier', address: '14 Rampart Row, Kala Ghoda, Mumbai 400001', shortAddress: '14 Rampart Row, Kala Ghoda, Mumbai', area: 'Kala Ghoda, Mumbai', city: 'Mumbai' },
    }
    const parsed = contactSettingsSchema.parse(older)
    expect(parsed).not.toHaveProperty('atelier')
    expect(parsed).toEqual(startingSettings.contact)
    // The office's form offers no field for it.
    expect(Object.keys(contactToForm(parsed)).filter((key) => key.startsWith('atelier'))).toEqual([])
  })

  it('still parse a menus document with the desktop menu’s services column, and leave the column out', () => {
    const older = {
      ...startingSettings.menus,
      services: [
        { label: 'Free sleeve and hem alterations', href: '/services/fittings#alterations' },
        { label: 'Book a fitting', href: '/services/fittings#book' },
      ],
    }
    const parsed = menusSettingsSchema.parse(older)
    expect(parsed).not.toHaveProperty('services')
    expect(parsed).toEqual(startingSettings.menus)
  })
})

/** The money rules a Policies document saved before them starts with (src/theme/store.ts). */
const STARTING_FEES = { freeDeliveryFrom: 999_00, standardFee: 79_00, expressOn: false, codFee: 49_00 }

/** The order limits, stock messages and checkout's choices, as the shop did without them. */
/** Returns as they always were: free, collected at the door, exchanged at the pickup, Sale items like any other. */
const STARTING_RETURNS = { returnFee: 0, returnsBy: 'pickup', firstPickupDay: 1, packing: STARTING_PACKING, exchangesOn: true, exchangeHandover: 'pickup', saleReturns: 'policy', percentOffShown: false, returnReasons: STARTING_RETURN_REASONS }

const STARTING_ORDERS = {
  remoteFee: null,
  expressFreeFrom: null,
  minOrder: 0,
  maxPerItem: 5,
  maxItems: null,
  lowStockShown: true,
  lowStockSize: 2,
  lowStockProduct: 3,
  officeLowStock: 3,
  notifyOn: true,
  deliveryNotesOn: false,
  newsletterTickOn: true,
  gstinOn: true,
  guestOn: true,
  reviewsOn: true,
  customerCancelOn: false,
}

/** The ways to pay, cash on delivery's other rules and the time items are held, for a document saved before them. */
const STARTING_PAY = {
  payMethods: [
    { method: 'upi', on: true },
    { method: 'card', on: true },
    { method: 'netbanking', on: true },
    { method: 'cod', on: true },
  ],
  codMinOrder: 0,
  codExcludedPins: [],
  codCheck: 'none',
  holdMinutes: 15,
}

describe('the money rules in a Policies document (STITCHFORD.md §5)', () => {
  const current = startingSettings.policies

  it('start at free delivery from ₹999, ₹79 below it, express off, cash on delivery to ₹3,000 for ₹49, and 15-day returns', () => {
    expect(current).toMatchObject({ ...STARTING_FEES, expressFee: 149_00, codMaxOrder: 3_000_00, upiMaxPerTransaction: 1_00_000_00, returnDays: 15 })
    expect(STARTING_RULES).toMatchObject({ ...STARTING_FEES, expressFee: 149_00, codMaxOrder: 3_000_00 })
  })

  it('fill in the starting fees for a document saved without them, and keep a document’s own', () => {
    const { freeDeliveryFrom, standardFee, expressOn, codFee, ...before } = current
    expect(policiesSettingsSchema.parse(before)).toEqual(current)
    void [freeDeliveryFrom, standardFee, expressOn, codFee]
    const own = { ...current, freeDeliveryFrom: 1_499_00, standardFee: 99_00, expressOn: true, codFee: 0 }
    expect(policiesSettingsSchema.parse(own)).toEqual(own)
  })

  it('refuse a fee, threshold or switch the form sends empty, under its own name, rather than save the starting value', () => {
    // A cleared field once saved ₹999, ₹79 or ₹49 that nobody typed: the starting values are only
    // for a stored document that has no such key at all.
    const form = policiesToForm(current)
    const cleared = (name: string) => policiesSettingsSchema.safeParse(policiesFromForm({ ...form, [name]: '' })).error?.issues.map((i) => [i.path.join('.'), i.message])
    expect(cleared('freeDeliveryFrom')).toEqual([['freeDeliveryFrom', 'Enter the order value for free delivery in rupees.']])
    expect(cleared('standardFee')).toEqual([['standardFee', 'Enter the standard delivery fee in rupees.']])
    expect(cleared('codFee')).toEqual([['codFee', 'Enter the cash on delivery fee in rupees.']])
    expect(cleared('expressOn')).toEqual([['expressOn', 'Choose whether express delivery is offered.']])
    // As every other amount on the screen is.
    expect(cleared('expressFee')).toEqual([['expressFee', 'Enter the express delivery fee in rupees.']])
    // A key there with no value is refused; a key not there at all is the older document's.
    expect(policiesSettingsSchema.safeParse({ ...current, standardFee: undefined }).success).toBe(false)
    const { standardFee, ...withoutIt } = current
    expect(policiesSettingsSchema.parse(withoutIt).standardFee).toBe(standardFee)
  })

  it('refuse a fee or threshold out of range, in plain words', () => {
    const problem = (change: Record<string, unknown>) => policiesSettingsSchema.safeParse({ ...current, ...change }).error?.issues[0]?.message
    expect(problem({ standardFee: 1_001_00 })).toBe('Enter no more than ₹1,000 for the standard delivery fee.')
    expect(problem({ codFee: -1 })).toBe('Enter ₹0 or more for the cash on delivery fee.')
    expect(problem({ freeDeliveryFrom: 1_00_001_00 })).toBe('Enter no more than ₹1,00,000 for the order value for free delivery.')
    expect(problem({ expressOn: 'yes' })).toBe('Choose whether express delivery is offered.')
    expect(problem({ codMaxOrder: 5_00_001_00 })).toBe('Enter no more than ₹5,00,000 for the maximum cash on delivery order.')
    expect(problem({ returnDays: 6 })).toBe('Enter at least 7 for the days to return.')
  })
})

describe('policies that contradict each other or themselves', () => {
  const problems = ({ promises = {}, ...change }: Partial<Omit<SiteSettings['policies'], 'promises'>> & { promises?: Partial<SiteSettings['policies']['promises']> } = {}) => {
    const { policies } = startingSettings
    return policiesProblems({ ...policies, ...change, promises: { ...policies.promises, ...promises } })
  }

  it('are a return checked after its refund is promised, whichever refund is sooner', () => {
    expect(problems()).toEqual({})
    // As long as the refund takes is no contradiction: a refund to UPI is immediate once issued.
    expect(problems({ promises: { returnCheckDays: 3 } })).toEqual({})
    expect(problems({ promises: { returnCheckDays: 4 } })).toEqual({
      'promises.returnCheckDays': 'Refunds to UPI are promised within 3 working days of receiving the item, and this includes checking it. Enter 3 or fewer, or increase the refund time.',
    })
    expect(problems({ promises: { fastRefundWindow: '1 working day' } })).toEqual({
      'promises.returnCheckDays': 'Refunds to UPI are promised within 1 working day of receiving the item, and this includes checking it. Enter 1, or increase the refund time.',
    })
    expect(problems({ promises: { returnCheckDays: 9, refundWindow: '5 to 7 working days', fastRefundWindow: '8 working days' } })).toEqual({
      'promises.returnCheckDays': 'Refunds to cards and banks are promised within 5 to 7 working days of receiving the item, and this includes checking it. Enter 7 or fewer, or increase the refund time.',
    })
  })

  it('are a refund time of no days, or one that does not run from the shorter time to the longer', () => {
    const [bank, upi] = ['the refund time to cards and banks', 'the refund time to UPI']
    const noDays = (what: string) => `Enter at least 1 working day for ${what}.`
    const backwards = (what: string) => `Enter ${what} from the shorter time to the longer, for example 5 to 7 working days.`
    // The days to check a return are not set against a time that is refused.
    for (const none of ['0 working days', '0 to 2 working days']) {
      expect(problems({ promises: { fastRefundWindow: none } }), none).toEqual({ 'promises.fastRefundWindow': noDays(upi) })
      expect(problems({ promises: { refundWindow: none } }), none).toEqual({ 'promises.refundWindow': noDays(bank) })
    }
    for (const range of ['10 to 7 working days', '10–7 working days', '7 to 7 working days']) {
      expect(problems({ promises: { refundWindow: range } }), range).toEqual({ 'promises.refundWindow': backwards(bank) })
    }
    expect(problems({ promises: { fastRefundWindow: '3 to 2 working days', refundWindow: '0 working days' } })).toEqual({ 'promises.fastRefundWindow': backwards(upi), 'promises.refundWindow': noDays(bank) })
    for (const time of ['2 to 3 working days', '9 to 10 working days', '24 hours to 3 working days']) expect(problems({ promises: { fastRefundWindow: time } }), time).toEqual({})
  })

  it('are a minimum order above the most a payment method takes, while that method is offered', () => {
    expect(problems({ minOrder: 3_000_00 })).toEqual({})
    const codOutOfReach = { minOrder: 'Cash on delivery is offered on orders up to ₹3,000, less than this minimum. Enter ₹3,000 or less, increase its maximum, or turn it off.' }
    expect(problems({ minOrder: 3_500_00 })).toEqual(codOutOfReach)
    expect(problems({ minOrder: 3_500_00, codMaxOrder: 5_000_00 })).toEqual({})
    const without = (off: string) => startingSettings.policies.payMethods.map((way) => ({ ...way, on: way.method !== off }))
    expect(problems({ minOrder: 3_500_00, payMethods: without('cod') })).toEqual({})
    expect(problems({ minOrder: 3_500_00, payMethods: without('cod'), upiMaxPerTransaction: 2_000_00 })).toEqual({
      minOrder: 'UPI is offered on orders up to ₹2,000, less than this minimum. Enter ₹2,000 or less, increase its maximum, or turn it off.',
    })
  })
})

describe('the settings forms', () => {
  it('reads numbers, rupees and lists as staff type them', () => {
    expect(wholeNumber(' 30 ')).toBe(30)
    expect(wholeNumber('')).toBeUndefined()
    expect(wholeNumber('thirty')).toBeNaN()
    expect(wholeNumber('1,5')).toBeNaN()
    expect(paiseFrom('₹ 1,00,000')).toBe(1_00_000_00)
    expect(paiseFrom('750.5')).toBe(750_50)
    expect(paiseFrom('Rs. 1,750')).toBe(1_750_00)
    expect(paiseFrom('7.5.0')).toBeNaN()
    // A decimal comma: never a hundred times the amount.
    expect(paiseFrom('750,50')).toBeNaN()
    expect(paiseFrom('')).toBeUndefined()
    expect(rupeesText(1_00_000_00)).toBe('1,00,000')
    expect(rupeesText(750_50)).toBe('750.50')
    expect(listFrom('400, 110\n121;  560')).toEqual(['400', '110', '121', '560'])
  })

  it('round-trips every settings screen to the very settings it shows', () => {
    expect(storeSettingsSchema.parse(storeFromForm(storeToForm(startingSettings.store)))).toEqual(startingSettings.store)
    expect(contactSettingsSchema.parse(contactFromForm(contactToForm(startingSettings.contact)))).toEqual(startingSettings.contact)
    expect(policiesSettingsSchema.parse(policiesFromForm(policiesToForm(startingSettings.policies)))).toEqual(startingSettings.policies)
    expect(deliverySettingsSchema.parse(deliveryFromForm(deliveryToForm(startingSettings.delivery)))).toEqual(startingSettings.delivery)
    // Amounts in rupees, the express switch as on or off; nothing for EMI, which is not offered (STITCHFORD.md §5).
    expect(policiesToForm(startingSettings.policies)).toMatchObject({
      freeDeliveryFrom: '999',
      standardFee: '79',
      expressOn: 'off',
      expressFee: '149',
      codMaxOrder: '3,000',
      codFee: '49',
      upiMaxPerTransaction: '1,00,000',
    })
    const form = policiesToForm(startingSettings.policies)
    expect(policiesSettingsSchema.parse(policiesFromForm({ ...form, expressOn: 'on' })).expressOn).toBe(true)
    // A switch left unanswered is refused rather than read as off.
    expect(policiesSettingsSchema.safeParse(policiesFromForm({ ...form, expressOn: '' })).error?.issues[0]).toMatchObject({ path: ['expressOn'], message: 'Choose whether express delivery is offered.' })
    expect(Object.keys(policiesToForm(startingSettings.policies)).filter((name) => /emi/i.test(name))).toEqual([])
  })

  it('leaves the WhatsApp number alone while WhatsApp is not offered: one typed only in part goes, a whole one is kept', () => {
    const whatsapp = (on: string, phone: string) => {
      const result = contactSettingsSchema.safeParse(contactFromForm({ ...contactToForm(startingSettings.contact), 'whatsapp.on': on, 'whatsapp.phone': phone }))
      return result.success ? result.data.whatsapp : result.error.issues.map((issue) => issue.path.join('.'))
    }
    // The field is off the screen then, so nothing in it may stop the save (or be said beside a field nobody sees).
    expect(whatsapp('off', '+91 98')).toEqual({ on: false, phone: '' })
    expect(whatsapp('off', '')).toEqual({ on: false, phone: '' })
    expect(whatsapp('off', '+91 98200 04180')).toEqual({ on: false, phone: '+91 98200 04180' })
    expect(whatsapp('on', '+91 98')).toEqual(['whatsapp.phone'])
    expect(whatsapp('on', '+91 98200 04180')).toEqual({ on: true, phone: '+91 98200 04180' })
  })

  it('puts a problem with one item of a list under the list’s field', () => {
    expect(errorsByField({ 'expressPrefixes.2': 'Enter only the first 2 to 6 digits of each PIN code.', 'expressPrefixes.4': 'Other', returnDays: 'Enter the days.' })).toEqual({
      expressPrefixes: 'Enter only the first 2 to 6 digits of each PIN code.',
      returnDays: 'Enter the days.',
    })
  })
})

describe('which facts follow a setting (Pages that use this value)', () => {
  it('finds the facts a value changes, phrases included', () => {
    expect(factsFollowing('policies', 'returnDays')).toEqual(['returnDays', 'returnsPromise', 'returnsPhrase', 'returnsAndExchanges', 'returnPolicy', 'fitHelp', 'saleReturnsPhrase'])
    expect(factsFollowing('policies', 'exchangeHandover')).toEqual(['fitHelp', 'exchangeDelivery'])
    expect(factsFollowing('policies', 'expressCutoffHour')).toEqual(['expressCutoff'])
    // The phrases that word the free-delivery rule follow both of its settings.
    expect(factsFollowing('policies', 'freeDeliveryFrom')).toEqual(['freeDeliveryFrom', 'freeDeliveryPromise', 'freeDelivery', 'deliveryCharges'])
    expect(factsFollowing('policies', 'standardFee')).toEqual(['deliveryFee', 'freeDeliveryPromise', 'freeDelivery', 'deliveryCharges'])
    // {{cashOnDelivery}} words the cash on delivery terms from both: "free" at a fee of ₹0, "not available" at a limit of ₹0.
    expect(factsFollowing('policies', 'codFee')).toEqual(['codFee', 'cashOnDelivery', 'cashOnDeliveryListed'])
    expect(factsFollowing('policies', 'codMaxOrder')).toEqual(['paymentMethods', 'codMax', 'cashOnDelivery', 'cashOnDeliveryListed'])
    // The telephone couriers ask for is customer care's until parcels have one of their own.
    expect(factsFollowing('contact', 'clientServices.phone')).toEqual(['returnAddress', 'phone', 'phoneHref', 'phoneLink', 'whatsappHref'])
    expect(factsFollowing('contact', 'gstin')).toEqual(['gstin', 'homeState', 'homeStateArea', 'standardTimes'])
    expect(factsFollowing('delivery', 'expressPrefixes')).toEqual(['homeStateArea', 'standardTimes'])
    expect(factsFollowing('delivery', 'expressCities')).toEqual(['expressCities', 'standardTimes'])
    expect(factsFollowing('store', 'name')).toEqual(['name', 'returnAddress'])
  })

  it('works out the facts for every value of every settings screen, a number set to 0 included, without failing', () => {
    // "Pages that use this value" tries each number at 0 too (the free-delivery phrases change only there).
    const paths = (value: unknown, prefix = ''): string[] =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.entries(value).flatMap(([key, inner]) => paths(inner, prefix ? `${prefix}.${key}` : key))
        : [prefix]
    for (const group of ['store', 'contact', 'policies', 'delivery'] as const) {
      for (const path of paths(startingSettings[group])) expect(() => factsFollowing(group, path), `${group} ${path}`).not.toThrow()
    }
  })

  it('puts the express facts under the express switch: their words stop being true when it goes off', () => {
    // Their values do not change with the switch, so they were once listed under nothing.
    expect(factsFollowing('policies', 'expressOn')).toEqual(expect.arrayContaining(['expressFee', 'expressCutoff']))
    expect(factsFollowing('policies', 'expressOn', { ...startingSettings, policies: { ...startingSettings.policies, expressOn: true } })).toEqual(
      expect.arrayContaining(['expressFee', 'expressCutoff']),
    )
    expect(factsFollowing('policies', 'returnDays')).not.toContain('expressFee')
  })
})

describe('the verification codes', () => {
  const codes = (google: string, meta: string) => storeSettingsSchema.safeParse({ ...startingSettings.store, verification: { google, meta } })
  const GOOGLE = 'abcDEF123456789012345678901234567890-_xyz12'
  const META = 'a1b2c3d4e5f6g7h8i9j0a1b2c3d4e5'

  it('are taken as the code or from the whole tag, however its quotes and order', () => {
    expect(codes(` ${GOOGLE} `, META).data?.verification).toEqual({ google: GOOGLE, meta: META })
    expect(codes(`<meta name="google-site-verification" content="${GOOGLE}" />`, `<meta content='${META}' name='facebook-domain-verification'>`).data?.verification).toEqual({ google: GOOGLE, meta: META })
    expect(codes('', '').data?.verification).toEqual({ google: '', meta: '' })
  })

  it('are refused in any other form', () => {
    for (const wrong of ['short', 'https://example.com/a-page-of-the-site', `${GOOGLE}"><script>`]) {
      const answer = codes(wrong, '')
      expect(answer.success, wrong).toBe(false)
      expect(answer.error?.issues[0]?.message).toMatch(/^Enter the code from Google/)
    }
  })
})
