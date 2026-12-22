import type { ReactNode } from 'react'
import styles from './ChalkUnderline.module.css'

export interface ChalkUnderlineProps {
  /** One word or a short phrase in an editorial headline. */
  children: ReactNode
  className?: string
}

/**
 * The underlined word (DESIGN.md §7.5; design/brand/motifs.md): a row of stitches under a word, in the
 * wordmark's own thread and proportions, two lengths of thread to one of fabric. It passes behind the
 * tail of a letter that hangs below the line ("every") and always holds a whole number of stitches.
 * Madras green on light grounds, sprig inside an `.inverse` ground. One per screen at most, in
 * editorial moments only; never on product, bag or checkout pages, and never where it could be taken
 * for a link. The component keeps the name the design system gave it.
 */
export function ChalkUnderline({ children, className }: ChalkUnderlineProps) {
  return (
    <span className={className ? `${styles.word} ${className}` : styles.word} data-underlined="">
      {children}
      <span className={styles.stitches} aria-hidden="true" />
    </span>
  )
}
