import type { ReactNode } from 'react'
import styles from './KeyValue.module.css'

export interface KeyValueItem {
  /** "Mobile", "AWB", "Place of supply". */
  label: string
  /** The value; null, undefined or '' shows `empty`. */
  value: ReactNode
  /** A muted line under the value ("Verified 21 October"). */
  hint?: ReactNode
}

export interface KeyValueProps {
  items: readonly KeyValueItem[]
  /** What an empty value reads as. Default "None". */
  empty?: string
  /** `side`: label and value side by side from 768 px (default). `stacked`: label above value everywhere. */
  layout?: 'side' | 'stacked'
  /** Two columns of pairs from 1080 px, for long lists such as a customer's details. */
  columns?: 1 | 2
  className?: string
}

/**
 * Facts about one thing as a description list with hairlines: the customer and their addresses,
 * a shipment, a payment attempt. Labels in muted text, values in ink; stacked on phones.
 */
export function KeyValue({ items, empty = 'None', layout = 'side', columns = 1, className }: KeyValueProps) {
  const classes = [styles.list, layout === 'stacked' ? styles.stacked : styles.side, columns === 2 ? styles.two : null, className]
    .filter(Boolean)
    .join(' ')
  return (
    <dl className={classes}>
      {items.map((item, index) => {
        const blank = item.value === null || item.value === undefined || item.value === ''
        return (
          <div key={`${index}-${item.label}`} className={styles.pair}>
            <dt className={styles.label}>{item.label}</dt>
            <dd className={styles.value}>
              {blank ? <span className={styles.empty}>{empty}</span> : item.value}
              {item.hint ? <span className={styles.hint}>{item.hint}</span> : null}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}
