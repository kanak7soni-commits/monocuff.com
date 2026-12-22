/**
 * Discount codes and offers (STITCHFORD.md §6), the rules alone: which items a discount covers, what
 * it saves, how the saving is shared between the items to the paisa, which discount an order gets,
 * and every sentence a customer reads about it. Pure: src/server/discounts.ts reads the discounts
 * and how often each was used; `totals()` (src/lib/pricing.ts) takes the saving off the goods.
 *
 * One discount applies to an order: the larger saving of the best offer and the code entered. At the
 * same saving the offer applies, so a code that can be used once is kept for another order.
 */

import { formatWeekdayDate } from './dates'
import { formatINR, sum, type Paise } from './money'

/** What a discount takes off. */
export type DiscountRule =
  /** A percentage of the items it covers, to a most where one is set: "10% off, up to ₹200". */
  | { type: 'percent'; percent: number; cap: Paise | null }
  /** A fixed amount: "₹200 off". */
  | { type: 'amount'; amount: Paise }
  /** A price for any few items together: "Any 2 shirts for ₹1,799". */
  | { type: 'bundle'; quantity: number; price: Paise }
  /** A percentage once there are enough items: "10% off 3 or more shirts". */
  | { type: 'multibuy'; quantity: number; percent: number }

export interface Discount {
  id: number
  /** A code is entered by the customer; an offer applies by itself. */
  kind: 'code' | 'offer'
  /** What the customer enters, in capitals; null for an offer. */
  code: string | null
  rule: DiscountRule
  /** What its label calls the items it covers, as a plural inside a sentence: "shirts", "linen shirts". */
  goods: string
  /** The least the goods in the bag come to, before any discount; 0 for no minimum. */
  minimumGoods: Paise
  firstOrderOnly: boolean
  /** The categories it covers; empty: every category. */
  categoryIds: readonly number[]
  /** Items on Sale are left out unless the discount includes them. */
  includesSale: boolean
  startsAt: Date | null
  /** The moment it stops: midnight after its last day, for a discount that ends with a day. */
  endsAt: Date | null
}

/** A line of the bag, as a discount reads it. */
export interface DiscountLine {
  /** The line's own number, which its share of the saving is given by. */
  key: number
  unitPrice: Paise
  quantity: number
  categoryId: number
  onSale: boolean
}

export interface Saving {
  /** What comes off the goods. */
  amount: Paise
  /** Each line's share, by its key: whole paise that add up to `amount`. */
  byLine: ReadonlyMap<number, Paise>
}

const NOTHING: Saving = { amount: 0, byLine: new Map() }

/* ───────────────────────── The code as typed ───────────────────────── */

/** A code as it is stored and compared: "welcome 10" → "WELCOME10". */
export function normaliseCode(typed: string): string {
  return typed.replace(/\s+/g, '').toUpperCase()
}

/** What a code may be: 3 to 20 capitals and figures, so it can be read out and typed on any phone. */
export const CODE_PATTERN = /^[A-Z0-9]{3,20}$/

/* ───────────────────────── What it covers and saves ───────────────────────── */

export function coversItem(discount: Pick<Discount, 'categoryIds' | 'includesSale'>, item: { categoryId: number; onSale: boolean }): boolean {
  if (item.onSale && !discount.includesSale) return false
  return discount.categoryIds.length === 0 || discount.categoryIds.includes(item.categoryId)
}

const valueOf = (line: DiscountLine) => line.unitPrice * line.quantity
const goodsValue = (lines: readonly DiscountLine[]) => sum(lines.map(valueOf))
const unitCount = (lines: readonly DiscountLine[]) => lines.reduce((n, line) => n + line.quantity, 0)

/**
 * An amount shared between values in proportion to them, in whole paise; the paise left over go to
 * the largest values, one each. No value is ever given more than itself while the amount is at most
 * their sum.
 */
export function share(amount: Paise, values: readonly Paise[]): Paise[] {
  const total = sum(values)
  if (total <= 0 || amount <= 0) return values.map(() => 0)
  const shares = values.map((value) => Number((BigInt(amount) * BigInt(value)) / BigInt(total)))
  const dearestFirst = values.map((_, index) => index).sort((a, b) => values[b]! - values[a]! || a - b)
  let left = amount - sum(shares)
  for (const index of dearestFirst) {
    if (left <= 0) break
    shares[index]! += 1
    left -= 1
  }
  return shares
}

/** A percentage of some goods, up to the next whole rupee: totals stay in rupees and the customer never gets less than the percentage. */
const percentOf = (goods: Paise, percent: number): Paise => Math.min(goods, Math.ceil((goods * percent) / 10_000) * 100)

function acrossLines(amount: Paise, lines: readonly DiscountLine[]): Saving {
  if (amount <= 0) return NOTHING
  const shares = share(amount, lines.map(valueOf))
  return { amount, byLine: new Map(lines.map((line, index) => [line.key, shares[index]!])) }
}

/**
 * Any few items for a price: the dearest items are grouped first, which saves the customer the most,
 * and a group whose items cost no more than the price is left as it is.
 */
function bundles(lines: readonly DiscountLine[], quantity: number, price: Paise): Saving {
  const units = lines.flatMap((line) => Array.from({ length: line.quantity }, () => line)).sort((a, b) => b.unitPrice - a.unitPrice)
  const byLine = new Map<number, Paise>()
  let amount = 0
  for (let from = 0; from + quantity <= units.length; from += quantity) {
    const group = units.slice(from, from + quantity)
    const prices = group.map((line) => line.unitPrice)
    const saving = sum(prices) - price
    // The groups after it hold cheaper items, so none of them saves anything either.
    if (saving <= 0) break
    amount += saving
    share(saving, prices).forEach((paise, index) => {
      const { key } = group[index]!
      byLine.set(key, (byLine.get(key) ?? 0) + paise)
    })
  }
  return amount > 0 ? { amount, byLine } : NOTHING
}

/** What a discount takes off these lines; nothing when they do not meet its terms. (Dates and limits are `refusal()`'s.) */
export function savingOf(discount: Pick<Discount, 'rule' | 'minimumGoods' | 'categoryIds' | 'includesSale'>, lines: readonly DiscountLine[]): Saving {
  if (goodsValue(lines) < discount.minimumGoods) return NOTHING
  const covered = lines.filter((line) => line.quantity > 0 && coversItem(discount, line))
  if (!covered.length) return NOTHING
  const goods = goodsValue(covered)
  const { rule } = discount
  switch (rule.type) {
    case 'percent': {
      const off = percentOf(goods, rule.percent)
      return acrossLines(rule.cap === null ? off : Math.min(off, rule.cap), covered)
    }
    case 'amount':
      return acrossLines(Math.min(rule.amount, goods), covered)
    case 'bundle':
      return bundles(covered, rule.quantity, rule.price)
    case 'multibuy':
      return unitCount(covered) >= rule.quantity ? acrossLines(percentOf(goods, rule.percent), covered) : NOTHING
  }
}

/* ───────────────────────── An order line after its discount ───────────────────────── */

/** An order line's price and its share of the order's discount. */
export interface DiscountedLine {
  unitPrice: Paise
  quantity: number
  /** The whole line's share, for all its units. */
  discount: Paise
}

/**
 * What each unit of a line costs after the discount: its units share the line's discount equally, a
 * paisa more on some where it does not divide, always the same ones, so the units add up to the line.
 */
export function unitPrices(line: DiscountedLine): Paise[] {
  const upTo = (units: number) => Math.round((line.discount * units) / line.quantity)
  return Array.from({ length: line.quantity }, (_, index) => line.unitPrice - (upTo(index + 1) - upTo(index)))
}

/**
 * What was paid for some units of a line, after `before` of them were already returned: every return
 * of the line together refunds exactly what was paid for it.
 */
export function paidForUnits(line: DiscountedLine, count: number, before = 0): Paise {
  return sum(unitPrices(line).slice(before, before + count))
}

/* ───────────────────────── What a customer reads ───────────────────────── */

/**
 * A discount in words, always worked out from its terms so it can never say anything else: "Any 2
 * shirts for ₹1,799", "10% off 3 or more shirts", "10% off your first order, up to ₹200", "₹200 off
 * orders of ₹1,999 or more", "15% off linen shirts".
 */
export function discountLabel(discount: Pick<Discount, 'rule' | 'goods' | 'minimumGoods' | 'firstOrderOnly' | 'categoryIds'>): string {
  const { rule, goods } = discount
  if (rule.type === 'bundle') return `Any ${rule.quantity} ${goods} for ${formatINR(rule.price)}`
  if (rule.type === 'multibuy') return `${rule.percent}% off ${rule.quantity} or more ${goods}`
  const off = rule.type === 'percent' ? `${rule.percent}% off` : `${formatINR(rule.amount)} off`
  const everything = discount.categoryIds.length === 0
  const from = discount.minimumGoods > 0 ? ` of ${formatINR(discount.minimumGoods)} or more` : ''
  const order = discount.firstOrderOnly ? `your first order${from}` : from ? `orders${from}` : null
  const on = everything ? (order ?? 'your order') : order ? `${goods} on ${order}` : goods
  return `${off} ${on}${rule.type === 'percent' && rule.cap !== null ? `, up to ${formatINR(rule.cap)}` : ''}`
}

/** A discount's label inside a sentence: "any 2 shirts for ₹1,799". */
export function labelInSentence(label: string): string {
  return label.startsWith('Any ') ? `any ${label.slice(4)}` : label
}

/** What an order's discount row is called: "Any 2 shirts for ₹1,799", "Code WELCOME10". */
export function discountRowLabel(applied: { code: string | null; label: string }): string {
  return applied.code ? `Code ${applied.code}` : applied.label
}

/** What is known of a code besides its terms: whether it is switched on, and how often it was used. */
export interface CodeStanding {
  discount: Discount
  active: boolean
  /** Orders that used it, not counting unpaid ones that ended. */
  uses: number
  totalLimit: number | null
  /** The same for this customer's mobile number; 0 while it is not known. */
  customerUses: number
  customerLimit: number | null
  /** This customer has ordered before; false while the mobile number is not known (checked again when the order is placed). */
  hasOrdered: boolean
}

export const UNKNOWN_CODE = 'This code is not recognised. Please check it and try again.'

/** A date a discount ends on is its last day: the moment before it stops. */
const lastDay = (endsAt: Date) => formatWeekdayDate(new Date(endsAt.getTime() - 1))

export function hasStarted(discount: Pick<Discount, 'startsAt'>, now: Date): boolean {
  return discount.startsAt === null || discount.startsAt <= now
}

export function hasEnded(discount: Pick<Discount, 'endsAt'>, now: Date): boolean {
  return discount.endsAt !== null && discount.endsAt <= now
}

export function isRunning(discount: Pick<Discount, 'startsAt' | 'endsAt'>, now: Date): boolean {
  return hasStarted(discount, now) && !hasEnded(discount, now)
}

/**
 * Why this customer cannot use a code at all, whatever is in the bag: it does not exist, its dates
 * or its limits are over, or it is not for them. Null when only the bag decides.
 */
export function codeProblem(standing: CodeStanding | null, now: Date): string | null {
  if (!standing) return UNKNOWN_CODE
  const { discount } = standing
  if (hasEnded(discount, now)) return `This code expired on ${lastDay(discount.endsAt!)}.`
  if (!standing.active) return 'This code is currently unavailable.'
  if (!hasStarted(discount, now)) return `This code can be used from ${formatWeekdayDate(discount.startsAt!)}.`
  if (standing.totalLimit !== null && standing.uses >= standing.totalLimit) return 'This code has been fully redeemed and is no longer available.'
  if (standing.customerLimit !== null && standing.customerUses >= standing.customerLimit) return 'You have already used this code.'
  if (discount.firstOrderOnly && standing.hasOrdered) return 'This code is valid on your first order only.'
  return null
}

/** Why a code takes nothing off this bag, in a plain sentence; null when it does, and for an empty bag. */
export function refusal(standing: CodeStanding | null, lines: readonly DiscountLine[], now: Date): string | null {
  const problem = codeProblem(standing, now)
  if (problem || !standing) return problem
  const { discount } = standing
  if (!lines.length) return null
  const covered = lines.filter((line) => coversItem(discount, line))
  if (!covered.length) {
    const onlySale = lines.some((line) => line.onSale && coversItem({ ...discount, includesSale: true }, line))
    return onlySale ? 'This code does not apply to Sale items.' : `This code applies to ${discount.goods} only.`
  }
  const short = discount.minimumGoods - goodsValue(lines)
  if (short > 0) return `This code applies to orders of ${formatINR(discount.minimumGoods)} or more. Add items worth ${formatINR(short)} to use it.`
  if (savingOf(discount, lines).amount > 0) return null
  const { rule } = discount
  const missing = rule.type === 'multibuy' || rule.type === 'bundle' ? rule.quantity - unitCount(covered) : 0
  return missing > 0 ? `This code applies to ${rule.type === 'multibuy' ? `${rule.quantity} or more` : `any ${(rule as { quantity: number }).quantity}`} ${discount.goods}. Add ${missing} more to use it.` : 'This code does not reduce the price of the items in your bag.'
}

/* ───────────────────────── The one discount an order gets ───────────────────────── */

export interface AppliedDiscount {
  id: number
  kind: 'code' | 'offer'
  code: string | null
  /** The discount in words, kept with the order: "Any 2 shirts for ₹1,799". */
  label: string
  amount: Paise
  byLine: ReadonlyMap<number, Paise>
}

export interface CodeOutcome {
  code: string
  applied: boolean
  /** It cannot be used for this order as things stand (`message` says why); false when it applies, or another discount saves more. */
  refused: boolean
  /** Why it takes nothing off, or why something else applies; null when it applies. */
  message: string | null
}

export interface DiscountDecision {
  applied: AppliedDiscount | null
  /** What became of the code entered; null when none was. */
  code: CodeOutcome | null
}

const asApplied = (discount: Discount, saving: Saving): AppliedDiscount => ({
  id: discount.id,
  kind: discount.kind,
  code: discount.code,
  label: discountLabel(discount),
  amount: saving.amount,
  byLine: saving.byLine,
})

/** The offer that saves the most on these lines; the older one when two save the same. */
export function bestOffer(offers: readonly Discount[], lines: readonly DiscountLine[], now: Date): AppliedDiscount | null {
  let best: AppliedDiscount | null = null
  for (const offer of [...offers].sort((a, b) => a.id - b.id)) {
    if (!isRunning(offer, now)) continue
    const saving = savingOf(offer, lines)
    if (saving.amount > (best?.amount ?? 0)) best = asApplied(offer, saving)
  }
  return best
}

/**
 * The discount for a bag or an order: the best running offer or the code entered, whichever saves
 * more, and what to say about the code.
 */
export function decide(lines: readonly DiscountLine[], offers: readonly Discount[], entered: { code: string; standing: CodeStanding | null } | null, now: Date): DiscountDecision {
  const offer = bestOffer(offers, lines, now)
  if (!entered) return { applied: offer, code: null }
  const problem = refusal(entered.standing, lines, now)
  if (problem || !entered.standing) return { applied: offer, code: { code: entered.code, applied: false, refused: true, message: problem ?? UNKNOWN_CODE } }
  const own = asApplied(entered.standing.discount, savingOf(entered.standing.discount, lines))
  if (own.amount > 0 && own.amount > (offer?.amount ?? 0)) return { applied: own, code: { code: entered.code, applied: true, refused: false, message: null } }
  // An empty bag: the code is kept and says nothing until there is something to take it off.
  if (!offer) return { applied: null, code: { code: entered.code, applied: false, refused: false, message: null } }
  const message =
    own.amount === offer.amount
      ? `${offer.label} saves you the same amount, so ${entered.code} was not used.`
      : `${offer.label} saves you more, so ${entered.code} was not used.`
  return { applied: offer, code: { code: entered.code, applied: false, refused: false, message } }
}

/* ───────────────────────── Offers told before they apply ───────────────────────── */

/**
 * The line in the bag when one or two more items would bring a larger saving: "Add 1 more to get any
 * 2 shirts for ₹1,799." Only when adding an item like the dearest one already there would save more
 * than the bag saves now, so the line never promises a saving that does not come.
 */
export function nextOffer(offers: readonly Discount[], lines: readonly DiscountLine[], now: Date, savedNow: Paise = 0): string | null {
  for (const offer of [...offers].sort((a, b) => a.id - b.id)) {
    if (!isRunning(offer, now)) continue
    const covered = lines.filter((line) => coversItem(offer, line))
    const dearest = covered.reduce<DiscountLine | null>((top, line) => (!top || line.unitPrice > top.unitPrice ? line : top), null)
    if (!dearest) continue
    const { rule } = offer
    const units = unitCount(covered)
    if (rule.type === 'bundle' || rule.type === 'multibuy') {
      const over = rule.type === 'bundle' ? units % rule.quantity : units
      const missing = rule.quantity - over
      if (over === 0 || missing <= 0) continue
      const withMore = savingOf(offer, [...lines, { ...dearest, key: -1, quantity: missing }]).amount
      if (withMore <= savedNow) continue
      if (rule.type === 'multibuy') return `Add ${missing} more to get ${rule.percent}% off your ${offer.goods}.`
      return units < rule.quantity
        ? `Add ${missing} more to get ${labelInSentence(discountLabel(offer))}.`
        : `Add ${missing} more to use the offer again: ${labelInSentence(discountLabel(offer))}.`
    }
    const short = offer.minimumGoods - goodsValue(lines)
    if (short <= 0) continue
    if (savingOf({ ...offer, minimumGoods: 0 }, lines).amount <= savedNow) continue
    return `Add items worth ${formatINR(short)} to get ${discountLabel(offer)}.`
  }
  return null
}

/**
 * The offers a product page tells of: those running that cover the product and that it can bring a
 * saving to. "Any 2 for ₹1,799" is left out on a shirt at ₹699, two of which already cost less.
 */
export function offersFor(offers: readonly Discount[], product: { unitPrice: Paise; categoryId: number; onSale: boolean }, now: Date): string[] {
  return offers
    .filter((offer) => isRunning(offer, now) && coversItem(offer, product))
    .filter((offer) => offer.rule.type !== 'bundle' || product.unitPrice * offer.rule.quantity > offer.rule.price)
    .sort((a, b) => a.id - b.id)
    .map(discountLabel)
}
