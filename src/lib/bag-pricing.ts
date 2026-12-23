/**
 * A bag or an order priced whole: which discount it gets the way it is delivered and paid for, and its
 * totals with it. The bag, each choice at checkout, the order placed, one paid in cash after all and
 * the office's New order all ask here, so a customer is charged what they were shown. The discount's
 * rules are discounts.ts, the sums pricing.ts. Pure.
 */

import {
  codesInBag,
  decide,
  discountRowLabel,
  freeDeliveryShort,
  leftOutInCash,
  nextOffer,
  offerEnds,
  type AppliedDiscount,
  type CodeOutcome,
  type CodeStanding,
  type Discount,
  type DiscountLine,
  type OrderTerms,
  type ShownCode,
} from './discounts'
import type { GstRule } from './gst'
import { rupees, type Paise } from './money'
import { onlyCash } from './pay-methods'
import { deliveryFeeFor, totals, type PricedLineInput, type PricingRules, type Totals, type TotalsOptions } from './pricing'
import type { ShopRules } from './shop-rules'

/** A line to price: its discount and its GST read it. */
export interface BagPricingLine extends DiscountLine {
  gstRule: GstRule
}

/** The discounts an order may get: the offers, and the code entered with what is known of it for this customer. */
export interface DiscountChoices {
  offers: readonly Discount[]
  entered: { code: string; standing: CodeStanding | null } | null
}

type Rules = PricingRules & Pick<ShopRules, 'payMethods'>
type Options = Omit<TotalsOptions, 'freeDelivery'> & { now: Date }

/** What a discount needs to know of an order's delivery and payment. Before a way to pay is chosen it is taken as online, unless the shop offers cash on delivery alone. */
export function orderTerms(rules: Rules, options: Pick<TotalsOptions, 'delivery' | 'remote' | 'payment'> = {}): OrderTerms {
  const delivery = options.delivery ?? 'standard'
  return {
    deliveryFee: (goods) => deliveryFeeFor(delivery, goods, rules, options.remote),
    express: delivery === 'express',
    inCash: options.payment ? options.payment === 'cod' || options.payment === 'cash' : onlyCash(rules.payMethods),
  }
}

export interface BagPricing {
  applied: AppliedDiscount | null
  code: CodeOutcome | null
  /** The lines as they are charged, in order, each with its share of the discount. */
  lines: PricedLineInput[]
  totals: Totals
}

/** The discount some lines get, delivered and paid for this way, and what they come to with it. */
export function priceBag(lines: readonly BagPricingLine[], { offers, entered }: DiscountChoices, rules: Rules, options: Options): BagPricing {
  const { applied, code } = decide(lines, offers, entered, options.now, orderTerms(rules, options))
  const priced = lines.map(({ key, unitPrice, quantity, gstRule }): PricedLineInput => ({ unitPrice, quantity, gstRule, discount: applied?.byLine.get(key) ?? 0 }))
  return { applied, code, lines: priced, totals: totals(priced, rules, { ...options, freeDelivery: (applied?.delivery ?? 0) > 0 }) }
}

/** What a summary says of discounts, beside its totals. */
export interface DiscountWords {
  /** The one discount that applies (STITCHFORD.md §6), already inside the totals; null when none does. */
  discount: BagDiscount | null
  /** The code entered and what became of it; null when the bag holds none. */
  code: CodeOutcome | null
  /** The codes shown in the shop that this bag can use, for Apply. */
  codes: ShownCode[]
  /** "Add 1 more to get any 2 shirts for ₹1,799." while one or two more items would save more. */
  nextOffer: string | null
  /** "Offer valid until Saturday 26 December.", after "Add ₹150 more for free delivery." when an offer with an end would bring it; null otherwise. */
  freeDeliveryEnds: string | null
}

/** What a discount's row says ("Any 2 shirts for ₹1,799", "Code WELCOME10") and what it takes off the goods: nothing, for free delivery. */
export interface BagDiscount {
  code: string | null
  label: string
  amount: Paise
  /** "Offer valid until Saturday 26 December.", under the totals; null for an offer without an end and for a code, which says so itself (`code`). */
  ends: string | null
}

/** What a bag comes to one way, and what is said of its discount. */
export interface BagFigures extends DiscountWords {
  totals: Totals
  /** Each line's share of the discount, by its key. */
  shares: ReadonlyMap<number, Paise>
  /** Said once cash on delivery is chosen instead, when this discount is only for paying online; null otherwise. */
  leftOutInCash: string | null
}

const wholeRupees = (amount: Paise): Paise => Math.ceil(amount / rupees(1)) * rupees(1)

/** The bag with one more item of a price: one the discounts cover as they do the dearest item there, and one they do not. */
function withOneMore(price: Paise, lines: readonly BagPricingLine[]): BagPricingLine[][] {
  const dearest = lines.reduce((top, line) => (line.unitPrice > top.unitPrice ? line : top))
  return [dearest, { ...dearest, productId: -1, categoryId: -1, onSale: true }].map((item) => [...lines, { ...item, key: -1, unitPrice: price, quantity: 1 }])
}

/**
 * How much more really brings free delivery, from the `short` that the goods lack now. A discount is
 * worked out again with what is added: at 10% off, a bag ₹99 short needs ₹110 more. So the bag is priced
 * with one more item of that price (`withOneMore`), and the least whole rupees are found from which on
 * it is delivered free with either.
 * 0, and the bag says nothing, when nothing near it would be.
 */
function enoughForFree(short: Paise, lines: readonly BagPricingLine[], choices: DiscountChoices, rules: Rules, options: Options): Paise {
  const least = wholeRupees(short)
  const discounts = choices.entered?.standing ? [...choices.offers, choices.entered.standing.discount] : choices.offers
  if (!discounts.length) return least
  const isFree = (price: Paise) => withOneMore(price, lines).every((bag) => priceBag(bag, choices, rules, options).totals.deliveryFee === 0)

  /** The least that is delivered free, not less than `from`; null when nothing up to eight times as much is. */
  function leastFrom(from: Paise): Paise | null {
    if (isFree(from)) return from
    let less = from
    let enough = from * 2
    while (!isFree(enough)) {
      if (enough >= from * 8) return null
      less = enough
      enough *= 2
    }
    while (enough - less > rupees(1)) {
      const middle = wholeRupees((less + enough) / 2)
      if (isFree(middle)) enough = middle
      else less = middle
    }
    return enough
  }

  let enough = leastFrom(least)
  if (enough === null) return 0
  // With more in the bag another discount may take over, and the goods come to less than free delivery asks for
  // again: ₹500 off from the order value just reached, or a percentage once it saves more than the delivery costs.
  const goods = lines.reduce((total, line) => total + line.unitPrice * line.quantity, 0)
  const later = discounts.map((discount) => wholeRupees(discount.minimumGoods - goods))
  for (let price = Math.max(enough, rupees(25)); price < Math.max(enough * 8, rupees(3_000)); price *= 1.08) later.push(wholeRupees(price))
  for (const price of later.sort((a, b) => a - b)) {
    if (price <= enough || isFree(price)) continue
    enough = leastFrom(price)
    if (enough === null) return 0
  }
  return enough
}

/** Until when the offer that delivers the bag free with `more` in it is valid; null when the shop's own threshold does, or an offer without an end. */
function freeDeliveryEnd(more: Paise, lines: readonly BagPricingLine[], choices: DiscountChoices, rules: Rules, options: Options): string | null {
  const applied = withOneMore(more, lines).map((bag) => priceBag(bag, choices, rules, options).applied)
  return offerEnds(applied.find((one) => one?.delivery && one.endsAt) ?? null, options.now)
}

/** `priceBag()` in the words of the bag and checkout. `shown` are the codes shown in the shop. */
export function bagFigures(lines: readonly BagPricingLine[], choices: DiscountChoices & { shown: readonly CodeStanding[] }, rules: Rules, options: Options): BagFigures {
  const { applied, code, totals: priced } = priceBag(lines, choices, rules, options)
  const terms = orderTerms(rules, options)
  const saves = applied?.saves ?? 0
  // Free delivery by an offer may be nearer than the shop's own threshold: the line names the smaller amount.
  const offered = priced.deliveryFee > 0 ? freeDeliveryShort(choices.offers, lines, options.now, saves, terms) : null
  const nearest = offered === null ? priced.freeDeliveryShortfall : Math.min(offered, priced.freeDeliveryShortfall || offered)
  const more = nearest > 0 ? enoughForFree(nearest, lines, choices, rules, options) : 0
  return {
    totals: { ...priced, freeDeliveryShortfall: more },
    shares: applied?.byLine ?? new Map(),
    discount: applied ? { code: applied.code, label: discountRowLabel(applied), amount: applied.amount, ends: offerEnds(applied, options.now) } : null,
    code,
    codes: codesInBag(choices.shown, lines, options.now, { code: code?.code ?? null, saves }, terms),
    nextOffer: nextOffer(choices.offers, lines, options.now, saves, terms),
    freeDeliveryEnds: more > 0 ? freeDeliveryEnd(more, lines, choices, rules, options) : null,
    leftOutInCash: leftOutInCash(applied),
  }
}
