import styles from './Selvedge.module.css'

export interface SelvedgeProps {
  /** The light line and the sprig thread, for dark grounds such as the footer. */
  inverse?: boolean
  className?: string
}

/**
 * The signature edge: a 5 px band, 1 px of ink with a row of stitches in madras green under it, as a
 * garment's edge is finished with topstitching (design/brand/motifs.md). It is the wordmark's own
 * thread (src/theme/logo.ts). Tops every page, drawer and menu, and the footer. Never a section
 * divider. The component keeps the name the design system gave it.
 */
export function Selvedge({ inverse = false, className }: SelvedgeProps) {
  const classes = [styles.selvedge, inverse ? styles.inverse : null, className].filter(Boolean).join(' ')
  return <div aria-hidden="true" className={classes} />
}
