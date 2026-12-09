/**
 * The store's rules that the shop's sums and promises follow: delivery (express PIN codes, its fee
 * and cut-off, standard days, remote areas), the payment limits (UPI, cash on delivery, EMI), the EMI
 * plans and the seller's GST state (CGST + SGST within it, IGST elsewhere). They are live settings,
 * edited in the office (Settings, Policies and Delivery; Contact and legal for the GSTIN), so the
 * pure functions that use them (src/lib/delivery, emi, pricing, order-summary) take them as an
 * argument rather than reading src/theme/store.ts.
 *
 * Server code gets them with `shopRules(await getSettings())`; a Client Component receives them as a
 * prop from its server parent. Plain data, safe to send to the browser.
 */

import type { Paise } from './money'
import { sellerStateCode, type SiteSettings } from './site/settings'
import { startingSettings } from './site/starting-settings'

export type DeliveryZone = 'metro' | 'sameState' | 'rest' | 'remote'

export interface ShopRules {
  /** The seller's GST state code, from the GSTIN's first two digits ("27" for Maharashtra). */
  sellerStateCode: string
  /** Next-day express delivery: its price (GST inclusive), the hour orders must be placed by (IST) and its PIN code prefixes. */
  expressFee: Paise
  expressCutoffHour: number
  expressPrefixes: readonly string[]
  /** PIN code prefixes treated as remote. */
  remotePrefixes: readonly string[]
  /** Working days from dispatch for standard delivery, by zone. */
  standardDays: Readonly<Record<DeliveryZone, number>>
  /** The largest payment by UPI, the largest order paid in cash on delivery, the smallest order for EMI. */
  upiMaxPerTransaction: Paise
  codMaxOrder: Paise
  emiMinOrder: Paise
  emiNoCostMonths: readonly number[]
  emiInterestMonths: readonly number[]
  /** 0.15 for 15% a year. */
  emiAnnualInterestRate: number
}

/** The rules from the store's settings. */
export function shopRules(settings: Pick<SiteSettings, 'contact' | 'policies' | 'delivery'>): ShopRules {
  const { policies: p, delivery: d } = settings
  return {
    sellerStateCode: sellerStateCode(settings.contact.gstin),
    expressFee: p.expressFee,
    expressCutoffHour: p.expressCutoffHour,
    expressPrefixes: [...d.expressPrefixes],
    remotePrefixes: [...d.remotePrefixes],
    standardDays: { ...d.standardDays },
    upiMaxPerTransaction: p.upiMaxPerTransaction,
    codMaxOrder: p.codMaxOrder,
    emiMinOrder: p.emiMinOrder,
    emiNoCostMonths: [...p.emiNoCostMonths],
    emiInterestMonths: [...p.emiInterestMonths],
    emiAnnualInterestRate: p.emiAnnualInterestRate,
  }
}

/** The rules of the starting content (src/theme/store.ts): for tests and the styleguide, never for the shop. */
export const STARTING_RULES: ShopRules = shopRules(startingSettings)

/** The EMI lengths offered, no-cost first: [3, 6, 9, 12]. */
export function emiMonthsOffered(rules: Pick<ShopRules, 'emiNoCostMonths' | 'emiInterestMonths'>): number[] {
  return [...rules.emiNoCostMonths, ...rules.emiInterestMonths]
}

/** The longest no-cost EMI, the plan offered first ("No-cost EMI from ₹… a month"). */
export function longestNoCostMonths(rules: Pick<ShopRules, 'emiNoCostMonths'>): number {
  return Math.max(...rules.emiNoCostMonths)
}
