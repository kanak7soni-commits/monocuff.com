import { formatINR, type Paise } from '@/lib/money'
import { nearestRupee } from '@/lib/sales-figures'
import { Count } from '@/ui/Count'
import styles from './FigureList.module.css'

export interface FigureItem {
  /** "Orders", "Sales, including GST". */
  label: string
  /** How many. */
  count?: number
  /** Or how much; null when there is nothing to work it out from, which reads "None". */
  amount?: Paise | null
}

/**
 * Figures that add up many orders, each with its name: two in a row, or four where there is room.
 * Amounts are to the nearest rupee. Name the period in the heading above them.
 */
export function FigureList({ items }: { items: readonly FigureItem[] }) {
  return (
    <div className={styles.wrap}>
      <dl className={styles.figures}>
        {items.map(({ label, count, amount }) => (
          <div key={label} className={styles.figure}>
            <dt>{label}</dt>
            {count === undefined ? (
              <dd className={`${styles.value} price`}>{amount == null ? <span className={styles.none}>None</span> : formatINR(nearestRupee(amount))}</dd>
            ) : (
              <dd className={styles.value}>
                <Count n={count} />
              </dd>
            )}
          </div>
        ))}
      </dl>
    </div>
  )
}
