/**
 * The store's rules that the shop's sums and promises follow: delivery (its fees and the free
 * delivery threshold, express when it is switched on, its PIN codes, fee and cut-off, standard days,
 * remote areas), the payment limits and the cash on delivery fee, the seller's GST state (CGST +
 * SGST within it, IGST elsewhere) and the GST on clothing. They are live settings, edited in the office (Settings, Policies
 * and Delivery; Contact and legal for the GSTIN), so the pure functions that use them
 * (src/lib/delivery, pricing, order-summary) take them as an argument rather than reading
 * src/theme/store.ts.
 *
 * Server code gets them with `shopRules(await getSettings())`; a Client Component receives them as a
 * prop from its server parent. Plain data, safe to send to the browser.
 */

import type { ClothingGst } from './gst'
import type { Paise } from './money'
import { offeredMethods, type PayMethod } from './pay-methods'
import { sellerStateCode, type PoliciesSettings, type SiteSettings } from './site/settings'
import { startingSettings } from './site/starting-settings'
import type { Holiday } from './working-days'

export type DeliveryZone = 'metro' | 'sameState' | 'rest' | 'remote'

export interface ShopRules {
  /** The seller's GST state code, from the GSTIN's first two digits ("27" for Maharashtra). */
  sellerStateCode: string
  /** GST on clothing: the price limit, the two rates and the next change (src/lib/gst.ts). */
  clothingGst: ClothingGst
  /** Standard delivery is free when the goods, after any discount, come to this or more; below it, it costs `standardFee` (GST inclusive). */
  freeDeliveryFrom: Paise
  standardFee: Paise
  /**
   * Next-day express delivery, offered only while `expressOn`: its price (GST inclusive), the hour
   * express orders must be placed by to be dispatched the same day (IST) and its PIN code prefixes.
   */
  expressOn: boolean
  expressFee: Paise
  expressCutoffHour: number
  expressPrefixes: readonly string[]
  /** PIN code prefixes treated as remote. */
  remotePrefixes: readonly string[]
  /** Working days from dispatch for standard delivery, by zone. */
  standardDays: Readonly<Record<DeliveryZone, number>>
  /** Charged in place of `standardFee` at a remote PIN code; null for the same fee everywhere. */
  remoteFee: Paise | null
  /** Express is free when the goods come to this or more; null never. */
  expressFreeFrom: Paise | null
  /** Working days (src/lib/working-days.ts), and how long a standard order takes to prepare. */
  dispatchDays: readonly number[]
  courierDays: readonly number[]
  holidays: readonly Holiday[]
  prepareDays: number
  /** With no days to prepare, orders placed before this hour (IST) are dispatched the same day. */
  dispatchCutoffHour: number
  /** PIN codes, or their first digits, the shop does not deliver to. */
  notServed: readonly string[]
  /** The most of one item in an order, of all items together (null: no limit), and the smallest order (₹0: any). */
  maxPerItem: number
  maxItems: number | null
  minOrder: Paise
  /** The ways to pay that are offered, in the order customers see them; one left out is nowhere, and refused. */
  payMethods: readonly PayMethod[]
  /** The largest payment by UPI, and the largest and smallest order paid in cash on delivery (before its fee). */
  upiMaxPerTransaction: Paise
  codMaxOrder: Paise
  codMinOrder: Paise
  /** PIN codes, or their first digits, without cash on delivery (`codAtPin`). */
  codExcludedPins: readonly string[]
  /** Which orders paid that way are confirmed with the customer before packing. */
  codCheck: PoliciesSettings['codCheck']
  /** How long an order waiting for its payment keeps its items, in minutes. */
  holdMinutes: number
  /** Added to an order paid in cash on delivery (GST inclusive). */
  codFee: Paise
  /** How Sale items can be returned, and whether exchanges are offered (src/lib/return-terms.ts, itemReturns). */
  saleReturns: PoliciesSettings['saleReturns']
  exchangesOn: boolean
}

/** The rules from the store's settings. */
export function shopRules(settings: Pick<SiteSettings, 'contact' | 'policies' | 'delivery'>): ShopRules {
  const { policies: p, delivery: d } = settings
  return {
    sellerStateCode: sellerStateCode(settings.contact.gstin),
    clothingGst: structuredClone(settings.contact.clothingGst),
    freeDeliveryFrom: p.freeDeliveryFrom,
    standardFee: p.standardFee,
    remoteFee: p.remoteFee,
    expressOn: p.expressOn,
    // Free from ₹0 is free for every order, and is said so wherever the fee is.
    expressFee: p.expressFreeFrom === 0 ? 0 : p.expressFee,
    expressFreeFrom: p.expressFreeFrom,
    expressCutoffHour: p.expressCutoffHour,
    expressPrefixes: [...d.expressPrefixes],
    remotePrefixes: [...d.remotePrefixes],
    standardDays: { ...d.standardDays },
    dispatchDays: [...d.dispatchDays],
    courierDays: [...d.courierDays],
    holidays: d.holidays.map((h) => ({ ...h })),
    prepareDays: d.prepareDays,
    dispatchCutoffHour: d.dispatchCutoffHour,
    notServed: [...d.notServed],
    maxPerItem: p.maxPerItem,
    maxItems: p.maxItems,
    minOrder: p.minOrder,
    payMethods: offeredMethods(p),
    upiMaxPerTransaction: p.upiMaxPerTransaction,
    codMaxOrder: p.codMaxOrder,
    codMinOrder: p.codMinOrder,
    codExcludedPins: [...p.codExcludedPins],
    codCheck: p.codCheck,
    holdMinutes: p.holdMinutes,
    codFee: p.codFee,
    saleReturns: p.saleReturns,
    exchangesOn: p.exchangesOn,
  }
}

/** The rules of the starting content (src/theme/store.ts): for tests and the styleguide, never for the shop. */
export const STARTING_RULES: ShopRules = shopRules(startingSettings)
