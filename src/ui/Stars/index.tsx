import styles from './Stars.module.css'

const STAR = 'M8 1.35l2.03 4.2 4.62.62-3.37 3.2.83 4.58L8 11.72l-4.11 2.23.83-4.58-3.37-3.2 4.62-.62z'

export interface StarsProps {
  /** A rating in tenths: 46 is 4.6 out of 5. */
  tenths: number
  /** The height of a star in pixels. */
  size?: number
  className?: string
}

/**
 * Five stars filled to a rating, the last one in part. Drawn only: the words beside them say the
 * rating (`ratingSentence`, src/lib/reviews.ts), as a screen reader hears nothing here.
 */
export function Stars({ tenths, size = 16, className }: StarsProps) {
  return (
    <span aria-hidden="true" className={className ? `${styles.stars} ${className}` : styles.stars}>
      {[0, 1, 2, 3, 4].map((index) => (
        <Star key={index} filled={Math.min(1, Math.max(0, tenths / 10 - index))} size={size} />
      ))}
    </span>
  )
}

/** One star, filled from its left edge by a share from 0 to 1. Drawn only, as above. */
export function Star({ filled, size = 16 }: { filled: number; size?: number }) {
  return (
    <span aria-hidden="true" className={styles.star} style={{ width: size, height: size }}>
      <svg viewBox="0 0 16 16" width={size} height={size} focusable="false" className={styles.outline}>
        <path d={STAR} />
      </svg>
      {filled > 0 ? (
        <span className={styles.fill} style={{ width: `${Math.round(filled * 100)}%` }}>
          <svg viewBox="0 0 16 16" width={size} height={size} focusable="false">
            <path d={STAR} />
          </svg>
        </span>
      ) : null}
    </span>
  )
}
