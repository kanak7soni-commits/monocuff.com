/** Helpers for the GST tax invoice. */

import type { SellerSnapshot } from '@/server/db/schema'
import { store } from '@/theme/store'
import { istParts } from './dates'
import type { Paise } from './money'
import { sellerStateCode, type ContactSettings } from './site/settings'

export type { SellerSnapshot }

/** The seller as an order keeps them (the store's contact and legal settings when it is placed). */
export function sellerSnapshot(contact: Pick<ContactSettings, 'legalName' | 'registeredOffice' | 'gstin'>): SellerSnapshot {
  return { legalName: contact.legalName, registeredOffice: contact.registeredOffice, gstin: contact.gstin, stateCode: sellerStateCode(contact.gstin) }
}

/**
 * The seller an order's invoice names: the one kept with the order, or, for an order placed before
 * the seller was kept, the store's details now.
 */
export function orderSeller(order: { seller?: SellerSnapshot | null }, now: Pick<ContactSettings, 'legalName' | 'registeredOffice' | 'gstin'>): SellerSnapshot {
  return order.seller ?? sellerSnapshot(now)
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

/** Invoice number derived from the order number: TN-0419 placed in 2026-27 → "TN/2026-27/0419". */
export function invoiceNumber(orderNumber: string, placedAt: Date): string {
  return `${store.orderPrefix}/${financialYear(placedAt)}/${orderNumber.slice(store.orderPrefix.length + 1)}`
}
