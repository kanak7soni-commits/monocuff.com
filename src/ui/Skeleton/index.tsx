import type { CSSProperties } from 'react'
import styles from './Skeleton.module.css'

export interface SkeletonProps {
  /** A number is px; a string is any CSS length ("60%"). Default 100%. */
  width?: number | string
  /** Block height, or the height of each line when `lines` is set. Default 16 px (12 px per line). */
  height?: number | string
  /** Render several text lines; the last is shorter, as a paragraph would be. */
  lines?: number
  className?: string
}

const toLength = (value: number | string | undefined) => (typeof value === 'number' ? `${value}px` : value)

/**
 * A quiet chambray-deep placeholder for Suspense fallbacks. Hidden from assistive technology;
 * mark the region that is loading with `aria-busy` instead.
 */
export function Skeleton({ width, height, lines, className }: SkeletonProps) {
  const classes = className ? `${styles.skeleton} ${className}` : styles.skeleton
  if (lines && lines > 1) {
    return (
      <span aria-hidden="true" className={styles.lines} style={{ width: toLength(width) }}>
        {Array.from({ length: lines }, (_, index) => (
          <span
            key={index}
            className={classes}
            style={{ height: toLength(height) ?? '12px', width: index === lines - 1 ? '62%' : undefined } as CSSProperties}
          />
        ))}
      </span>
    )
  }
  return <span aria-hidden="true" className={classes} style={{ width: toLength(width), height: toLength(height) }} />
}
