import { useId, type ComponentPropsWithRef, type ReactNode } from 'react'
import styles from './Checkbox.module.css'

export type CheckboxProps = Omit<ComponentPropsWithRef<'input'>, 'type'> & {
  label: ReactNode
  /** Muted text that follows the label ("You can unsubscribe at any time."), linked as a description. */
  hint?: ReactNode
}

/**
 * A 20 px square box with an ink fill and poplin tick when chosen. The whole row is the target.
 * Consent boxes are never ticked in advance: do not pass `defaultChecked` for marketing consent.
 */
export function Checkbox({ label, hint, id, className, ...props }: CheckboxProps) {
  const autoId = useId()
  const inputId = id ?? autoId
  const hintId = hint ? `${inputId}-hint` : undefined
  const describedBy = [props['aria-describedby'], hintId].filter(Boolean).join(' ') || undefined

  return (
    <div className={className ? `${styles.row} ${className}` : styles.row}>
      <span className={styles.box}>
        <input {...props} id={inputId} type="checkbox" aria-describedby={describedBy} className={styles.input} />
        <svg className={styles.tick} width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
          <path d="M2 6.2 4.8 9 10 3.4" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      </span>
      <span className={styles.text}>
        <label htmlFor={inputId} className={styles.label}>
          {label}
        </label>
        {hint ? (
          <>
            {' '}
            <span id={hintId} className={styles.hint}>
              {hint}
            </span>
          </>
        ) : null}
      </span>
    </div>
  )
}
