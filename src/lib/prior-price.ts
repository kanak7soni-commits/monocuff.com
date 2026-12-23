/**
 * The prior price of a price reduction (Consumer Protection (E-Commerce) Rules 2020, rule 4(13),
 * added by the amendment of 2026, in force from 1 January 2027; STITCHFORD.md §5). When the shop
 * announces a reduction, the reduced price is shown beside the prior price: the lowest price the
 * shirt was offered at in the 30 days before the reduction began, or since it was first offered
 * when that is less than 30 days before. A shirt is offered while it is in the shop (published);
 * src/server/price-history.ts records each price it was offered at, from when to when.
 *
 * A reduction is announced (a "was" price beside the price, a place in Sale, a sale price in
 * structured data) only while staff have set a sale price and only when the price is below its
 * prior price; any percentage off is worked from the prior price (it is the `was` that <Price> and
 * discountPercent are given everywhere). The regular price staff type
 * stays the MRP the product page declares (Legal Metrology), which is a different thing: it can
 * be higher than the prior price, and is never shown as "was".
 *
 * The answer is worked out when the price changes and stored with the product
 * (products.prior_price and reduced_since), so the catalogue's reads stay cached: once a
 * reduction has begun, its prior price does not change with the clock. Every change of the price
 * customers pay is a new start judged afresh: a second cut during a sale is shown against the
 * lowest price of the 30 days before it (often the first sale price), and a sale price raised
 * during a sale shows no "was" price while the lower one is within the 30 days.
 */

import type { Paise } from './money'

/** How many days before a reduction its prior price is read from. */
export const PRIOR_PRICE_DAYS = 30

const DAY_MS = 86_400_000

/** A time the shirt was in the shop at one price: from `from` until `until` (null while it still is). */
export interface OfferedPrice {
  price: Paise
  from: Date
  until: Date | null
}

/** A reduction the shop announces: its prior price (the "was" price) and when its price was first offered. */
export interface Reduction {
  priorPrice: Paise
  since: Date
}

/** The moment 30 days before `start`: the prior price is read from then until `start`. */
export function priorPriceWindowStart(start: Date): Date {
  return new Date(start.getTime() - PRIOR_PRICE_DAYS * DAY_MS)
}

/** The prices offered at any moment in the 30 days before `start`, oldest first. */
export function offeredBefore(history: readonly OfferedPrice[], start: Date): OfferedPrice[] {
  const opens = priorPriceWindowStart(start).getTime()
  const closes = start.getTime()
  return history
    .filter((period) => {
      const from = period.from.getTime()
      const until = period.until ? period.until.getTime() : Number.POSITIVE_INFINITY
      // A period with no length was never on offer. One that ended exactly 30 days before `start`
      // is outside the window, one that began exactly then is inside, and the price that begins at
      // `start` itself is not before it.
      return until > from && from < closes && until > opens
    })
    .sort((a, b) => a.from.getTime() - b.from.getTime())
}

/**
 * The lowest price the shirt was offered at in the 30 days before `start` (since it was first
 * offered, when that is later); null when it was not in the shop at all in that time.
 */
export function lowestPriceBefore(history: readonly OfferedPrice[], start: Date): Paise | null {
  const prices = offeredBefore(history, start).map((period) => period.price)
  return prices.length ? Math.min(...prices) : null
}

/**
 * The reduction to announce when `price` is first offered at `start`: only while a sale price is
 * set (`onSale`), and only when `price` is below the prior price. Null otherwise: the shirt then
 * shows its price alone.
 */
export function reductionFrom(history: readonly OfferedPrice[], start: Date, price: Paise, onSale: boolean): Reduction | null {
  if (!onSale) return null
  const prior = lowestPriceBefore(history, start)
  return prior != null && price < prior ? { priorPrice: prior, since: start } : null
}

/** What the rule needs of a product's price: what customers pay, whether a sale price is set, and the reduction announced now. */
export interface PriceState {
  price: Paise
  onSale: boolean
  reduction: Reduction | null
}

/**
 * The reduction to keep once staff change the price at `at`. A change of the regular price alone
 * (the same price to pay, still on sale) keeps the reduction as it was: nothing a customer sees
 * changes. Any other change is a new start: judged at once while the shirt is in the shop
 * (`offered`), and when it goes back in otherwise (reductionOnPublish).
 */
export function reductionAfterChange(
  before: PriceState,
  after: { price: Paise; onSale: boolean },
  history: readonly OfferedPrice[],
  at: Date,
  offered: boolean,
): Reduction | null {
  if (!after.onSale) return null
  if (before.onSale && before.price === after.price) return before.reduction
  return offered ? reductionFrom(history, at, after.price, true) : null
}

/**
 * The reduction to announce when the shirt goes (back) into the shop at `at`: the one it had when
 * it was taken out, if it comes back within the 30 days at the price it left at (the same reduction,
 * paused while a photograph was changed, say), or else one judged now. A new shirt's first price has
 * nothing before it, so it is never a reduction; nor is the price of a shirt away for 30 days.
 */
export function reductionOnPublish(state: PriceState, history: readonly OfferedPrice[], at: Date): Reduction | null {
  if (!state.onSale) return null
  const recent = offeredBefore(history, at)
  const last = recent[recent.length - 1]
  if (state.reduction && last?.price === state.price) return state.reduction
  return reductionFrom(history, at, state.price, true)
}

/**
 * The "was" price customers would see if a price were saved now, for the office to say before it is
 * saved: the one shown already when the price they pay stays the same, or `lowest` (the lowest price
 * of the 30 days before now, null when the shirt was not in the shop then) when the new price is
 * below it. Null when no "was" price would be shown.
 */
export function wasPriceIfSaved(before: { price: Paise; onSale: boolean; priorPrice: Paise | null }, after: { price: Paise; onSale: boolean }, lowest: Paise | null): Paise | null {
  if (!after.onSale) return null
  if (before.onSale && before.price === after.price) return before.priorPrice
  return lowest != null && after.price < lowest ? lowest : null
}
