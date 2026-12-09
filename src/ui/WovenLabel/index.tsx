import styles from './WovenLabel.module.css'

export interface WovenLabelProps {
  /** A short fact in sentence case ("New season", "Made in Portugal"); it is set in capitals. */
  children: string
  /** `sm` for compact cards and small tiles (10 px caps). */
  size?: 'sm' | 'md'
  /** `sale` sets the text in madder, as on the Sale label. */
  tone?: 'default' | 'sale'
  className?: string
}

/** Manila twill label with folded ends, like the label sewn into a garment. */
export function WovenLabel({ children, size = 'md', tone = 'default', className }: WovenLabelProps) {
  const classes = [
    styles.label,
    size === 'sm' ? styles.sm : null,
    tone === 'sale' ? styles.sale : null,
    className,
  ]
    .filter(Boolean)
    .join(' ')
  return <span className={classes}>{children}</span>
}
