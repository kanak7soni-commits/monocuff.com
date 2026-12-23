/**
 * Discount codes and offers (STITCHFORD.md §6), the rules alone: which items a discount covers, what
 * it saves, how the saving is shared between the items to the paisa, which discount an order gets,
 * and every sentence a customer reads about it. Pure: src/server/discounts.ts reads the discounts
 * and how often each was used; `totals()` (src/lib/pricing.ts) takes the saving off the goods.
 *
 * One discount applies to an order: the larger saving of the best offer and the code entered. At the
 * same saving the offer applies, so a code that can be used once is kept for another order. What an
 * order saves is counted with its delivery (`onOrder`): free delivery saves its fee, and a discount
 * that takes the goods below the free delivery threshold saves that much less.
 */

import { formatDate, formatMoment, isMidnight } from './dates'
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
  /** The lowest priced of every few items free: "Buy 2 shirts, get 1 free". */
  | { type: 'getfree'; buy: number; free: number }
  /** Standard delivery at no charge, whatever is in the order: "Free delivery on orders of ₹799 or more". */
  | { type: 'delivery' }

export interface Discount {
  id: number
  /** A code is entered by the customer; an offer applies by itself. */
  kind: 'code' | 'offer'
  /** What the customer enters, in capitals; null for an offer. */
  code: string | null
  rule: DiscountRule
  /** What its label calls the items it covers, as a plural inside a sentence: "shirts", "linen shirts" (as staff typed it, or `goodsWord`). */
  goods: string
  /** The least the goods in the bag come to, before any discount; 0 for no minimum. */
  minimumGoods: Paise
  firstOrderOnly: boolean
  /** For orders paid online: UPI, card or net banking. */
  onlineOnly: boolean
  /** The categories it covers; empty: every category. */
  categoryIds: readonly number[]
  /** The products it covers in place of categories: those chosen, or a collection's now. Empty: none of them is left, so it covers nothing. */
  productIds: readonly number[] | null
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
  productId: number
  categoryId: number
  onSale: boolean
}

/** The categories and products a discount covers, and whether Sale items are among them. */
export type Coverage = Pick<Discount, 'categoryIds' | 'productIds' | 'includesSale'>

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

export function coversItem(discount: Coverage, item: { productId: number; categoryId: number; onSale: boolean }): boolean {
  if (item.onSale && !discount.includesSale) return false
  if (discount.productIds) return discount.productIds.includes(item.productId)
  return discount.categoryIds.length === 0 || discount.categoryIds.includes(item.categoryId)
}

/** Whether it covers every product, Sale items apart. */
export function coversEverything(discount: Pick<Discount, 'categoryIds' | 'productIds'>): boolean {
  return discount.productIds === null && discount.categoryIds.length === 0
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
 * A saving on every full group of `size` items: the dearest are grouped first, which saves the customer
 * the most, and what a group saves (`saves`, from its prices, the dearest first) is shared between its
 * items in proportion to them. Items left over, and a group that saves nothing, are left as they are.
 */
function inGroups(lines: readonly DiscountLine[], size: number, saves: (prices: readonly Paise[]) => Paise): Saving {
  const units = lines.flatMap((line) => Array.from({ length: line.quantity }, () => line)).sort((a, b) => b.unitPrice - a.unitPrice)
  const byLine = new Map<number, Paise>()
  let amount = 0
  for (let from = 0; from + size <= units.length; from += size) {
    const group = units.slice(from, from + size)
    const prices = group.map((line) => line.unitPrice)
    const saving = saves(prices)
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

/** How many of the items it covers a discount needs before it saves anything; 0 when any number will do. */
export function itemsNeeded(rule: DiscountRule): number {
  if (rule.type === 'getfree') return rule.buy + rule.free
  return rule.type === 'bundle' || rule.type === 'multibuy' ? rule.quantity : 0
}

/** What a discount takes off the prices of these lines; nothing when they do not meet its terms. (Dates and limits are `refusal()`'s; free delivery is `onOrder()`'s.) */
export function savingOf(discount: Pick<Discount, 'rule' | 'minimumGoods'> & Coverage, lines: readonly DiscountLine[]): Saving {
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
      return inGroups(covered, rule.quantity, (prices) => sum(prices) - rule.price)
    case 'getfree':
      return inGroups(covered, rule.buy + rule.free, (prices) => sum(prices.slice(rule.buy)))
    case 'multibuy':
      return unitCount(covered) >= rule.quantity ? acrossLines(percentOf(goods, rule.percent), covered) : NOTHING
    case 'delivery':
      return NOTHING
  }
}

/* ───────────────────────── What it saves on an order ───────────────────────── */

/** How an order is delivered and paid for, as far as its discount goes. Left out: no delivery to pay for, paid online. */
export interface OrderTerms {
  /** What its delivery costs when the goods come to this much after a discount (`orderTerms`, src/lib/bag-pricing.ts). */
  deliveryFee?: (goods: Paise) => Paise
  /** Express delivery: free delivery is for standard delivery. */
  express?: boolean
  /** Paid in cash: a discount for paying online does not apply. */
  inCash?: boolean
}

export interface OrderSaving extends Saving {
  /** The standard delivery fee it takes away. */
  delivery: Paise
  /** What the customer pays less in all: discounts are compared by it, and one that saves nothing does not apply. */
  total: Paise
}

/** What a discount saves on an order delivered and paid for this way. */
export function onOrder(discount: Pick<Discount, 'rule' | 'minimumGoods' | 'onlineOnly'> & Coverage, lines: readonly DiscountLine[], terms: OrderTerms = {}): OrderSaving {
  if (discount.onlineOnly && terms.inCash) return { ...NOTHING, delivery: 0, total: 0 }
  const goods = goodsValue(lines)
  const fee = (after: Paise) => (goods > 0 ? (terms.deliveryFee?.(after) ?? 0) : 0)
  if (discount.rule.type === 'delivery') {
    const delivery = goods >= discount.minimumGoods && !terms.express ? fee(goods) : 0
    return { ...NOTHING, delivery, total: delivery }
  }
  const saving = savingOf(discount, lines)
  return { ...saving, delivery: 0, total: saving.amount > 0 ? saving.amount + fee(goods) - fee(goods - saving.amount) : 0 }
}

/** What a discount would save once the bag held what it still asks for: enough items, each like the dearest one it covers, and its minimum order value. */
function onceMet(discount: Discount, lines: readonly DiscountLine[], terms: OrderTerms): Paise {
  if (discount.rule.type === 'delivery') {
    const usable = lines.length > 0 && !terms.express && !(discount.onlineOnly && terms.inCash)
    return usable ? (terms.deliveryFee?.(Math.max(goodsValue(lines), discount.minimumGoods)) ?? 0) : 0
  }
  const covered = lines.filter((line) => coversItem(discount, line))
  const dearest = dearestOf(covered)
  if (!dearest) return 0
  const missing = Math.max(0, itemsNeeded(discount.rule) - unitCount(covered))
  const full = missing ? [...lines, { ...dearest, key: -1, quantity: missing }] : lines
  const short = discount.minimumGoods - goodsValue(full)
  return onOrder(discount, short > 0 ? [...full, { ...dearest, key: -2, unitPrice: short, quantity: 1 }] : full, terms).total
}

const dearestOf = (lines: readonly DiscountLine[]) => lines.reduce<DiscountLine | null>((top, line) => (!top || line.unitPrice > top.unitPrice ? line : top), null)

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

/* ───────────────────────── What the items covered are called ───────────────────────── */

/** What a discount for some items calls them when no one name fits them all. */
export const ELIGIBLE = 'eligible items'

/** Names the shop's items go by, inside a sentence. A category or collection hidden from the shop has none: its name is not told there. */
export interface GoodsWords {
  /** Every category, with whether it holds shirts, and anything else, in the shop now. */
  categories: readonly { id: number; word: string | null; shirts: boolean; others: boolean }[]
  collections: readonly { id: number; word: string | null }[]
}

/** What a discount covers, as it is stored: a collection's products are not read. */
export interface Covered {
  categoryIds: readonly number[]
  collectionId: number | null
  productIds: readonly number[] | null
}

/** A collection's name for its items: "festive shirts" as it is, and "items from the Office Edit", which names none. */
const itemsOf = (name: string | null) => (name === null || /shirts$/i.test(name) ? name : `items from ${name}`)

/**
 * What the items covered are called until staff type something else: the name of the one category or
 * collection. Everything in the shop is "shirts" while it shows only shirts and "items" otherwise, and
 * so are categories that together hold all of it; those that hold all its shirts, and only shirts, are
 * "shirts". Any others have no name in common.
 */
export function goodsWord(covered: Covered, words: GoodsWords): string {
  if (covered.collectionId !== null) return itemsOf(words.collections.find((one) => one.id === covered.collectionId)?.word ?? null) ?? ELIGIBLE
  if (covered.productIds !== null) return ELIGIBLE
  const isCovered = ({ id }: { id: number }) => !covered.categoryIds.length || covered.categoryIds.includes(id)
  const inIt = words.categories.filter(isCovered)
  if (covered.categoryIds.length === 1) return inIt[0]?.word ?? ELIGIBLE
  const left = words.categories.filter((one) => !isCovered(one))
  const onlyShirts = inIt.some((one) => one.shirts) && !inIt.some((one) => one.others)
  if (onlyShirts && !left.some((one) => one.shirts)) return 'shirts'
  return left.some((one) => one.shirts || one.others) ? ELIGIBLE : 'items'
}

/**
 * A discount as its rules and its words read it: the items covered as plain product ids, a collection's
 * among them, and the name they go by. `productsOf` answers for a collection.
 */
export function withCoverage<T extends Covered & { goods: string }>(stored: T, words: GoodsWords, productsOf: (collectionId: number) => readonly number[]): Omit<T, 'collectionId' | 'productIds'> & { productIds: readonly number[] | null } {
  const { collectionId, productIds, ...terms } = stored
  return { ...terms, goods: stored.goods || goodsWord(stored, words), productIds: collectionId === null ? productIds : productsOf(collectionId) }
}

/**
 * Whether the words typed still name what a discount covers. Those that name something else in the shop
 * do not: "shirts" on a discount for linen shirts, or once T-shirts are covered too, and "items" on one
 * for only some of them. "Eligible items" is true of any, and words of the owner's own ("festive
 * shirts") are taken as they are.
 */
export function wordFits(typed: string, covered: Covered, words: GoodsWords): boolean {
  const same = (word: string | null) => word !== null && word.toLowerCase() === typed.trim().toLowerCase()
  const itself = words.collections.find((one) => one.id === covered.collectionId)?.word ?? null
  if (!typed.trim() || same(goodsWord(covered, words)) || same(itself)) return true
  if (same('items')) return covered.collectionId === null && covered.productIds === null && words.categories.every((one) => !(one.shirts || one.others) || !covered.categoryIds.length || covered.categoryIds.includes(one.id))
  const named = [...words.categories.map((one) => one.word), ...words.collections.flatMap(({ word }) => [word, itemsOf(word)])]
  return !['shirts', ...named].some(same)
}

/* ───────────────────────── What a customer reads ───────────────────────── */

const ONLINE = ' when you pay online'

/**
 * A discount in words, always worked out from its terms so it can never say anything else: "Any 2
 * shirts for ₹1,799", "10% off 3 or more shirts", "10% off your first order, up to ₹200", "₹200 off
 * orders of ₹1,999 or more", "15% off linen shirts", "Buy 2 shirts, get 1 free", "Free delivery on
 * orders of ₹799 or more", "5% off your order when you pay online".
 */
export function discountLabel(discount: Pick<Discount, 'rule' | 'goods' | 'minimumGoods' | 'firstOrderOnly' | 'onlineOnly' | 'categoryIds' | 'productIds'>): string {
  const { rule, goods } = discount
  const from = discount.minimumGoods > 0 ? ` of ${formatINR(discount.minimumGoods)} or more` : ''
  const order = discount.firstOrderOnly ? `your first order${from}` : from ? `orders${from}` : null
  const onOrders = order ? ` on ${order}` : ''
  const online = discount.onlineOnly ? ONLINE : ''
  switch (rule.type) {
    case 'bundle':
      return `Any ${rule.quantity} ${goods} for ${formatINR(rule.price)}${onOrders}${online}`
    case 'multibuy':
      return `${rule.percent}% off ${rule.quantity} or more ${goods}${onOrders}${online}`
    case 'getfree':
      // The word is a plural, so one item is counted before it is named.
      return rule.buy === 1 ? `Buy 1, get ${rule.free} free on ${goods}${order ? `, on ${order}` : ''}${online}` : `Buy ${rule.buy} ${goods}, get ${rule.free} free${onOrders}${online}`
    case 'delivery':
      return `Free delivery${onOrders}${online}`
    default: {
      const off = rule.type === 'percent' ? `${rule.percent}% off` : `${formatINR(rule.amount)} off`
      const what = coversEverything(discount) ? (order ?? 'your order') : `${goods}${onOrders}`
      const cap = rule.type === 'percent' && rule.cap !== null ? `, up to ${formatINR(rule.cap)}${online ? ',' : ''}` : ''
      return `${off} ${what}${cap}${online}`
    }
  }
}

/** A discount's label inside a sentence: "any 2 shirts for ₹1,799", "free delivery on orders of ₹799 or more". */
export function labelInSentence(label: string): string {
  return /^(Any|Buy|Free) /.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label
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

/** When a discount stops, in words: its last day ("Saturday 26 December"), or the hour of it when it stops within one ("Saturday 26 December at 6 pm"). */
const endWords = (endsAt: Date, now: Date) => (isMidnight(endsAt) ? formatDate(new Date(endsAt.getTime() - 1), now) : formatMoment(endsAt, now))
/** When it starts, in the same words. */
const startWords = (startsAt: Date, now: Date) => (isMidnight(startsAt) ? formatDate(startsAt, now) : formatMoment(startsAt, now))

/** The sentences there are to say, one after the other; null when there is none. */
const together = (...said: (string | null)[]): string | null => said.filter((one) => one !== null).join(' ') || null

/**
 * What else holds for a discount, told wherever it is told before it is used, as the terms promise:
 * its end and how often each customer can use it, "Valid until Saturday 26 December. One use per
 * customer."; null when it has neither. Its label says the rest. Nobody places a first order twice,
 * whatever the limit of a code for one.
 */
export function discountConditions({ endsAt, firstOrderOnly, customerLimit }: Pick<Discount, 'endsAt' | 'firstOrderOnly'> & Pick<CodeStanding, 'customerLimit'>, now: Date): string | null {
  const uses = customerLimit !== null && firstOrderOnly ? 1 : customerLimit
  return together(
    endsAt ? `Valid until ${endWords(endsAt, now)}.` : null,
    uses === null ? null : uses === 1 ? 'One use per customer.' : `Up to ${uses.toLocaleString('en-IN')} uses per customer.`,
  )
}

/** The end of an offer beside its words in the bag: "Offer valid until Saturday 26 December."; null for one without an end, and for a code, which says so where it is entered (`CodeOutcome.message`). */
export function offerEnds(offer: Pick<Discount, 'kind' | 'endsAt'> | null, now: Date): string | null {
  return offer?.kind === 'offer' && offer.endsAt ? `Offer valid until ${endWords(offer.endsAt, now)}.` : null
}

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
  if (hasEnded(discount, now)) return `This code expired on ${endWords(discount.endsAt!, now)}.`
  if (!standing.active) return 'This code is currently unavailable.'
  if (!hasStarted(discount, now)) return `This code can be used from ${startWords(discount.startsAt!, now)}.`
  if (standing.totalLimit !== null && standing.uses >= standing.totalLimit) return 'This code has been fully redeemed and is no longer available.'
  if (standing.customerLimit !== null && standing.customerUses >= standing.customerLimit) return 'You have already used this code.'
  if (discount.firstOrderOnly && standing.hasOrdered) return 'This code is valid on your first order only.'
  return null
}

/** Why a code cannot be used for what is in this bag, in a plain sentence; null when it can, and for an empty bag. */
export function refusal(standing: CodeStanding | null, lines: readonly DiscountLine[], now: Date): string | null {
  const problem = codeProblem(standing, now)
  if (problem || !standing) return problem
  const { discount } = standing
  const { rule } = discount
  if (!lines.length) return null
  // Free delivery is for the whole order, whatever is in it.
  const covered = rule.type === 'delivery' ? lines : lines.filter((line) => coversItem(discount, line))
  if (!covered.length) {
    const onlySale = lines.some((line) => line.onSale && coversItem({ ...discount, includesSale: true }, line))
    if (onlySale) return 'This code does not apply to Sale items.'
    return discount.goods === ELIGIBLE || discount.goods === 'items' ? 'This code does not apply to the items in your bag.' : `This code applies to ${discount.goods} only.`
  }
  const short = discount.minimumGoods - goodsValue(lines)
  if (short > 0) return `This code applies to orders of ${formatINR(discount.minimumGoods)} or more. Add items worth ${formatINR(short)} to use it.`
  // Whether delivery costs anything is the order's to say (`notUsed`).
  if (rule.type === 'delivery' || savingOf(discount, lines).amount > 0) return null
  const needed = itemsNeeded(rule)
  const missing = needed - unitCount(covered)
  return missing > 0 ? `This code applies to ${rule.type === 'bundle' ? `any ${needed}` : `${needed} or more`} ${discount.goods}. Add ${missing} more to use it.` : 'This code does not reduce the price of the items in your bag.'
}

/* ───────────────────────── The one discount an order gets ───────────────────────── */

export interface AppliedDiscount {
  id: number
  kind: 'code' | 'offer'
  code: string | null
  /** The discount in words, kept with the order: "Any 2 shirts for ₹1,799". */
  label: string
  /** What comes off the goods; 0 for free delivery. */
  amount: Paise
  byLine: ReadonlyMap<number, Paise>
  /** The standard delivery fee it takes away: free delivery alone does. */
  delivery: Paise
  /** What the customer pays less in all. */
  saves: Paise
  /** Only while the order is paid online. */
  onlineOnly: boolean
  endsAt: Date | null
}

export interface CodeOutcome {
  code: string
  applied: boolean
  /** It cannot be used for what is in the bag, or by this customer (`message` says why); false when it applies, when another discount saves more, and when only the delivery or payment chosen leaves it out. */
  refused: boolean
  /** What it gives, with its conditions, or why it takes nothing off; null for an empty bag. */
  message: string | null
}

export interface DiscountDecision {
  applied: AppliedDiscount | null
  /** What became of the code entered; null when none was. */
  code: CodeOutcome | null
}

/** A discount on an order delivered and paid for this way; null when it saves the customer nothing. */
function applied(discount: Discount, lines: readonly DiscountLine[], terms: OrderTerms): AppliedDiscount | null {
  const saving = onOrder(discount, lines, terms)
  if (saving.total <= 0) return null
  return {
    id: discount.id,
    kind: discount.kind,
    code: discount.code,
    label: discountLabel(discount),
    amount: saving.amount,
    byLine: saving.byLine,
    delivery: saving.delivery,
    saves: saving.total,
    onlineOnly: discount.onlineOnly,
    endsAt: discount.endsAt,
  }
}

const oldestFirst = (offers: readonly Discount[]) => [...offers].sort((a, b) => a.id - b.id)

/** The offer that saves the most on these lines; the older one when two save the same. */
export function bestOffer(offers: readonly Discount[], lines: readonly DiscountLine[], now: Date, terms: OrderTerms = {}): AppliedDiscount | null {
  let best: AppliedDiscount | null = null
  for (const offer of oldestFirst(offers)) {
    if (!isRunning(offer, now)) continue
    const its = applied(offer, lines, terms)
    if (its && its.saves > (best?.saves ?? 0)) best = its
  }
  return best
}

/** Why a code that suits the bag takes nothing off the order all the same: the way it is paid for or delivered, or the offer that applies in its place. */
function notUsed(code: string, own: AppliedDiscount | null, discount: Discount, offer: AppliedDiscount | null, goods: Paise, terms: OrderTerms): string {
  if (own && offer) return `${offer.label} saves you ${own.saves === offer.saves ? 'the same amount' : 'more'}, so ${code} was not used.`
  if (discount.onlineOnly && terms.inCash) return `${code} applies only when you pay online, so it is not included with cash on delivery.`
  if (discount.rule.type !== 'delivery') return `${code} does not reduce the total of this order, so it was not used.`
  if (terms.express) return `${code} makes standard delivery free, so it is not included with express delivery.`
  // The goods alone are delivered free, but not after the offer, which saves more than its delivery costs.
  if (offer && (terms.deliveryFee?.(goods - offer.amount) ?? 0) > 0) return `${offer.label} saves you more, so ${code} was not used.`
  return `Delivery on this order is already free, so ${code} was not used.`
}

/**
 * The discount for a bag or an order: the best running offer or the code entered, whichever saves
 * more, and what to say about the code.
 */
export function decide(
  lines: readonly DiscountLine[],
  offers: readonly Discount[],
  entered: { code: string; standing: CodeStanding | null } | null,
  now: Date,
  terms: OrderTerms = {},
): DiscountDecision {
  const offer = bestOffer(offers, lines, now, terms)
  if (!entered) return { applied: offer, code: null }
  const { code, standing } = entered
  const problem = refusal(standing, lines, now)
  if (problem || !standing) return { applied: offer, code: { code, applied: false, refused: true, message: problem ?? UNKNOWN_CODE } }
  const own = applied(standing.discount, lines, terms)
  if (own && own.saves > (offer?.saves ?? 0)) {
    // Said in full, for a code the customer was given somewhere else: "10% off your first order, up to ₹200. One use per customer."
    const message = together(`${own.label}.`, discountConditions({ ...standing.discount, customerLimit: standing.customerLimit }, now))
    return { applied: own, code: { code, applied: true, refused: false, message } }
  }
  // An empty bag: the code is kept and says nothing until there is something to take it off.
  const message = lines.length ? notUsed(code, own, standing.discount, offer, goodsValue(lines), terms) : null
  return { applied: offer, code: { code, applied: false, refused: false, message } }
}

/** Said at checkout once cash on delivery is chosen, of the discount the order had while it was paid online; null when that one does not ask for it. */
export function leftOutInCash(online: Pick<AppliedDiscount, 'code' | 'label' | 'onlineOnly'> | null): string | null {
  if (!online?.onlineOnly) return null
  const what = online.code ? `Code ${online.code}` : online.label.slice(0, online.label.lastIndexOf(ONLINE))
  return `${what} applies only when you pay online, so it is not included with cash on delivery.`
}

/* ───────────────────────── Offers told before they apply ───────────────────────── */

/**
 * The line in the bag when one or two more items would bring a larger saving: "Add 1 more to get any
 * 2 shirts for ₹1,799.", with the offer's end when it has one. Only when adding an item like the
 * dearest one already there would save more than the bag saves now, so the line never promises a saving
 * that does not come. Free delivery is told in the bag's line of its own (`freeDeliveryShort`), unless
 * it asks for an online payment.
 */
export function nextOffer(offers: readonly Discount[], lines: readonly DiscountLine[], now: Date, savedNow: Paise = 0, terms: OrderTerms = {}): string | null {
  for (const offer of oldestFirst(offers)) {
    if (!isRunning(offer, now) || (offer.onlineOnly && terms.inCash)) continue
    const { rule } = offer
    if (rule.type === 'delivery' && !offer.onlineOnly) continue
    const covered = rule.type === 'delivery' ? lines : lines.filter((line) => coversItem(offer, line))
    const dearest = dearestOf(covered)
    if (!dearest) continue
    const units = unitCount(covered)
    const needed = itemsNeeded(rule)
    const label = labelInSentence(discountLabel(offer))
    const say = (more: string) => together(more, offerEnds(offer, now))
    if (needed > 0) {
      // A price for a few items, or one of them free, comes again with every few more; a percentage off several comes once.
      const over = rule.type === 'multibuy' ? units : units % needed
      const missing = needed - over
      if (over === 0 || missing <= 0) continue
      const withMore = onOrder(offer, [...lines, { ...dearest, key: -1, quantity: missing }], terms).total
      if (withMore <= savedNow) continue
      if (rule.type === 'multibuy') return say(`Add ${missing} more to get ${rule.percent}% off your ${offer.goods}${offer.onlineOnly ? ONLINE : ''}.`)
      if (units >= needed) return say(`Add ${missing} more to use the offer again: ${label}.`)
      return say(rule.type === 'getfree' ? `Add ${missing} more to use the offer: ${label}.` : `Add ${missing} more to get ${label}.`)
    }
    const short = offer.minimumGoods - goodsValue(lines)
    if (short <= 0) continue
    if ((rule.type === 'delivery' ? onceMet(offer, lines, terms) : savingOf({ ...offer, minimumGoods: 0 }, lines).amount) <= savedNow) continue
    return say(`Add items worth ${formatINR(short)} to get ${label}.`)
  }
  return null
}

/**
 * How much more in goods brings free delivery by an offer, when that would save more than the bag
 * saves now; null when no offer does. The bag says it in the line that tells of the shop's own
 * threshold ("Add ₹150 more for free delivery."), whichever of the two is nearer.
 */
export function freeDeliveryShort(offers: readonly Discount[], lines: readonly DiscountLine[], now: Date, savedNow: Paise = 0, terms: OrderTerms = {}): Paise | null {
  const short = offers
    .filter((offer) => offer.rule.type === 'delivery' && !offer.onlineOnly && isRunning(offer, now) && onceMet(offer, lines, terms) > savedNow)
    .map((offer) => offer.minimumGoods - goodsValue(lines))
    .filter((missing) => missing > 0)
  return short.length ? Math.min(...short) : null
}

/* ───────────────────────── Told on product pages, and codes shown in the shop ───────────────────────── */

/** An item as its page asks about discounts. */
export interface ToldProduct {
  unitPrice: Paise
  productId: number
  categoryId: number
  onSale: boolean
}

/**
 * Whether a discount is told on a product's page: it is running, covers the product and can bring it a
 * saving. "Any 2 for ₹1,799" is left out on a shirt at ₹699, two of which already cost less, and free
 * delivery on one that is delivered free already.
 */
function toldOn(discount: Discount, product: ToldProduct, now: Date, terms: OrderTerms): boolean {
  // One of it, with as many more as the discount asks for. What a saving on the goods does to the delivery fee is the whole order's.
  const asked = discount.rule.type === 'delivery' ? terms : { inCash: terms.inCash }
  return isRunning(discount, now) && onceMet(discount, [{ ...product, key: 0, quantity: 1 }], asked) > 0
}

/** A discount told before it is used, in words. */
export interface ToldDiscount {
  /** "15% off orders of ₹1,999 or more" */
  label: string
  /** "Valid until Saturday 26 December. One use per customer." (`discountConditions`); null when nothing else holds. */
  conditions: string | null
}

const inWords = (discount: Discount, customerLimit: number | null, now: Date): ToldDiscount => ({ label: discountLabel(discount), conditions: discountConditions({ ...discount, customerLimit }, now) })

/** The offers a product page tells of, the oldest first: "Any 2 shirts for ₹1,799". */
export function offersFor(offers: readonly Discount[], product: ToldProduct, now: Date, terms: OrderTerms = {}): ToldDiscount[] {
  return oldestFirst(offers)
    .filter((offer) => toldOn(offer, product, now, terms))
    .map((offer) => inWords(offer, null, now))
}

/** A code shown in the shop, with its terms in words. */
export interface ShownCode extends ToldDiscount {
  code: string
}

/** A code shown in the shop, in one line: "Code DIWALI15: 15% off orders of ₹1,999 or more". */
export function shownCodeLine({ code, label }: Pick<ShownCode, 'code' | 'label'>): string {
  return `Code ${code}: ${labelInSentence(label)}`
}

const shownAs = ({ discount, customerLimit }: CodeStanding, now: Date): ShownCode => ({ code: discount.code!, ...inWords(discount, customerLimit, now) })
const usable = (shown: readonly CodeStanding[], now: Date) => shown.filter((standing) => codeProblem(standing, now) === null).sort((a, b) => a.discount.id - b.discount.id)

/** The codes shown in the shop that a product page tells this customer of: only those they can use. */
export function codesOnProduct(shown: readonly CodeStanding[], product: ToldProduct, now: Date, terms: OrderTerms = {}): ShownCode[] {
  return usable(shown, now)
    .filter(({ discount }) => toldOn(discount, product, now, terms))
    .map((standing) => shownAs(standing, now))
}

/**
 * The codes shown in the shop that the bag offers to apply: those this customer can use, for the items
 * in it, that save more than it saves now or will once it holds what they ask for. The code already
 * entered is not among them.
 */
export function codesInBag(shown: readonly CodeStanding[], lines: readonly DiscountLine[], now: Date, current: { code: string | null; saves: Paise }, terms: OrderTerms = {}): ShownCode[] {
  return usable(shown, now)
    .filter(({ discount }) => discount.code !== current.code && onceMet(discount, lines, terms) > current.saves)
    .map((standing) => shownAs(standing, now))
}
