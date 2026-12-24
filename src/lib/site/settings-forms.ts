/**
 * The office's settings forms (Settings: Store details, Contact and legal, Policies, Delivery, Shop status) as
 * flat lists of fields, one per value, named by the value's path in its settings document
 * ("returnDays", "promises.refundWindow", "standardDays.metro"), so a problem the schema finds comes
 * back under the very name of the field that shows it.
 *
 * Every field is text while staff type it; `…ToForm` writes a document into fields (amounts in
 * rupees, PIN code prefixes as lists) and `…FromForm` reads the fields
 * back into a document for its schema (src/lib/site/settings.ts), which then says, in plain words,
 * what is wrong. Nothing here judges a value: something that is not a number stays not a number,
 * so the schema's own message ("Enter the express delivery fee in rupees.") is the one shown.
 *
 * Pure: the editors (Client Components), the Server Action and the unit tests share it.
 */

import { currentClothingGst, type ClothingRates } from '@/lib/gst'
import { withoutSeparators, type Paise } from '@/lib/money'
import { PAY_METHODS, type PayMethodSetting } from '@/lib/pay-methods'
import type { ContactSettings, DeliverySettings, PoliciesSettings, Promises, SettingsGroup, StoreSettings } from './settings'
import { istDateTimeFrom, istDateTimeValue, type ShopStatus } from './shop-status'
import { phoneNumber } from './telephone'

/** A form's fields by name. */
export type FlatForm = Record<string, string>

/* ───────────────────────── Reading what was typed ───────────────────────── */

const text = (form: Readonly<Record<string, unknown>>, name: string): string => (typeof form[name] === 'string' ? (form[name] as string) : '')

/** "30" → 30; "" → undefined (the schema asks for it); anything else → NaN (the schema says it is not a number). */
export function wholeNumber(value: string): number | undefined {
  const cleaned = withoutSeparators(value.replace(/\s/g, ''))
  if (cleaned === '') return undefined
  return cleaned && /^\d+$/.test(cleaned) ? Number(cleaned) : Number.NaN
}

/** "₹7,500" or "7500" → 7_500_00 paise; "750.50" → 750_50; "" → undefined; anything else → NaN. */
export function paiseFrom(value: string): number | undefined {
  const cleaned = withoutSeparators(value.replace(/[\s₹]/g, '').replace(/^rs\.?/i, ''))
  if (cleaned === null) return Number.NaN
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


/** A list typed with commas, spaces or new lines ("400, 110 121") → ["400", "110", "121"]. */
export function listFrom(value: string): string[] {
  return value
    .split(/[\s,;]+/)
    .map((item) => item.trim())
    .filter(Boolean)
}


/** A list of rows (holidays, couriers, PIN codes) as its one hidden field holds it. */
export function listText(rows: readonly object[]): string {
  return JSON.stringify(rows)
}

/** The rows again; anything that is not a list reads as an empty one, and the schema then says what is missing. */
export function rowsFrom<T = unknown>(value: string): T[] {
  try {
    const rows: unknown = JSON.parse(value)
    return Array.isArray(rows) ? (rows.filter((row) => row && typeof row === 'object') as T[]) : []
  } catch {
    return []
  }
}

/** The hours offered for the cut-off times of express and same-day dispatch (24-hour clock, IST): 8 am to 8 pm, the schema's range. */
export const CUTOFF_HOURS = Array.from({ length: 13 }, (_, i) => i + 8)

/** A wording for one side: kept only when written. */
const optional = (value: string) => (value.trim() ? value : undefined)

/* ───────────────────────── Store details ───────────────────────── */

/** A logo, the icon or the shared picture as its hidden field holds it: its value as JSON, or empty for none. */
export function fileText(value: object | null): string {
  return value ? JSON.stringify(value) : ''
}

/** The value back from its hidden field; what cannot be read is left for the schema to refuse. */
export function fileFrom(value: string): unknown {
  if (!value.trim()) return null
  try {
    return JSON.parse(value) as unknown
  } catch {
    return value
  }
}

export function storeToForm(s: StoreSettings): FlatForm {
  return {
    name: s.name,
    wordmark: s.wordmark,
    description: s.description,
    titleLine: s.titleLine,
    'verification.google': s.verification.google,
    'verification.meta': s.verification.meta,
    season: s.season,
    officeName: s.officeName,
    logo: fileText(s.logo),
    logoDark: fileText(s.logoDark),
    icon: fileText(s.icon),
    sharePicture: fileText(s.sharePicture),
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
    verification: { google: t('verification.google'), meta: t('verification.meta') },
    season: t('season'),
    officeName: t('officeName'),
    logo: fileFrom(t('logo')),
    logoDark: fileFrom(t('logoDark')),
    icon: fileFrom(t('icon')),
    sharePicture: fileFrom(t('sharePicture')),
    oneSide: {
      description: { women: optional(t('oneSide.description.women')), men: optional(t('oneSide.description.men')) },
      titleLine: { women: optional(t('oneSide.titleLine.women')), men: optional(t('oneSide.titleLine.men')) },
    },
  }
}

/* ───────────────────────── Contact and legal ───────────────────────── */

export function contactToForm(c: ContactSettings): FlatForm {
  const gst = currentClothingGst(c.clothingGst, new Date())
  return {
    legalName: c.legalName,
    registeredOffice: c.registeredOffice,
    'parcels.address': c.parcels.address,
    'parcels.phone': c.parcels.phone,
    gstin: c.gstin,
    cin: c.cin,
    'maker.name': c.maker.name,
    'maker.address': c.maker.address,
    upiPayee: c.upiPayee,
    'clientServices.phone': c.clientServices.phone,
    'clientServices.email': c.clientServices.email,
    'clientServices.hours': c.clientServices.hours,
    'whatsapp.on': switchText(c.whatsapp.on),
    'whatsapp.phone': c.whatsapp.phone,
    'grievanceOfficer.name': c.grievanceOfficer.name,
    'grievanceOfficer.email': c.grievanceOfficer.email,
    'grievanceOfficer.phone': c.grievanceOfficer.phone,
    'invoice.prefix': c.invoice.prefix,
    'invoice.pan': c.invoice.pan,
    'invoice.signatory': c.invoice.signatory,
    'invoice.note': c.invoice.note,
    packingNote: c.packingNote,
    ...ratesToForm('clothingGst', gst),
    ...ratesToForm('clothingGst.next', gst.next),
  }
}

/** GST rates as their four fields, all empty when there are none. */
function ratesToForm(path: string, rates: ClothingRates | null): FlatForm {
  return {
    [`${path}.from`]: rates?.from ?? '',
    [`${path}.limit`]: rates ? rupeesText(rates.limit) : '',
    [`${path}.lowRate`]: rates ? String(rates.lowRate) : '',
    [`${path}.highRate`]: rates ? String(rates.highRate) : '',
  }
}

function ratesFromForm(form: Readonly<Record<string, unknown>>, path: string) {
  const t = (name: string) => text(form, `${path}.${name}`)
  return { from: t('from'), limit: paiseFrom(t('limit')), lowRate: wholeNumber(t('lowRate')), highRate: wholeNumber(t('highRate')) }
}

export function contactFromForm(form: Readonly<Record<string, unknown>>): unknown {
  const t = (name: string) => text(form, name)
  const whatsapp = { on: switchFrom(t('whatsapp.on')), phone: t('whatsapp.phone') }
  return {
    legalName: t('legalName'),
    registeredOffice: t('registeredOffice'),
    parcels: { address: t('parcels.address'), phone: t('parcels.phone') },
    gstin: t('gstin').replace(/\s/g, ''),
    cin: t('cin'),
    maker: { name: t('maker.name'), address: t('maker.address') },
    upiPayee: t('upiPayee'),
    clientServices: { phone: t('clientServices.phone'), email: t('clientServices.email'), hours: t('clientServices.hours') },
    // Not offered, its number is not on the screen: one typed only in part goes, and stops nothing.
    whatsapp: { ...whatsapp, phone: whatsapp.on !== false || phoneNumber(whatsapp.phone) ? whatsapp.phone : '' },
    grievanceOfficer: { name: t('grievanceOfficer.name'), email: t('grievanceOfficer.email'), phone: t('grievanceOfficer.phone') },
    invoice: { prefix: t('invoice.prefix'), pan: t('invoice.pan'), signatory: t('invoice.signatory'), note: t('invoice.note') },
    packingNote: t('packingNote'),
    clothingGst: {
      ...ratesFromForm(form, 'clothingGst'),
      // The next change: none while its four fields are empty.
      next: ['from', 'limit', 'lowRate', 'highRate'].some((name) => t(`clothingGst.next.${name}`).trim()) ? ratesFromForm(form, 'clothingGst.next') : null,
    },
  }
}

/* ───────────────────────── Policies and service promises ───────────────────────── */

/** The policies kept as amounts of money (entered in rupees). */
export const POLICY_AMOUNTS = ['freeDeliveryFrom', 'standardFee', 'expressFee', 'upiMaxPerTransaction', 'codMinOrder', 'codMaxOrder', 'codFee', 'minOrder', 'returnFee'] as const
/** Amounts that may be left empty, for "none". */
export const POLICY_OPTIONAL_AMOUNTS = ['remoteFee', 'expressFreeFrom'] as const
/** The policies kept as whole numbers (days, an hour, minutes, items). */
export const POLICY_COUNTS = ['returnDays', 'firstPickupDay', 'expressCutoffHour', 'holdMinutes', 'maxPerItem', 'lowStockSize', 'lowStockProduct', 'officeLowStock'] as const
/** The policies kept as a choice of on or off. */
export const POLICY_SWITCHES = ['expressOn', 'lowStockShown', 'notifyOn', 'deliveryNotesOn', 'newsletterTickOn', 'gstinOn', 'guestOn', 'reviewsOn', 'percentOffShown', 'exchangesOn', 'customerCancelOn'] as const
/** A choice of one of several, stored as its own word. */
export const POLICY_CHOICES = ['returnsBy', 'exchangeHandover', 'saleReturns', 'codCheck'] as const
/** The policies kept as words. */
export const POLICY_WORDS = ['packing'] as const

/** A switch as its field holds it: "on" or "off". */
export function switchText(on: boolean): 'on' | 'off' {
  return on ? 'on' : 'off'
}

/** "on" → true, "off" → false; anything else is left for the schema to refuse ("Choose whether …"). */
export function switchFrom(value: string): unknown {
  return value === 'on' ? true : value === 'off' ? false : value
}
/** The promises kept as whole numbers. */
export const PROMISE_COUNTS = ['returnCheckDays', 'damageReportHours', 'faultMonths', 'deliveryAttempts', 'accessibilityReplyDays', 'inactiveAccountYears'] as const
/** The promises kept as words. */
export const PROMISE_WORDS = ['refundWindow', 'fastRefundWindow', 'whatsappReply', 'pickupHours', 'emailReply'] as const satisfies readonly (keyof Promises)[]

/** The ways to pay as their one field holds them: "upi:on, card:on, netbanking:off, cod:on", in the order customers see. */
export function payMethodsText(ways: PoliciesSettings['payMethods']): string {
  return ways.map((way) => `${way.method}:${switchText(way.on)}`).join(', ')
}

/** Its methods again; anything else in the field is left out, and the schema then says what is missing. */
export function payMethodsFrom(value: string): PayMethodSetting[] {
  return listFrom(value).flatMap((way) => {
    const [name, on] = way.split(':')
    const method = PAY_METHODS.find((m) => m === name)
    return method ? [{ method, on: on === 'on' }] : []
  })
}

export function policiesToForm(p: PoliciesSettings): FlatForm {
  const form: FlatForm = {
    // Nothing is repaid while it is blank.
    'promises.selfShipCap': p.promises.selfShipCap === 0 ? '' : rupeesText(p.promises.selfShipCap),
  }
  for (const name of POLICY_AMOUNTS) form[name] = rupeesText(p[name])
  for (const name of POLICY_OPTIONAL_AMOUNTS) form[name] = p[name] === null ? '' : rupeesText(p[name])
  form.maxItems = p.maxItems === null ? '' : String(p.maxItems)
  form.payMethods = payMethodsText(p.payMethods)
  form.codExcludedPins = p.codExcludedPins.join(', ')
  for (const name of POLICY_COUNTS) form[name] = String(p[name])
  for (const name of POLICY_SWITCHES) form[name] = switchText(p[name])
  for (const name of [...POLICY_CHOICES, ...POLICY_WORDS]) form[name] = p[name]
  form.returnReasons = listText(p.returnReasons)
  for (const name of PROMISE_COUNTS) form[`promises.${name}`] = String(p.promises[name])
  for (const name of PROMISE_WORDS) form[`promises.${name}`] = p.promises[name]
  return form
}

export function policiesFromForm(form: Readonly<Record<string, unknown>>): unknown {
  const t = (name: string) => text(form, name)
  const promises: Record<string, unknown> = { selfShipCap: paiseFrom(t('promises.selfShipCap')) ?? 0 }
  for (const name of PROMISE_COUNTS) promises[name] = wholeNumber(t(`promises.${name}`))
  for (const name of PROMISE_WORDS) promises[name] = t(`promises.${name}`)
  const value: Record<string, unknown> = { promises, payMethods: payMethodsFrom(t('payMethods')), codExcludedPins: listFrom(t('codExcludedPins')) }
  for (const name of POLICY_AMOUNTS) value[name] = paiseFrom(t(name))
  for (const name of POLICY_OPTIONAL_AMOUNTS) value[name] = paiseFrom(t(name)) ?? null
  value.maxItems = wholeNumber(t('maxItems')) ?? null
  for (const name of POLICY_COUNTS) value[name] = wholeNumber(t(name))
  for (const name of POLICY_SWITCHES) value[name] = switchFrom(t(name))
  for (const name of [...POLICY_CHOICES, ...POLICY_WORDS]) value[name] = t(name)
  value.returnReasons = rowsFrom(t('returnReasons'))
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
    dispatchDays: d.dispatchDays.join(', '),
    courierDays: d.courierDays.join(', '),
    holidays: listText(d.holidays),
    prepareDays: String(d.prepareDays),
    dispatchCutoffHour: String(d.dispatchCutoffHour),
    notServed: d.notServed.join(', '),
    notServedMessage: d.notServedMessage,
    pinCodes: listText(d.pinCodes),
    couriers: listText(d.couriers),
    deliveryCode: d.deliveryCode,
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
    dispatchDays: listFrom(t('dispatchDays')).map(Number),
    courierDays: listFrom(t('courierDays')).map(Number),
    holidays: rowsFrom(t('holidays')),
    prepareDays: wholeNumber(t('prepareDays')),
    dispatchCutoffHour: wholeNumber(t('dispatchCutoffHour')),
    notServed: listFrom(t('notServed')),
    notServedMessage: t('notServedMessage'),
    pinCodes: rowsFrom(t('pinCodes')),
    couriers: rowsFrom(t('couriers')),
    deliveryCode: t('deliveryCode'),
  }
}

/* ───────────────────────── Shop status ───────────────────────── */

export function statusToForm(status: ShopStatus): FlatForm {
  const at = (moment: string | null) => (moment ? istDateTimeValue(moment) : '')
  return { mode: status.mode, heading: status.heading, message: status.message, startsAt: at(status.startsAt), opensAt: at(status.opensAt) }
}

export function statusFromForm(form: Readonly<Record<string, unknown>>): unknown {
  const mode = text(form, 'mode')
  // An open shop has nothing planned: a time left in a field is dropped.
  const at = (name: string) => (mode === 'open' ? null : istDateTimeFrom(text(form, name)))
  return { mode, heading: text(form, 'heading'), message: text(form, 'message'), startsAt: at('startsAt'), opensAt: at('opensAt') }
}

/* ───────────────────────── All of them ───────────────────────── */

/** The settings groups edited as forms of fields (the menus are edited as a whole, the announcement has its own). */
export const FORM_GROUPS = ['store', 'contact', 'policies', 'delivery', 'status'] as const satisfies readonly SettingsGroup[]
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
  status: { fromForm: statusFromForm },
}

/**
 * The field a problem belongs to: the schema's path as it is ("holidays.0.name" is a field of a row),
 * or its list's field for a problem with one item ("expressPrefixes.2" → "expressPrefixes").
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
