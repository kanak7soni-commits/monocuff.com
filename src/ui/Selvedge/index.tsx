import styles from './Selvedge.module.css'

export interface SelvedgeProps {
  /** The light line and the sprig thread, for dark grounds such as the footer. */
  inverse?: boolean
  className?: string
}

/**
 * The signature edge: a 5 px band of 1 px ink, 2 px poplin, 1 px thread and 1 px poplin. Selvedge
 * named it after a cloth's selvedge; Stitchford reads it as a cuff's folded edge and its one row of
 * edge-stitching in madras green (design/brand/motifs.md). Tops every page, drawer and menu, and
 * the footer. Never a section divider.
 */
export function Selvedge({ inverse = false, className }: SelvedgeProps) {
  const classes = [styles.selvedge, inverse ? styles.inverse : null, className].filter(Boolean).join(' ')
  return <div aria-hidden="true" className={classes} />
}
