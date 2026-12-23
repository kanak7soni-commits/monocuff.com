import { assertPaise, formatINR, type Paise } from '@/lib/money'

export interface PriceParts {
  /** The amount to pay, formatted ("₹47,950"), or "Free" when it is zero. */
  now: string
  /** The earlier price, formatted, only when it is genuinely higher than the amount to pay. */
  was: string | null
  onSale: boolean
  /** Whole-percent reduction, rounded down so a discount is never overstated. */
  percentOff: number | null
  /** One plain sentence for a screen reader or an aria-label: "Sale price ₹47,950, was ₹68,500". */
  spoken: string
}

/**
 * Split a price into what the shop shows. A was-price is shown only when it is higher than the
 * amount to pay; an equal or lower "was" (stale data) is ignored rather than printed as a sale.
 */
export function priceParts(amount: Paise, was?: Paise | null): PriceParts {
  assertPaise(amount)
  const now = amount === 0 ? 'Free' : formatINR(amount)
  const onSale = was != null && assertPaise(was) > amount && amount >= 0
  if (!onSale) return { now, was: null, onSale: false, percentOff: null, spoken: now }
  const wasText = formatINR(was)
  return {
    now,
    was: wasText,
    onSale: true,
    percentOff: discountPercent(amount, was),
    spoken: `Sale price ${now}, was ${wasText}`,
  }
}

/** Whole-percent reduction from `was` to `amount`, rounded down; null when there is no reduction. */
export function discountPercent(amount: Paise, was: Paise): number | null {
  if (!(was > amount) || was <= 0 || amount < 0) return null
  return Math.floor(((was - amount) * 100) / was)
}
