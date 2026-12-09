import styles from './Selvedge.module.css'

export interface SelvedgeProps {
  /** The calico line and madder-inverse thread, for indigo grounds such as the footer. */
  inverse?: boolean
  className?: string
}

/**
 * The selvedge edge: a 5 px band of 1 px ink, 2 px calico, 1 px madder and 1 px calico.
 * Tops every page, drawer and menu, and the footer. Never a section divider.
 */
export function Selvedge({ inverse = false, className }: SelvedgeProps) {
  const classes = [styles.selvedge, inverse ? styles.inverse : null, className].filter(Boolean).join(' ')
  return <div aria-hidden="true" className={classes} />
}
