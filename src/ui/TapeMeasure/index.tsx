import { useId, type CSSProperties } from 'react'
import styles from './TapeMeasure.module.css'

export interface TapeMeasureProps {
  /** How many items are on the page. */
  shown: number
  /** How many items there are in all. */
  total: number
  /** The sentence above the tape: "Showing 6 of 18 items". */
  label: string
  className?: string
}

const TICKS = Array.from({ length: 11 }, (_, index) => index) // every 10 %

/**
 * Progress through a collection, drawn as a tape measure: a manila scale with a tick every 10 %,
 * a longer tick at each end and the middle, and the length shown so far filled in.
 */
export function TapeMeasure({ shown, total, label, className }: TapeMeasureProps) {
  const labelId = useId()
  const max = Math.max(0, Math.floor(total))
  const value = Math.min(Math.max(0, Math.floor(shown)), max)
  const percent = max === 0 ? 0 : (value / max) * 100
  // The running figure sits at the end of the fill unless it would crowd the 0 or the total.
  const showValue = value > 0 && value < max && percent >= 12 && percent <= 88

  return (
    <div className={className ? `${styles.tape} ${className}` : styles.tape}>
      <p id={labelId} className={styles.label}>
        {label}
      </p>
      <div
        role="progressbar"
        aria-labelledby={labelId}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={`${value} of ${max}`}
        className={styles.scale}
      >
        <span className={styles.fill} style={{ width: `${percent}%` }} />
        {TICKS.map((tick) => (
          <span
            key={tick}
            aria-hidden="true"
            className={tick % 5 === 0 ? `${styles.tick} ${styles.major}` : styles.tick}
            style={(tick === 10 ? { right: 0 } : { left: `${tick * 10}%` }) as CSSProperties}
          />
        ))}
      </div>
      <div className={`num ${styles.figures}`} aria-hidden="true">
        <span>0</span>
        {showValue ? (
          <span className={styles.running} style={{ left: `${percent}%` }}>
            {value}
          </span>
        ) : null}
        <span>{max}</span>
      </div>
    </div>
  )
}
