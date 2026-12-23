/** Helpers for the GST tax invoice. */

import type { SellerSnapshot } from '@/server/db/schema'
import { istParts } from './dates'
import type { Paise } from './money'
import { promisedWay, type ReturnTerms } from './return-terms'
import { sellerStateCode, type ContactSettings, type PoliciesSettings } from './site/settings'
import { startingSettings } from './site/starting-settings'

export type { SellerSnapshot }

/** The seller as an order keeps them (the store's contact and legal settings when it is placed). */
export function sellerSnapshot(contact: Pick<ContactSettings, 'legalName' | 'registeredOffice' | 'gstin' | 'cin'>): SellerSnapshot {
  return {
    legalName: contact.legalName,
    registeredOffice: contact.registeredOffice,
    gstin: contact.gstin,
    ...(contact.cin ? { cin: contact.cin } : {}),
    stateCode: sellerStateCode(contact.gstin),
  }
}

/*
 * What an order keeps from the settings it was sold under (orders.seller, and its return days, fee and
 * way back: `promisedReturns` in ./return-terms.ts), so a new GSTIN, registered office or return policy
 * applies to new orders only. An order placed before these were kept was sold under the starting
 * content (src/theme/store.ts, which the shop read until the settings moved to the office), so it
 * keeps those, whatever the settings say now: its invoice never pairs a later GSTIN with the tax
 * split it was charged, and its return window never moves.
 */

/** The seller an order's invoice names: the one kept with the order, else the starting content's. */
export function orderSeller(order: { seller?: SellerSnapshot | null }): SellerSnapshot {
  return order.seller ?? sellerSnapshot(startingSettings.contact)
}

/** The days an order can be returned in: the window promised when it was placed, else the starting content's. */
export function orderReturnDays(order: { returnDays?: number | null }): number {
  return order.returnDays ?? startingSettings.policies.returnDays
}

/** The return promise an order was sold with: its days, its fee and how its items come back; exchanges as offered now. */
export function orderReturnTerms(
  order: { returnDays?: number | null; returnFee: Paise; returnCourierCap?: Paise | null; shippingAddress: { line1: string } },
  policies: Pick<PoliciesSettings, 'exchangesOn' | 'promises'>,
): ReturnTerms {
  return { days: orderReturnDays(order), fee: order.returnFee, exchanges: policies.exchangesOn, ...promisedWay(order.returnCourierCap, policies), noAddress: !order.shippingAddress.line1 }
}

/**
 * Whether an order was taxed as an inter-state supply (IGST) rather than CGST + SGST: read from the
 * split stored when it was placed, which never changes; for an order with no GST, from the states.
 */
export function isInterState(order: { igst: Paise; cgst: Paise; sgst: Paise; placeOfSupply: string }, seller: Pick<SellerSnapshot, 'stateCode'>): boolean {
  if (order.igst > 0) return true
  if (order.cgst > 0 || order.sgst > 0) return false
  return order.placeOfSupply !== seller.stateCode
}

const ONES = [
  '', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
]
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']

function belowHundred(n: number): string {
  if (n < 20) return ONES[n]!
  const t = TENS[Math.floor(n / 10)]!
  const o = n % 10
  return o ? `${t}-${ONES[o]}` : t
}

function belowThousand(n: number): string {
  const h = Math.floor(n / 100)
  const rest = n % 100
  if (!h) return belowHundred(rest)
  return rest ? `${ONES[h]} hundred and ${belowHundred(rest)}` : `${ONES[h]} hundred`
}

/** Whole numbers in the Indian system: 1,48,000 → "one lakh forty-eight thousand". */
export function numberInWords(n: number): string {
  if (!Number.isInteger(n) || n < 0) throw new Error('Expected a whole, non-negative number')
  if (n === 0) return 'zero'
  const parts: string[] = []
  const crore = Math.floor(n / 1_00_00_000)
  const lakh = Math.floor((n % 1_00_00_000) / 1_00_000)
  const thousand = Math.floor((n % 1_00_000) / 1000)
  const rest = n % 1000
  if (crore) parts.push(`${numberInWords(crore)} crore`)
  if (lakh) parts.push(`${belowHundred(lakh)} lakh`)
  if (thousand) parts.push(`${belowHundred(thousand)} thousand`)
  if (rest) parts.push(belowThousand(rest))
  return parts.join(' ')
}

/** "Rupees eighty-eight thousand three hundred only", with paise when present. */
export function amountInWords(amount: Paise): string {
  const rupees = Math.floor(amount / 100)
  const paise = amount % 100
  const words = `Rupees ${numberInWords(rupees)}${paise ? ` and ${numberInWords(paise)} paise` : ''} only`
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Indian financial year for a date, e.g. "2026-27" for 25 October 2026. */
export function financialYear(date: Date): string {
  const { year, month } = istParts(date)
  const start = month >= 4 ? year : year - 1
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`
}

/** The most characters a GST invoice or credit note number may have (CGST Rules, rule 46). */
const LONGEST_NUMBER = 16

/**
 * The number of an invoice or a credit note, from its series' prefix, its financial year and its place
 * in it: "SF/2026-27/0421". A number that would be longer than GST allows shortens the year: "SFD/26-27/10421".
 */
export function documentNumber(prefix: string, year: string, n: number): string {
  const place = String(n).padStart(4, '0')
  const full = `${prefix}/${year}/${place}`
  return full.length <= LONGEST_NUMBER ? full : `${prefix}/${year.slice(2)}/${place}`
}
