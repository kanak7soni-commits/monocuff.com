import { useId, type ChangeEventHandler, type ComponentPropsWithRef, type ReactNode } from 'react'
import styles from './RadioCard.module.css'

type InputRest = Omit<
  ComponentPropsWithRef<'input'>,
  'type' | 'title' | 'children' | 'name' | 'value' | 'checked' | 'onChange' | 'disabled'
>

export interface RadioCardProps extends InputRest {
  name: string
  value: string
  checked?: boolean
  onChange?: ChangeEventHandler<HTMLInputElement>
  /** The option ("Standard delivery", "UPI"). */
  title: ReactNode
  /** A line under the title ("Arrives Thursday 29 October"). */
  description?: ReactNode
  /** Right-aligned, usually the price ("Free", "₹750"). It is announced with the title. */
  aside?: ReactNode
  disabled?: boolean
  /** Why the option cannot be chosen ("Not available on orders above ₹50,000"); replaces the description. */
  disabledReason?: string
  /** Opens in place under the chosen card, such as the UPI ID field. Hidden while the card is not chosen. */
  children?: ReactNode
}

/**
 * One row of a delivery or payment choice. The chosen card carries a 2 px ink bar on its
 * leading edge. Group rows in `RadioCardGroup`.
 */
export function RadioCard({
  name,
  value,
  checked,
  onChange,
  title,
  description,
  aside,
  disabled = false,
  disabledReason,
  children,
  id,
  className,
  ...props
}: RadioCardProps) {
  const autoId = useId()
  const inputId = id ?? autoId
  const titleId = `${inputId}-title`
  const asideId = aside ? `${inputId}-aside` : null
  const showReason = disabled && Boolean(disabledReason)
  const noteId = showReason || description ? `${inputId}-note` : null
  const describedBy = [noteId, props['aria-describedby']].filter(Boolean).join(' ') || undefined

  return (
    <div className={className ? `${styles.card} ${className}` : styles.card}>
      <label htmlFor={inputId} className={styles.row}>
        <span className={styles.ring}>
          <input
            {...props}
            id={inputId}
            type="radio"
            name={name}
            value={value}
            checked={checked}
            onChange={onChange}
            disabled={disabled}
            aria-labelledby={[titleId, asideId].filter(Boolean).join(' ')}
            aria-describedby={describedBy}
            className={styles.input}
          />
          <span className={styles.dot} aria-hidden="true" />
        </span>
        <span className={styles.text}>
          <span id={titleId} className={styles.title}>
            {title}
          </span>
          {noteId ? (
            <span id={noteId} className={styles.note}>
              {showReason ? disabledReason : description}
            </span>
          ) : null}
        </span>
        {aside ? (
          <span id={asideId ?? undefined} className={styles.aside}>
            {aside}
          </span>
        ) : null}
      </label>
      {children ? <div className={styles.panel}>{children}</div> : null}
    </div>
  )
}

export interface RadioCardGroupProps {
  /** Names the choice ("Delivery method"). */
  legend: ReactNode
  children: ReactNode
  /** A line under the box ("Express delivery is available in Mumbai, Delhi NCR and Bengaluru."). */
  hint?: ReactNode
  /** Shown above the box when nothing has been chosen and it is required. */
  error?: string
  className?: string
}

/** A fieldset: legend, then the cards in one ruled box with hairline separators. */
export function RadioCardGroup({ legend, children, hint, error, className }: RadioCardGroupProps) {
  return (
    <fieldset className={className ? `${styles.group} ${className}` : styles.group} data-invalid={error ? true : undefined}>
      <legend className={styles.legend}>{legend}</legend>
      {error ? (
        <p className={styles.error} role="alert">
          <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
            <circle cx="10" cy="10" r="8.3" fill="none" stroke="currentColor" strokeWidth="1.4" />
            <path d="M10 5.6v5.6" stroke="currentColor" strokeWidth="1.6" />
            <circle cx="10" cy="14.2" r="1" fill="currentColor" />
          </svg>
          {error}
        </p>
      ) : null}
      <div className={styles.box}>{children}</div>
      {hint ? <p className={styles.hint}>{hint}</p> : null}
    </fieldset>
  )
}

export type RadioProps = Omit<ComponentPropsWithRef<'input'>, 'type'> & {
  label: ReactNode
  hint?: ReactNode
}

/** A plain radio row ("Same as the delivery address"), the radio counterpart of `Checkbox`. */
export function Radio({ label, hint, id, className, ...props }: RadioProps) {
  const autoId = useId()
  const inputId = id ?? autoId
  const hintId = hint ? `${inputId}-hint` : undefined
  const describedBy = [props['aria-describedby'], hintId].filter(Boolean).join(' ') || undefined
  return (
    <div className={className ? `${styles.plain} ${className}` : styles.plain}>
      <span className={styles.ring}>
        <input {...props} id={inputId} type="radio" aria-describedby={describedBy} className={styles.input} />
        <span className={styles.dot} aria-hidden="true" />
      </span>
      <span>
        <label htmlFor={inputId} className={styles.plainLabel}>
          {label}
        </label>
        {hint ? (
          <>
            {' '}
            <span id={hintId} className={styles.plainHint}>
              {hint}
            </span>
          </>
        ) : null}
      </span>
    </div>
  )
}
