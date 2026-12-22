/**
 * Discount codes and offers in the office (STITCHFORD.md §6): what staff type and how it is checked,
 * what state a discount is in, and an example of what it does, as pure functions shared by the
 * editor, the Server Actions and the server module. Amounts are typed in rupees, dates as days in
 * India with an optional time. The rules a discount follows are src/lib/discounts.ts.
 */

import { z } from 'zod'
import { MAX_PRICE, parseRupees, rupeesForField } from './admin-products'
import { formatDayMonth, formatFullDate, formatTime, istParts } from './dates'
import { CODE_PATTERN, coversItem, hasEnded, hasStarted, normaliseCode, savingOf, type Discount, type DiscountLine, type DiscountRule } from './discounts'
import { withoutSeparators, type Paise } from './money'

/* ───────────────────────── What the form holds ───────────────────────── */

export type DiscountKind = Discount['kind']
export type DiscountType = DiscountRule['type']

/** A discount as its editor holds it: text as typed, until it is saved. */
export interface DiscountFormValue {
  kind: DiscountKind
  code: string
  type: DiscountType
  /** For a percentage (`percent`, `multibuy`). */
  percent: string
  /** The most a percentage takes off, in rupees; blank for no limit. */
  cap: string
  /** For a fixed amount, in rupees. */
  amount: string
  /** How many items (`bundle`, `multibuy`). */
  quantity: string
  /** What those items cost together, in rupees (`bundle`). */
  price: string
  /** What the offer calls the items: "shirts". */
  goods: string
  minimumGoods: string
  firstOrderOnly: boolean
  totalLimit: string
  customerLimit: string
  everyCategory: boolean
  categoryIds: number[]
  includesSale: boolean
  /** "2026-12-24", or blank to start at once. */
  startDate: string
  /** "18:00", or blank for the start of the day. */
  startTime: string
  /** The last day, or blank for no end. */
  endDate: string
  /** Blank for the end of that day. */
  endTime: string
}

/** What a discount is stored as, besides its number, version and switch. */
export type DiscountTerms = Omit<Discount, 'id' | 'categoryIds'> & { categoryIds: number[]; totalLimit: number | null; customerLimit: number | null }

export const NEW_DISCOUNT: DiscountFormValue = {
  kind: 'code',
  code: '',
  type: 'percent',
  percent: '',
  cap: '',
  amount: '',
  quantity: '2',
  price: '',
  goods: 'shirts',
  minimumGoods: '',
  firstOrderOnly: false,
  totalLimit: '',
  customerLimit: '',
  everyCategory: true,
  categoryIds: [],
  includesSale: false,
  startDate: '',
  startTime: '',
  endDate: '',
  endTime: '',
}

/** What each kind of saving is called, with an example of what customers read. */
export const DISCOUNT_TYPES: readonly { value: DiscountType; label: string; example: string }[] = [
  { value: 'percent', label: 'Percentage off', example: 'For example, 10% off your first order, up to ₹200.' },
  { value: 'amount', label: 'Amount off', example: 'For example, ₹200 off orders of ₹1,999 or more.' },
  { value: 'bundle', label: 'Items for a set price', example: 'For example, any 2 shirts for ₹1,799.' },
  { value: 'multibuy', label: 'Percentage off several items', example: 'For example, 10% off 3 or more shirts.' },
]

/** The label names the items covered, unless the discount is taken off the whole order. */
export function namesItems(value: Pick<DiscountFormValue, 'type' | 'everyCategory'>): boolean {
  return value.type === 'bundle' || value.type === 'multibuy' || !value.everyCategory
}

/* ───────────────────────── Dates ───────────────────────── */

const pad = (n: number) => String(n).padStart(2, '0')

/** Midnight in India at the start of a calendar day, or a time on it; null when it is no such day. */
export function istMoment(date: string, time = ''): Date | null {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  const clock = time ? /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time) : ['', '00', '00']
  if (!day || !clock) return null
  const moment = new Date(`${date}T${clock[1]}:${clock[2]}:00+05:30`)
  if (Number.isNaN(moment.getTime())) return null
  const back = istParts(moment)
  return back.year === Number(day[1]) && back.month === Number(day[2]) && back.day === Number(day[3]) ? moment : null
}

const DAY = 86_400_000
const isMidnight = (moment: Date) => (moment.getTime() + 5.5 * 3_600_000) % DAY === 0

/** A stored moment as the form's date and time: a discount that ends at midnight ends with the day before. */
function dateFields(moment: Date | null, ends: boolean): { date: string; time: string } {
  if (!moment) return { date: '', time: '' }
  const midnight = isMidnight(moment)
  const shown = ends && midnight ? new Date(moment.getTime() - 1) : moment
  const { year, month, day, hour } = istParts(shown)
  const minute = new Date(shown.getTime() + 5.5 * 3_600_000).getUTCMinutes()
  return { date: `${year}-${pad(month)}-${pad(day)}`, time: midnight ? '' : `${pad(hour)}:${pad(minute)}` }
}

/** "1 December", "1 December, 6 pm", with the year when it is not this one. */
function momentWords(moment: Date, ends: boolean, now: Date): string {
  const midnight = isMidnight(moment)
  const shown = ends && midnight ? new Date(moment.getTime() - 1) : moment
  const day = istParts(shown).year === istParts(now).year ? formatDayMonth(shown) : formatFullDate(shown)
  return midnight ? day : `${day}, ${formatTime(shown)}`
}

/** When a discount applies, for the list: "1 December to 31 December", "Until 31 December", "From 24 December, 6 pm", "No end date". */
export function discountDates(discount: Pick<Discount, 'startsAt' | 'endsAt'>, now: Date): string {
  const { startsAt, endsAt } = discount
  if (startsAt && endsAt) return `${momentWords(startsAt, false, now)} to ${momentWords(endsAt, true, now)}`
  if (endsAt) return `Until ${momentWords(endsAt, true, now)}`
  if (startsAt) return `From ${momentWords(startsAt, false, now)}`
  return 'No end date'
}

/* ───────────────────────── What state it is in ───────────────────────── */

export type DiscountState = 'active' | 'scheduled' | 'paused' | 'redeemed' | 'ended'

export function discountState(discount: Pick<Discount, 'startsAt' | 'endsAt'> & { active: boolean; totalLimit: number | null; uses: number }, now: Date): DiscountState {
  if (hasEnded(discount, now)) return 'ended'
  if (!discount.active) return 'paused'
  if (discount.totalLimit !== null && discount.uses >= discount.totalLimit) return 'redeemed'
  return hasStarted(discount, now) ? 'active' : 'scheduled'
}

/** The order of the list: what customers can use now, then what is coming, then what is over. */
export const STATE_ORDER: Record<DiscountState, number> = { active: 0, scheduled: 1, paused: 2, redeemed: 3, ended: 4 }

/* ───────────────────────── Reading what was typed ───────────────────────── */

/** The largest percentage: every order keeps an amount to pay. */
export const MAX_PERCENT = 90
export const MAX_ITEMS = 10

const text = z.string().max(200).catch('')
const shape = z.object({
  kind: z.enum(['code', 'offer']),
  code: text,
  type: z.enum(['percent', 'amount', 'bundle', 'multibuy']),
  percent: text,
  cap: text,
  amount: text,
  quantity: text,
  price: text,
  goods: text,
  minimumGoods: text,
  firstOrderOnly: z.boolean().catch(false),
  totalLimit: text,
  customerLimit: text,
  everyCategory: z.boolean().catch(true),
  categoryIds: z.array(z.number().int().positive()).max(200).catch([]),
  includesSale: z.boolean().catch(false),
  startDate: text,
  startTime: text,
  endDate: text,
  endTime: text,
})

/** When a discount or a sale applies, as typed in Indian time. */
export type PeriodFields = Pick<DiscountFormValue, 'startDate' | 'startTime' | 'endDate' | 'endTime'>

/** The start and the end typed, each null when left blank, with what is wrong beside its date. */
export function readPeriod(v: PeriodFields): { startsAt: Date | null; endsAt: Date | null; errors: Partial<Record<keyof PeriodFields, string>> } {
  const errors: Partial<Record<keyof PeriodFields, string>> = {}
  const startsAt = v.startDate ? istMoment(v.startDate, v.startTime) : null
  if (v.startDate && !startsAt) errors.startDate = 'Enter a valid date.'
  if (!v.startDate && v.startTime) errors.startDate = 'Enter the start date, or clear the start time.'
  const endDay = v.endDate ? istMoment(v.endDate, v.endTime) : null
  if (v.endDate && !endDay) errors.endDate = 'Enter a valid date.'
  if (!v.endDate && v.endTime) errors.endDate = 'Enter the end date, or clear the end time.'
  // A day without a time is a last day: it stops at the midnight after it.
  const endsAt = endDay && !v.endTime ? new Date(endDay.getTime() + DAY) : endDay
  if (startsAt && endsAt && endsAt <= startsAt) errors.endDate = 'The end must be after the start.'
  return { startsAt, endsAt, errors }
}

export type DiscountErrors = Partial<Record<keyof DiscountFormValue, string>>

function whole(typed: string, from: number, to: number): number | null {
  const plain = withoutSeparators(typed.replace(/\s/g, ''))
  if (!plain || !/^\d{1,7}$/.test(plain)) return null
  const n = Number(plain)
  return n >= from && n <= to ? n : null
}

function rupees(typed: string): Paise | null {
  const paise = parseRupees(typed)
  return paise !== null && paise >= 100 && paise <= MAX_PRICE ? paise : null
}

/** A plural in the words of the shop, used inside a sentence: "shirts", "linen shirts", "T-shirts". */
const GOODS = /^[\p{L}][\p{L}’' -]{1,29}$/u

/**
 * A discount as typed, checked: its terms, or the problem with each field. A field the chosen kind
 * or type does not use is ignored, so nothing left in it from another choice is stored or refused.
 */
export function readDiscount(input: unknown): { ok: true; terms: DiscountTerms } | { ok: false; errors: DiscountErrors } {
  const parsed = shape.safeParse(input)
  if (!parsed.success) return { ok: false, errors: { kind: 'Please reload the page and try again.' } }
  const v = parsed.data
  const errors: DiscountErrors = {}
  const isCode = v.kind === 'code'

  const code = isCode ? normaliseCode(v.code) : null
  if (code !== null && !CODE_PATTERN.test(code)) errors.code = 'Enter a code of 3 to 20 letters and numbers, for example WELCOME10.'

  const percent = whole(v.percent, 1, MAX_PERCENT)
  const quantity = whole(v.quantity, 2, MAX_ITEMS)
  let rule: DiscountRule | null = null
  if (v.type === 'percent') {
    const cap = v.cap.trim() ? rupees(v.cap) : null
    if (percent === null) errors.percent = `Enter a whole percentage from 1 to ${MAX_PERCENT}.`
    if (v.cap.trim() && cap === null) errors.cap = 'Enter a whole number of rupees, for example 200, or leave this field blank.'
    if (percent !== null && !errors.cap) rule = { type: 'percent', percent, cap }
  } else if (v.type === 'amount') {
    const amount = rupees(v.amount)
    if (amount === null) errors.amount = 'Enter a whole number of rupees, for example 200.'
    else rule = { type: 'amount', amount }
  } else {
    if (quantity === null) errors.quantity = `Enter a number of items from 2 to ${MAX_ITEMS}.`
    if (v.type === 'bundle') {
      const price = rupees(v.price)
      if (price === null) errors.price = 'Enter a whole number of rupees, for example 1,799.'
      else if (quantity !== null) rule = { type: 'bundle', quantity, price }
    } else {
      if (percent === null) errors.percent = `Enter a whole percentage from 1 to ${MAX_PERCENT}.`
      else if (quantity !== null) rule = { type: 'multibuy', quantity, percent }
    }
  }

  const minimumGoods = v.minimumGoods.trim() ? rupees(v.minimumGoods) : 0
  if (minimumGoods === null) errors.minimumGoods = 'Enter a whole number of rupees, for example 1,999, or leave this field blank.'
  // An amount off every order could leave nothing to pay, which no payment method accepts.
  else if (rule?.type === 'amount' && minimumGoods <= rule.amount) errors.minimumGoods = 'Enter a minimum order value above the amount off, so that every order has an amount to pay.'

  const goods = v.goods.trim().replace(/\s+/g, ' ')
  if (namesItems(v)) {
    if (!GOODS.test(goods)) errors.goods = 'Enter what the items are called, for example shirts. Up to 30 letters.'
    else if (/^\p{Lu}\p{Ll}/u.test(goods)) errors.goods = `Use lower case, as in a sentence: ${goods.charAt(0).toLowerCase()}${goods.slice(1)}.`
  }
  const categoryIds = v.everyCategory ? [] : [...new Set(v.categoryIds)].sort((a, b) => a - b)
  if (!v.everyCategory && categoryIds.length === 0) errors.categoryIds = 'Choose at least one category.'

  const totalLimit = isCode && v.totalLimit.trim() ? whole(v.totalLimit, 1, 1_000_000) : null
  if (isCode && v.totalLimit.trim() && totalLimit === null) errors.totalLimit = 'Enter a whole number, for example 500, or leave this field blank.'
  const customerLimit = isCode && v.customerLimit.trim() ? whole(v.customerLimit, 1, 1_000) : null
  if (isCode && v.customerLimit.trim() && customerLimit === null) errors.customerLimit = 'Enter a whole number, for example 1, or leave this field blank.'

  const { startsAt, endsAt, errors: periodErrors } = readPeriod(v)
  Object.assign(errors, periodErrors)

  if (Object.keys(errors).length || !rule) return { ok: false, errors }
  return {
    ok: true,
    terms: {
      kind: v.kind,
      code,
      rule,
      goods: namesItems(v) ? goods : 'items',
      minimumGoods: minimumGoods ?? 0,
      firstOrderOnly: isCode && v.firstOrderOnly,
      totalLimit,
      customerLimit,
      categoryIds,
      includesSale: v.includesSale,
      startsAt,
      endsAt,
    },
  }
}

/** A stored discount as its editor holds it. */
export function discountToForm(discount: DiscountTerms): DiscountFormValue {
  const { rule } = discount
  const start = dateFields(discount.startsAt, false)
  const end = dateFields(discount.endsAt, true)
  return {
    ...NEW_DISCOUNT,
    kind: discount.kind,
    code: discount.code ?? '',
    type: rule.type,
    percent: rule.type === 'percent' || rule.type === 'multibuy' ? String(rule.percent) : '',
    cap: rule.type === 'percent' ? rupeesForField(rule.cap) : '',
    amount: rule.type === 'amount' ? rupeesForField(rule.amount) : '',
    quantity: rule.type === 'bundle' || rule.type === 'multibuy' ? String(rule.quantity) : NEW_DISCOUNT.quantity,
    price: rule.type === 'bundle' ? rupeesForField(rule.price) : '',
    goods: discount.goods,
    minimumGoods: discount.minimumGoods ? rupeesForField(discount.minimumGoods) : '',
    firstOrderOnly: discount.firstOrderOnly,
    totalLimit: discount.totalLimit === null ? '' : String(discount.totalLimit),
    customerLimit: discount.customerLimit === null ? '' : String(discount.customerLimit),
    everyCategory: discount.categoryIds.length === 0,
    categoryIds: [...discount.categoryIds],
    includesSale: discount.includesSale,
    startDate: start.date,
    startTime: start.time,
    endDate: end.date,
    endTime: end.time,
  }
}

/* ───────────────────────── What it does, beside the form ───────────────────────── */

/** A product on sale now, as the editor's example reads it. */
export interface DiscountProduct {
  name: string
  price: Paise
  categoryId: number
  onSale: boolean
}

export interface DiscountEffect {
  /** How many of the products on sale it covers. */
  covered: number
  /** Items on Sale in its categories that it leaves out. */
  saleLeftOut: number
  /** An order it applies to, with the dearest product it covers; null when it saves nothing on any. */
  example: { quantity: number; product: string; goods: Paise; pays: Paise; saves: Paise } | null
}

/** What a discount does to the products on sale now: how many it covers, and one order worked out. */
export function discountEffect(discount: Pick<Discount, 'rule' | 'minimumGoods' | 'categoryIds' | 'includesSale'>, products: readonly DiscountProduct[]): DiscountEffect {
  const covered = products.filter((product) => coversItem(discount, product))
  const saleLeftOut = products.filter((product) => product.onSale && !coversItem(discount, product) && coversItem({ ...discount, includesSale: true }, product)).length
  const dearest = covered.reduce<DiscountProduct | null>((top, product) => (!top || product.price > top.price ? product : top), null)
  if (!dearest) return { covered: 0, saleLeftOut, example: null }
  const few = discount.rule.type === 'bundle' || discount.rule.type === 'multibuy' ? discount.rule.quantity : 1
  const quantity = Math.max(few, Math.ceil(discount.minimumGoods / dearest.price))
  const line: DiscountLine = { key: 0, unitPrice: dearest.price, quantity, categoryId: dearest.categoryId, onSale: dearest.onSale }
  const saves = savingOf(discount, [line]).amount
  const goods = dearest.price * quantity
  return { covered: covered.length, saleLeftOut, example: saves > 0 ? { quantity, product: dearest.name, goods, pays: goods - saves, saves } : null }
}
