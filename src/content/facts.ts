/**
 * The facts the written content repeats, derived from src/theme/store.ts so that a policy
 * changed there changes every page that states it. Facts the store configuration does not yet
 * hold are in `standIn` below; each is listed in ./README.md for the client to confirm.
 */

import { formatINR } from '@/lib/money'
import { whatsappHref } from '@/lib/site/settings'
import { store } from '@/theme/store'

/** 13 → "1 pm", 10 → "10 am" (house style for times). */
export function hourLabel(hour24: number): string {
  const h = hour24 % 12 || 12
  return `${h} ${hour24 % 24 < 12 ? 'am' : 'pm'}`
}

/** "+91 22 6900 0419" → "tel:+912269000419" */
export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`
}

/** [3, 6] → "3 or 6" */
function orList(values: readonly number[]): string {
  return values.length < 2 ? values.join('') : `${values.slice(0, -1).join(', ')} or ${values.at(-1)}`
}

const cs = store.clientServices
const go = store.grievanceOfficer

/**
 * Values the store configuration does not hold, kept as data so the starting settings
 * (src/lib/site/starting-settings.ts) can take them: the courier charge reimbursed for a
 * self-shipped return (paise), and the cities the express PIN code prefixes cover.
 */
export const STAND_IN_AMOUNTS = {
  selfShipCap: 500_00,
  expressCities: 'Mumbai, Delhi NCR and Bengaluru',
} as const

export const facts = {
  name: store.name,
  legalName: store.legalName,
  registeredOffice: store.registeredOffice,
  gstin: store.gstin,

  phone: cs.phone,
  phoneHref: telHref(cs.phone),
  phoneLink: `[${cs.phone}](${telHref(cs.phone)})`,
  whatsappHref: whatsappHref(cs.phone),
  email: cs.email,
  emailLink: `[${cs.email}](mailto:${cs.email})`,
  /** "Monday to Saturday, 10 am to 7 pm IST" */
  hours: cs.hours,

  atelierName: store.atelier.name,
  atelierAddress: store.atelier.address,
  atelierShortAddress: store.atelier.shortAddress,

  grievanceName: go.name,
  grievanceEmailLink: `[${go.email}](mailto:${go.email})`,
  grievancePhoneLink: `[${go.phone}](${telHref(go.phone)})`,

  returnDays: store.policies.returnDays,
  alterationDays: store.policies.alterationDays,
  expressFee: formatINR(store.policies.expressFee),
  /** "1 pm" */
  expressCutoff: hourLabel(store.policies.expressCutoffHour),
  /** The cities whose PIN code prefixes are in store.delivery.expressPrefixes. */
  expressCities: STAND_IN_AMOUNTS.expressCities,
  upiMax: formatINR(store.policies.upiMaxPerTransaction),
  codMax: formatINR(store.policies.codMaxOrder),
  giftCardFrom: formatINR(store.policies.giftCardFrom),
  emiMin: formatINR(store.policies.emiMinOrder),
  /** "3 or 6" */
  emiNoCostMonths: orList(store.policies.emiNoCostMonths),
  /** "9 or 12" */
  emiInterestMonths: orList(store.policies.emiInterestMonths),

  carrier: store.delivery.carrier,
  standardDays: store.delivery.standardDays,
} as const

/**
 * Stand-in policies and details that are not in the store configuration. Each is a business
 * decision for the client; see README.md. Some come from the approved boards (marked).
 */
export const standIn = {
  /** Board (Checkout): the banks offering no-cost EMI. */
  noCostEmiBanks: 'HDFC Bank, ICICI Bank, Axis Bank and SBI',
  /** Board (ReturnRequest): returned items are checked within this many working days. */
  returnCheckDays: 2,
  /** Board (ReturnRequest, PaymentStates): refunds and failed-payment reversals. */
  refundWindow: '5 to 7 working days',
  /** Refunds to UPI and to gift cards, counted from the day a return reaches us. */
  fastRefundWindow: '3 working days',
  /** Board (footer): WhatsApp reply time. */
  whatsappReply: 'within the hour during opening times',
  /** Board (Checkout): gift note length. */
  giftNoteCharacters: 200,
  /** Board (ReturnRequest): pickup hours, as a phrase. */
  pickupHours: 'between 10 am and 6 pm',

  emailReply: 'within one working day',
  /** Courier charge reimbursed when doorstep pickup is not available. Paise. */
  selfShipCap: formatINR(STAND_IN_AMOUNTS.selfShipCap),
  /** Report damage, faults or a wrong item within this many hours of delivery. */
  damageReportHours: 48,
  /** Manufacturing faults repaired, replaced or refunded within this many months of delivery. */
  faultMonths: 12,
  giftCardValidityMonths: 12,
  alterationTurnaround: 'seven working days',
  fittingLength: 'about half an hour',
  deliveryAttempts: 3,
  careersEmail: 'careers@monocuff.com',
  accessibilityReplyDays: 2,
  /** Inactive accounts are deleted after this many years, with 48 hours' notice. */
  inactiveAccountYears: 3,
} as const
