import type { ReactNode } from 'react'
import styles from './PatternPaper.module.css'

export interface PatternPaperProps {
  children?: ReactNode
  className?: string
}

/**
 * Dot-and-cross pattern-room paper, for illustrations only: the size guide, technical flats,
 * empty states, repairs and the 404 page. Never put text on it.
 */
export function PatternPaper({ children, className }: PatternPaperProps) {
  return <div className={className ? `${styles.paper} ${className}` : styles.paper}>{children}</div>
}
