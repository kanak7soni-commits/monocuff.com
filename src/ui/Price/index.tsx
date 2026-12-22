import type { Paise } from '@/lib/money'
import { PercentOff } from './PercentOff'
import { priceParts } from './price'
import styles from './Price.module.css'

export { priceParts, discountPercent, type PriceParts } from './price'

export interface PriceProps {
  /** The amount to pay, in paise. Zero reads "Free". */
  amount: Paise
  /** The earlier price, in paise. Shown struck through only when it is higher than `amount`. */
  was?: Paise | null
  /** `sm` 14 px (compact cards), `md` 15 px (cards, rows), `lg` 21 px (product page). */
  size?: 'sm' | 'md' | 'lg'
  className?: string
}

/**
 * Every amount in the shop: the shop font with proportional lining figures. A sale reads
 * "₹47,950 was ₹68,500", the sale price in red and the earlier price struck through in muted,
 * and a screen reader hears "Sale price ₹47,950, was ₹68,500". While the owner shows it (Settings,
 * Policies), "30% off" follows in red, in the shop's pages alone (`ShopChoicesProvider`).
 */
export function Price({ amount, was, size = 'md', className }: PriceProps) {
  const parts = priceParts(amount, was)
  const classes = ['price', styles.price, styles[size], parts.onSale ? styles.onSale : null, className]
    .filter(Boolean)
    .join(' ')

  if (!parts.onSale || was == null) {
    return (
      <span className={classes}>
        <span className={styles.now}>{parts.now}</span>
      </span>
    )
  }

  return (
    <span className={classes}>
      <span className="visually-hidden">Sale price </span>
      <span className={styles.now}>{parts.now}</span>
      <span className="visually-hidden">,</span>{' '}
      <span className={styles.was}>
        was <s className={styles.struck}>{parts.was}</s>
      </span>
      <PercentOff amount={amount} was={was} />
    </span>
  )
}
