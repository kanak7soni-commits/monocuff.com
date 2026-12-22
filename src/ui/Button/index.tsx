import Link from 'next/link'
import type { AnchorHTMLAttributes, ComponentPropsWithRef, ReactNode } from 'react'
import styles from './Button.module.css'

interface ButtonOwnProps {
  /** `primary`: ink fill, one per view. `secondary`: thread outline. `text`: underlined. `inverse`: poplin fill on dark grounds. */
  variant?: 'primary' | 'secondary' | 'text' | 'inverse'
  /** `md` 52 px primary / 48 px secondary; `lg` 56 px / 52 px. */
  size?: 'md' | 'lg'
  /** Renders a `<Link>` for navigation instead of a `<button>`. */
  href?: string
  /** With `href`: opens in a new tab (say so in the label, visually hidden). */
  target?: '_blank'
  type?: 'button' | 'submit'
  /** Keeps the button's width, shows a spinner and `loadingLabel`, and ignores presses. */
  loading?: boolean
  /** Shown and announced while loading, for example "Adding…". */
  loadingLabel?: string
  fullWidth?: boolean
  /** An icon before the label, usually `<Icon name="lock" size={16} />`. */
  icon?: ReactNode
  disabled?: boolean
  children: ReactNode
  className?: string
}

export type ButtonProps = ButtonOwnProps & Omit<ComponentPropsWithRef<'button'>, keyof ButtonOwnProps>

/** Attributes that only mean something on a `<button>`; dropped when the button renders as a link. */
type ButtonOnly = 'form' | 'formAction' | 'formEncType' | 'formMethod' | 'formNoValidate' | 'formTarget' | 'name' | 'value' | 'ref'

export function Button({
  variant = 'primary',
  size = 'md',
  href,
  type = 'button',
  loading = false,
  loadingLabel = 'Please wait',
  fullWidth = false,
  icon,
  disabled = false,
  children,
  className,
  ...rest
}: ButtonProps) {
  const classes = [
    styles.button,
    styles[variant],
    styles[size],
    fullWidth ? styles.full : null,
    loading ? styles.loading : null,
    className,
  ]
    .filter(Boolean)
    .join(' ')

  const content = (
    <span className={styles.content}>
      {icon}
      {children}
    </span>
  )

  if (href !== undefined) {
    const linkProps = omitButtonOnly(rest)
    return (
      <Link href={href} className={classes} {...linkProps}>
        {content}
      </Link>
    )
  }

  // While loading the button stays focusable (so keyboard users keep their place) but does nothing:
  // it becomes type="button" so a form cannot be submitted twice, and the click handler is dropped.
  const { onClick, ...buttonRest } = rest
  return (
    <button
      {...buttonRest}
      type={loading ? 'button' : type}
      className={classes}
      disabled={disabled}
      aria-disabled={loading || undefined}
      onClick={loading ? undefined : onClick}
    >
      {content}
      {loading ? (
        <span className={styles.loadingLayer}>
          <span className={styles.loadingLabel}>{loadingLabel}</span>
          <svg className={styles.spinner} width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
            <circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" strokeOpacity="0.3" strokeWidth="1.8" />
            <path d="M10 2.5a7.5 7.5 0 0 1 7.5 7.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
          </svg>
        </span>
      ) : null}
    </button>
  )
}

function omitButtonOnly(props: Omit<ButtonProps, keyof ButtonOwnProps>): AnchorHTMLAttributes<HTMLAnchorElement> {
  const copy: Record<string, unknown> = { ...props }
  const drop: ButtonOnly[] = ['form', 'formAction', 'formEncType', 'formMethod', 'formNoValidate', 'formTarget', 'name', 'value', 'ref']
  for (const key of drop) delete copy[key]
  return copy as AnchorHTMLAttributes<HTMLAnchorElement>
}
