import type { ReactNode } from 'react'
import styles from './SwingTag.module.css'

export interface SwingTagProps {
  /** What the tag says: a sale price, a gift card value or a price change. */
  children: ReactNode
  className?: string
}

/**
 * A sky cuff ticket (the swing tag) with clipped top corners, a punched hole and its string. Only where the price
 * is itself the news: Sale, gift cards and a price change in the bag; never on ordinary cards.
 */
export function SwingTag({ children, className }: SwingTagProps) {
  return (
    <div className={className ? `${styles.swing} ${className}` : styles.swing}>
      <div className={styles.tag}>
        <span className={styles.hole} aria-hidden="true" />
        {children}
      </div>
      <svg className={styles.string} width="70" height="48" viewBox="0 0 70 48" aria-hidden="true" focusable="false">
        <path d="M0 45C1 26 22 8 66 2" fill="none" stroke="currentColor" strokeWidth="1" />
      </svg>
    </div>
  )
}
