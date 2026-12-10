import { describe, expect, it } from 'vitest'
import { methodAvailability } from '@/app/(checkout)/checkout/PaymentOptions'
import { carriers } from '@/lib/admin-orders'
import { formatWeekdayDate } from '@/lib/dates'
import { deliveryOptions, dispatchDate, isExpressEligible, zoneFor } from '@/lib/delivery'
import { emiPlans, noCostEmiFrom } from '@/lib/emi'
import { isInterState, orderReturnDays, orderSeller, sellerSnapshot } from '@/lib/invoice'
import { titleTemplate } from '@/lib/metadata'
import { orderTotals } from '@/lib/order-summary'
import { totals } from '@/lib/pricing'
import { deliveryParagraphs } from '@/lib/product-page'
import { refundExpectedBy, refundWindow } from '@/lib/refunds'
import { emiMonthsOffered, longestNoCostMonths, shopRules, STARTING_RULES } from '@/lib/shop-rules'
import { factValues } from '@/lib/site/facts'
import { factsFollowing } from '@/lib/site/setting-facts'
import {
  brandOf,
  contactSettingsSchema,
  deliverySettingsSchema,
  derivedSettings,
  officeNameUnderWordmark,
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
  monthsFrom,
  paiseFrom,
  policiesFromForm,
  policiesToForm,
  rateFrom,
  rateText,
  rupeesText,
  storeFromForm,
  storeToForm,
  wholeNumber,
} from '@/lib/site/settings-forms'
import { startingSettings } from '@/lib/site/starting-settings'
import { organizationNode, productJsonLd, type ProductLdInput } from '@/lib/structured-data'

/*
 * The store's settings passed into the shop's pure functions (delivery, EMI, pricing and totals, the
 * payment limits, refunds, the GST state from the GSTIN, the product page's delivery words,
 * structured data), and the office's settings forms (rupees, rates, months and lists as typed, back
 * into documents the schemas accept). The starting settings give today's shop; every test then
 * changes one value and sees the shop follow it.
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
  it('offers express where the prefixes say, at the fee set', () => {
    const rules = shopRules(settingsWith({ delivery: { ...startingSettings.delivery, expressPrefixes: ['380', '400'], remotePrefixes: ['18'] }, policies: { expressFee: 900_00 } }))
    expect(isExpressEligible('380015', rules)).toBe(true)
    expect(isExpressEligible('560001', rules)).toBe(false)
    const [, express] = deliveryOptions('380015', '24', mondayTen, rules)
    expect(express).toMatchObject({ method: 'express', fee: 900_00 })
    expect(deliveryOptions('560001', '29', mondayTen, rules)).toHaveLength(1)
  })

  it('dispatches by the cut-off hour set', () => {
    const elevenAm = shopRules(settingsWith({ policies: { expressCutoffHour: 11 } }))
    expect(formatWeekdayDate(dispatchDate(mondayTen, elevenAm))).toBe('Monday 26 October')
    expect(formatWeekdayDate(dispatchDate(mondayNoon, elevenAm))).toBe('Tuesday 27 October')
    expect(formatWeekdayDate(dispatchDate(mondayNoon, STARTING_RULES))).toBe('Monday 26 October')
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
    const [standard] = deliveryOptions('570001', '29', mondayTen, rules)
    expect(formatWeekdayDate(standard!.arrives)).toBe('Friday 30 October')
  })
})

describe('EMI, the payment limits and totals follow the Policies settings', () => {
  it('offers EMI from the smallest order set, over the months set, at the rate set', () => {
    const terms = { ...STARTING_RULES, emiMinOrder: 70_000_00, emiNoCostMonths: [3], emiInterestMonths: [6, 12], emiAnnualInterestRate: 0.12 }
    expect(noCostEmiFrom(68_500_00, terms)).toBeNull()
    expect(noCostEmiFrom(88_300_00, terms)).toBe(29_434_00)
    const plans = emiPlans(88_300_00, terms)
    expect(plans.map((p) => [p.months, p.noCost])).toEqual([
      [3, true],
      [6, false],
      [12, false],
    ])
    expect(plans[1]!.total).toBeGreaterThan(88_300_00)
    expect(emiMonthsOffered(terms)).toEqual([3, 6, 12])
    expect(longestNoCostMonths(terms)).toBe(3)
  })

  it('allows UPI, cash on delivery and EMI within the limits set, at checkout and once the order is placed', () => {
    const rules = shopRules(settingsWith({ policies: { upiMaxPerTransaction: 60_000_00, codMaxOrder: 70_000_00, emiMinOrder: 70_000_00 } }))
    const t = totals([{ unitPrice: 68_500_00, quantity: 1, gstRule: apparel }], rules)
    expect(t).toMatchObject({ upiAvailable: false, codAvailable: true, emiFrom: null })
    expect(methodAvailability(68_500_00, true, rules)).toEqual({ upi: false, card: true, netbanking: true, emi: false, cod: true })
    expect(methodAvailability(68_500_00, false, rules).cod).toBe(false)
    expect(orderTotals({ subtotal: 68_500_00, deliveryFee: 0, taxTotal: 7_339_29, total: 68_500_00, lines: [{ quantity: 1 }] }, rules)).toMatchObject({ upiAvailable: false, codAvailable: true })
  })
})

describe('the seller’s GST state follows the GSTIN', () => {
  it('reads the state from the GSTIN’s first two digits', () => {
    expect(sellerStateCode('29ABCDE1234F1Z5')).toBe('29')
    expect(sellerStateName('29ABCDE1234F1Z5')).toBe('Karnataka')
    expect(sellerStateName(startingSettings.contact.gstin)).toBe('Maharashtra')
    expect(derivedSettings(settingsWith({ contact: { gstin: '07ABCDE1234F1Z5' } })).sellerStateCode).toBe('07')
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
      policies: { returnDays: 15, expressFee: 900_00, expressCutoffHour: 11, codMaxOrder: 70_000_00, promises: { ...startingSettings.policies.promises, refundWindow: '2 to 4 working days' } },
      delivery: { ...startingSettings.delivery, expressCities: 'Mumbai and Pune', standardDays: { metro: 2, sameState: 3, rest: 6, remote: 9 } },
    })
    const [delivery, returns, cod] = deliveryParagraphs(68_500_00, 'Coat', settings)
    expect(delivery).toBe('Free delivery across India, in 2 to 6 working days to most PIN codes. Express next-day delivery is available in Mumbai and Pune for ₹900 when you order by 11 am.')
    expect(returns).toBe('Free returns within 15 days, with doorstep pickup. We refund to your original payment method within 2 to 4 working days of receiving the coat.')
    expect(cod).toBe('Cash on delivery is available on orders up to ₹70,000.')
  })
})

describe('the store’s details everywhere', () => {
  it('names the store, its company and its courier as set', () => {
    const settings = settingsWith({ store: { name: 'Loom & Co' }, contact: { legalName: 'Loom and Company LLP', gstin: '29ABCDE1234F1Z5' } })
    expect(titleTemplate(settings.store.name)).toBe('%s | Loom & Co')
    expect(organizationNode(settings)).toMatchObject({ name: 'Loom & Co', legalName: 'Loom and Company LLP', taxID: '29ABCDE1234F1Z5' })
    const product = { slug: 'x', name: 'The Coat', fabricLine: 'in wool', summary: 'A coat.', side: 'women', price: 100_00, compareAtPrice: null, rating: null, reviewCount: 0, category: { name: 'Coats' }, fabric: null, colours: [], details: { styleCode: '1', countryOfOrigin: 'India' }, images: [] } as unknown as ProductLdInput
    const offer = (productJsonLd(product, settingsWith({ policies: { returnDays: 15 } })) as Record<string, unknown>).offers as Record<string, Record<string, unknown>>
    expect(offer.hasMerchantReturnPolicy!.merchantReturnDays).toBe(15)
    expect(carriers('Blue Dart')[0]).toBe('Blue Dart')
  })

  it('words the description and the default title for the sides open now (SIDES.md §12.4)', () => {
    const main = { description: startingSettings.store.description, title: 'monocuff: men’s shirts' }
    expect(storeWording(startingSettings)).toEqual(main)
    // monocuff starts with no words for one side: its own words stand while it sells men's shirts alone.
    expect(storeWording({ ...startingSettings, sides: { women: false, men: true } })).toEqual(main)
    // Words written for one side (Settings, Store details) replace the main ones while only that side is open.
    const written = settingsWith({ store: { oneSide: { description: { men: 'Oxford, linen, poplin and denim shirts for men, cut and sewn in India, from ₹699.' }, titleLine: { men: 'shirts for men' } } } })
    const men = storeWording({ ...written, sides: { women: false, men: true } })
    expect(men.title).toBe('monocuff: shirts for men')
    expect(men.description).toMatch(/cut and sewn in India/)
    // A side without words of its own keeps the main words, as does the shop with both sides open.
    expect(storeWording({ ...written, sides: { women: true, men: false } })).toEqual(main)
    expect(storeWording({ ...written, sides: { women: true, men: true } })).toEqual(main)
  })

  it('names the office under the wordmark without saying the store’s name twice', () => {
    const brand = brandOf(startingSettings)
    expect(officeNameUnderWordmark(brand, startingSettings.store.officeName)).toBe('office')
    expect(officeNameUnderWordmark(brand, '  Monocuff Back Office ')).toBe('Back Office')
    // Any other name stays whole, and so does a name that is only the store's.
    expect(officeNameUnderWordmark({ name: 'Loom & Co', wordmark: 'LOOM' }, 'Back office')).toBe('Back office')
    expect(officeNameUnderWordmark(brand, 'monocuff')).toBe('monocuff')
    expect(officeNameUnderWordmark(brand, 'monocuffs office')).toBe('monocuffs office')
  })

  it('says who the shop sells to in the side facts', () => {
    const facts = (sides: SiteSettings['sides']) => factValues({ ...startingSettings, sides })
    expect(facts({ women: true, men: true })).toMatchObject({ sidesPhrase: 'women and men', clothingPhrase: 'women’s and men’s clothing' })
    expect(facts({ women: true, men: false })).toMatchObject({ sidesPhrase: 'women', clothingPhrase: 'women’s clothing' })
    expect(facts({ women: false, men: true })).toMatchObject({ sidesPhrase: 'men', clothingPhrase: 'men’s clothing' })
  })
})

describe('the settings forms', () => {
  it('reads numbers, rupees, rates, months and lists as staff type them', () => {
    expect(wholeNumber(' 30 ')).toBe(30)
    expect(wholeNumber('')).toBeUndefined()
    expect(wholeNumber('thirty')).toBeNaN()
    expect(paiseFrom('₹ 1,00,000')).toBe(1_00_000_00)
    expect(paiseFrom('750.5')).toBe(750_50)
    expect(paiseFrom('Rs. 750')).toBe(750_00)
    expect(paiseFrom('7.5.0')).toBeNaN()
    expect(paiseFrom('')).toBeUndefined()
    expect(rupeesText(1_00_000_00)).toBe('1,00,000')
    expect(rupeesText(750_50)).toBe('750.50')
    expect(rateFrom('15')).toBe(0.15)
    expect(rateFrom('12.5%')).toBe(0.125)
    expect(rateFrom('a lot')).toBeNaN()
    expect(rateText(0.15)).toBe('15')
    expect(rateText(0.125)).toBe('12.5')
    expect(listFrom('400, 110\n121;  560')).toEqual(['400', '110', '121', '560'])
    expect(monthsFrom('6,3,6')).toEqual([3, 6])
  })

  it('round-trips every settings screen to the very settings it shows', () => {
    expect(storeSettingsSchema.parse(storeFromForm(storeToForm(startingSettings.store)))).toEqual(startingSettings.store)
    expect(contactSettingsSchema.parse(contactFromForm(contactToForm(startingSettings.contact)))).toEqual(startingSettings.contact)
    expect(policiesSettingsSchema.parse(policiesFromForm(policiesToForm(startingSettings.policies)))).toEqual(startingSettings.policies)
    expect(deliverySettingsSchema.parse(deliveryFromForm(deliveryToForm(startingSettings.delivery)))).toEqual(startingSettings.delivery)
    // Amounts in rupees, the rate in per cent, months as a list.
    expect(policiesToForm(startingSettings.policies)).toMatchObject({ expressFee: '750', upiMaxPerTransaction: '1,00,000', emiAnnualInterestRate: '15', emiNoCostMonths: '3,6' })
  })

  it('puts a problem with one item of a list under the list’s field', () => {
    expect(errorsByField({ 'expressPrefixes.2': 'Write each PIN code prefix as 2 to 6 digits.', 'expressPrefixes.4': 'Other', returnDays: 'Enter the days.' })).toEqual({
      expressPrefixes: 'Write each PIN code prefix as 2 to 6 digits.',
      returnDays: 'Enter the days.',
    })
  })
})

describe('which facts follow a setting (Pages that state this)', () => {
  it('finds the facts a value changes, phrases included', () => {
    expect(factsFollowing('policies', 'returnDays')).toEqual(['returnDays'])
    expect(factsFollowing('policies', 'expressCutoffHour')).toEqual(['expressCutoff'])
    expect(factsFollowing('contact', 'clientServices.phone')).toEqual(['phone', 'phoneHref', 'phoneLink', 'whatsappHref'])
    expect(factsFollowing('contact', 'gstin')).toEqual(['gstin', 'homeState', 'standardTimes'])
    expect(factsFollowing('delivery', 'expressCities')).toEqual(['expressCities', 'standardTimes'])
    expect(factsFollowing('delivery', 'expressPrefixes')).toEqual([])
    expect(factsFollowing('store', 'name')).toEqual(['name'])
  })
})
