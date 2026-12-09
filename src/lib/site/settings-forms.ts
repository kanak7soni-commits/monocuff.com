/**
 * The office's settings forms (Settings: Store details, Contact and legal, Policies, Delivery) as
 * flat lists of fields, one per value, named by the value's path in its settings document
 * ("returnDays", "promises.refundWindow", "standardDays.metro"), so a problem the schema finds comes
 * back under the very name of the field that shows it.
 *
 * Every field is text while staff type it; `…ToForm` writes a document into fields (amounts in
 * rupees, a rate in per cent, months and PIN code prefixes as lists) and `…FromForm` reads the fields
 * back into a document for its schema (src/lib/site/settings.ts), which then says, in plain words,
 * what is wrong. Nothing here judges a value: something that is not a number stays not a number,
 * so the schema's own message ("Enter the express delivery fee in rupees.") is the one shown.
 *
 * Pure: the editors (Client Components), the Server Action and the unit tests share it.
 */

import type { Paise } from '@/lib/money'
import type { ContactSettings, DeliverySettings, PoliciesSettings, Promises, SettingsGroup, StoreSettings } from './settings'

/** A form's fields by name. */
export type FlatForm = Record<string, string>

/* ───────────────────────── Reading what was typed ───────────────────────── */

const text = (form: Readonly<Record<string, unknown>>, name: string): string => (typeof form[name] === 'string' ? (form[name] as string) : '')

/** "30" → 30; "" → undefined (the schema asks for it); anything else → NaN (the schema says it is not a number). */
export function wholeNumber(value: string): number | undefined {
  const cleaned = value.replace(/[\s,]/g, '')
  if (cleaned === '') return undefined
  return /^\d+$/.test(cleaned) ? Number(cleaned) : Number.NaN
}

/** "₹7,500" or "7500" → 7_500_00 paise; "750.50" → 750_50; "" → undefined; anything else → NaN. */
export function paiseFrom(value: string): number | undefined {
  const cleaned = value.replace(/[\s,₹]/g, '').replace(/^rs\.?/i, '')
  if (cleaned === '') return undefined
  if (/^\d+$/.test(cleaned)) return Number(cleaned) * 100
  if (/^\d+\.\d{1,2}$/.test(cleaned)) return Math.round(Number(cleaned) * 100)
  return Number.NaN
}

const RUPEES = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })
const RUPEES_AND_PAISE = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** 1_00_000_00 paise → "1,00,000" (and "750.50" for an amount with paise), as the field shows it, grouped the Indian way. */
export function rupeesText(amount: Paise | number): string {
  return amount % 100 === 0 ? RUPEES.format(amount / 100) : RUPEES_AND_PAISE.format(amount / 100)
}

/** "15" or "15%" → 0.15; "12.5" → 0.125; "" → undefined; anything else → NaN. */
export function rateFrom(value: string): number | undefined {
  const cleaned = value.replace(/[\s%]/g, '')
  if (cleaned === '') return undefined
  return /^\d+(\.\d+)?$/.test(cleaned) ? Math.round(Number(cleaned) * 1000) / 100_000 : Number.NaN
}

/** 0.15 → "15"; 0.125 → "12.5". */
export function rateText(rate: number): string {
  return String(Math.round(rate * 100_000) / 1000)
}

/** A list typed with commas, spaces or new lines ("400, 110 121") → ["400", "110", "121"]. */
export function listFrom(value: string): string[] {
  return value
    .split(/[\s,;]+/)
    .map((item) => item.trim())
    .filter(Boolean)
}

/** The months ticked, sent as "3,6" → [3, 6] in order. A month that is not a number stays NaN, for the schema to refuse. */
export function monthsFrom(value: string): number[] {
  return [...new Set(listFrom(value).map((m) => (/^\d+$/.test(m) ? Number(m) : Number.NaN)))].sort((a, b) => a - b)
}

/** The EMI lengths the Policies screen offers to tick. */
export const EMI_MONTH_CHOICES = [3, 6, 9, 12, 18, 24] as const

/** The hours offered for the express cut-off (24-hour clock, IST): 8 am to 8 pm, the schema's range. */
export const CUTOFF_HOURS = Array.from({ length: 13 }, (_, i) => i + 8)

/** A wording for one side: kept only when written. */
const optional = (value: string) => (value.trim() ? value : undefined)

/* ───────────────────────── Store details ───────────────────────── */

export function storeToForm(s: StoreSettings): FlatForm {
  return {
    name: s.name,
    wordmark: s.wordmark,
    description: s.description,
    titleLine: s.titleLine,
    season: s.season,
    officeName: s.officeName,
    'oneSide.description.women': s.oneSide.description?.women ?? '',
    'oneSide.description.men': s.oneSide.description?.men ?? '',
    'oneSide.titleLine.women': s.oneSide.titleLine?.women ?? '',
    'oneSide.titleLine.men': s.oneSide.titleLine?.men ?? '',
  }
}

export function storeFromForm(form: Readonly<Record<string, unknown>>): unknown {
  const t = (name: string) => text(form, name)
  return {
    name: t('name'),
    wordmark: t('wordmark'),
    description: t('description'),
    titleLine: t('titleLine'),
    season: t('season'),
    officeName: t('officeName'),
    oneSide: {
      description: { women: optional(t('oneSide.description.women')), men: optional(t('oneSide.description.men')) },
      titleLine: { women: optional(t('oneSide.titleLine.women')), men: optional(t('oneSide.titleLine.men')) },
    },
  }
}

/* ───────────────────────── Contact and legal ───────────────────────── */

export function contactToForm(c: ContactSettings): FlatForm {
  return {
    legalName: c.legalName,
    registeredOffice: c.registeredOffice,
    gstin: c.gstin,
    upiPayee: c.upiPayee,
    'clientServices.phone': c.clientServices.phone,
    'clientServices.email': c.clientServices.email,
    'clientServices.hours': c.clientServices.hours,
    'grievanceOfficer.name': c.grievanceOfficer.name,
    'grievanceOfficer.email': c.grievanceOfficer.email,
    'grievanceOfficer.phone': c.grievanceOfficer.phone,
    'atelier.name': c.atelier.name,
    'atelier.address': c.atelier.address,
    'atelier.shortAddress': c.atelier.shortAddress,
    'atelier.area': c.atelier.area,
    'atelier.city': c.atelier.city,
  }
}

export function contactFromForm(form: Readonly<Record<string, unknown>>): unknown {
  const t = (name: string) => text(form, name)
  return {
    legalName: t('legalName'),
    registeredOffice: t('registeredOffice'),
    gstin: t('gstin').replace(/\s/g, ''),
    upiPayee: t('upiPayee'),
    clientServices: { phone: t('clientServices.phone'), email: t('clientServices.email'), hours: t('clientServices.hours') },
    grievanceOfficer: { name: t('grievanceOfficer.name'), email: t('grievanceOfficer.email'), phone: t('grievanceOfficer.phone') },
    atelier: {
      name: t('atelier.name'),
      address: t('atelier.address'),
      shortAddress: t('atelier.shortAddress'),
      area: t('atelier.area'),
      city: t('atelier.city'),
    },
  }
}

/* ───────────────────────── Policies and service promises ───────────────────────── */

/** The policies kept as amounts of money (entered in rupees). */
export const POLICY_AMOUNTS = ['expressFee', 'upiMaxPerTransaction', 'codMaxOrder', 'giftCardFrom', 'emiMinOrder'] as const
/** The policies kept as whole numbers (days, an hour). */
export const POLICY_COUNTS = ['returnDays', 'alterationDays', 'expressCutoffHour'] as const
/** The promises kept as whole numbers. */
export const PROMISE_COUNTS = ['returnCheckDays', 'giftNoteCharacters', 'damageReportHours', 'faultMonths', 'giftCardValidityMonths', 'deliveryAttempts', 'accessibilityReplyDays', 'inactiveAccountYears'] as const
/** The promises kept as words. */
export const PROMISE_WORDS = ['noCostEmiBanks', 'refundWindow', 'fastRefundWindow', 'whatsappReply', 'pickupHours', 'emailReply', 'alterationTurnaround', 'fittingLength', 'careersEmail'] as const satisfies readonly (keyof Promises)[]

export function policiesToForm(p: PoliciesSettings): FlatForm {
  const form: FlatForm = {
    emiNoCostMonths: p.emiNoCostMonths.join(','),
    emiInterestMonths: p.emiInterestMonths.join(','),
    emiAnnualInterestRate: rateText(p.emiAnnualInterestRate),
    'promises.selfShipCap': rupeesText(p.promises.selfShipCap),
  }
  for (const name of POLICY_AMOUNTS) form[name] = rupeesText(p[name])
  for (const name of POLICY_COUNTS) form[name] = String(p[name])
  for (const name of PROMISE_COUNTS) form[`promises.${name}`] = String(p.promises[name])
  for (const name of PROMISE_WORDS) form[`promises.${name}`] = p.promises[name]
  return form
}

export function policiesFromForm(form: Readonly<Record<string, unknown>>): unknown {
  const t = (name: string) => text(form, name)
  const promises: Record<string, unknown> = { selfShipCap: paiseFrom(t('promises.selfShipCap')) }
  for (const name of PROMISE_COUNTS) promises[name] = wholeNumber(t(`promises.${name}`))
  for (const name of PROMISE_WORDS) promises[name] = t(`promises.${name}`)
  const value: Record<string, unknown> = {
    emiNoCostMonths: monthsFrom(t('emiNoCostMonths')),
    emiInterestMonths: monthsFrom(t('emiInterestMonths')),
    emiAnnualInterestRate: rateFrom(t('emiAnnualInterestRate')),
    promises,
  }
  for (const name of POLICY_AMOUNTS) value[name] = paiseFrom(t(name))
  for (const name of POLICY_COUNTS) value[name] = wholeNumber(t(name))
  return value
}

/* ───────────────────────── Delivery ───────────────────────── */

export function deliveryToForm(d: DeliverySettings): FlatForm {
  return {
    expressPrefixes: d.expressPrefixes.join(', '),
    expressCities: d.expressCities,
    'standardDays.metro': String(d.standardDays.metro),
    'standardDays.sameState': String(d.standardDays.sameState),
    'standardDays.rest': String(d.standardDays.rest),
    'standardDays.remote': String(d.standardDays.remote),
    remotePrefixes: d.remotePrefixes.join(', '),
    carrier: d.carrier,
  }
}

export function deliveryFromForm(form: Readonly<Record<string, unknown>>): unknown {
  const t = (name: string) => text(form, name)
  return {
    expressPrefixes: listFrom(t('expressPrefixes')),
    expressCities: t('expressCities'),
    standardDays: {
      metro: wholeNumber(t('standardDays.metro')),
      sameState: wholeNumber(t('standardDays.sameState')),
      rest: wholeNumber(t('standardDays.rest')),
      remote: wholeNumber(t('standardDays.remote')),
    },
    remotePrefixes: listFrom(t('remotePrefixes')),
    carrier: t('carrier'),
  }
}

/* ───────────────────────── All four ───────────────────────── */

/** The settings groups edited as forms of fields (the menus are edited as a whole, the announcement has its own). */
export const FORM_GROUPS = ['store', 'contact', 'policies', 'delivery'] as const satisfies readonly SettingsGroup[]
export type FormGroup = (typeof FORM_GROUPS)[number]

export function isFormGroup(value: unknown): value is FormGroup {
  return typeof value === 'string' && (FORM_GROUPS as readonly string[]).includes(value)
}

/** A settings group's form, both ways. */
export const SETTINGS_FORMS: {
  [G in FormGroup]: { fromForm: (form: Readonly<Record<string, unknown>>) => unknown }
} = {
  store: { fromForm: storeFromForm },
  contact: { fromForm: contactFromForm },
  policies: { fromForm: policiesFromForm },
  delivery: { fromForm: deliveryFromForm },
}

/**
 * The field a problem belongs to: the schema's path as it is, or its list's field for a problem with
 * one item ("expressPrefixes.2" → "expressPrefixes", "emiNoCostMonths.0" → "emiNoCostMonths").
 */
export function fieldOf(path: string): string {
  return path.replace(/\.\d+$/, '')
}

/** The server's problems by field, each list's problems under its one field (the first of them). */
export function errorsByField(errors: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [path, message] of Object.entries(errors)) {
    const field = fieldOf(path)
    if (!(field in out)) out[field] = message
  }
  return out
}
