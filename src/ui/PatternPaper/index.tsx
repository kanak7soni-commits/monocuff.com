import type { ReactNode } from 'react'
import styles from './PatternPaper.module.css'

export interface PatternPaperProps {
  children?: ReactNode
  className?: string
}

/**
 * The working paper: Stitchford's marker paper, the cutting room's dot grid (a dot every
 * centimetre; Selvedge's dot-and-cross pattern paper re-cut, design/brand/motifs.md). For
 * drawings only: the size guide, technical flats, empty states and the 404 page. Never put text on it.
 */
export function PatternPaper({ children, className }: PatternPaperProps) {
  return <div className={className ? `${styles.paper} ${className}` : styles.paper}>{children}</div>
}
