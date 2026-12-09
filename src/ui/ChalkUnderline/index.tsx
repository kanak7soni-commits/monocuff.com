import type { ReactNode } from 'react'
import styles from './ChalkUnderline.module.css'

export interface ChalkUnderlineProps {
  /** One word or a short phrase in an editorial headline. */
  children: ReactNode
  className?: string
}

/**
 * The tailor's chalk mark: a hand-drawn, tapered stroke under a word, chalk blue on light grounds
 * and weld inside an `.inverse` ground. One per screen at most, in editorial moments only; never
 * on product, bag or checkout pages. The stroke is a stand-in until a real chalk mark is scanned.
 */
export function ChalkUnderline({ children, className }: ChalkUnderlineProps) {
  return (
    <span className={className ? `${styles.chalk} ${className}` : styles.chalk}>
      {children}
      <svg className={styles.mark} viewBox="0 0 300 24" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <path
          className={styles.stroke}
          d="M3.5 15.6C30 13.4 66 11.6 104 10.5 150 9.2 196 8.9 236 8.4 258 8.1 279 7.4 296.2 5.9 297.9 5.8 298.8 7.2 297.6 8.3 281 10.4 259 11.4 236 12.1 197 13.2 152 13.6 107 14.6 71 15.5 38 17 6.6 19.6 3.9 19.9 1.8 16.1 3.5 15.6Z"
        />
        <path
          className={styles.dry}
          d="M22 15.9C60 13.5 104 12.4 148 11.8M172 11.2C204 10.8 240 10.1 271 8.8"
          fill="none"
          strokeWidth="0.9"
          strokeDasharray="18 7 34 5 9 11"
        />
        <path className={styles.grain} d="M210 13.6C232 13.3 252 12.6 266 11.9" fill="none" strokeWidth="1.1" strokeLinecap="round" />
      </svg>
    </span>
  )
}
