import type { ReactNode } from 'react'
import styles from './ChalkUnderline.module.css'

export interface ChalkUnderlineProps {
  /** One word or a short phrase in an editorial headline. */
  children: ReactNode
  className?: string
}

/**
 * The hand mark (DESIGN.md §7.5; design/brand/motifs.md): a running stitch under a word, short
 * 2 px dashes with a slight wander, as if tacked by hand. Selvedge drew a tailor's chalk stroke
 * here; Stitchford sells finished shirts, and a stitch is the shirt-maker's mark. Madras green on
 * light grounds, sprig inside an `.inverse` ground. One per screen at most, in editorial moments
 * only; never on product, bag or checkout pages, and never where it could be taken for a link.
 */
export function ChalkUnderline({ children, className }: ChalkUnderlineProps) {
  return (
    <span className={className ? `${styles.chalk} ${className}` : styles.chalk}>
      {children}
      <svg className={styles.mark} viewBox="0 0 300 12" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <path className={styles.stitch} d="M3 6.6C41 5.3 79 7.5 119 6.2S199 4.9 239 6.7 285 6.3 297 5.5" vectorEffect="non-scaling-stroke" />
      </svg>
    </span>
  )
}
