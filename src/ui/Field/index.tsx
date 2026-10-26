import type { ReactNode } from 'react'
import { Icon } from '@/ui/Icon'
import styles from './Field.module.css'

/** What a Field hands to its control so the label, hint and error are announced with it. */
export interface FieldControlProps {
  id: string
  'aria-describedby': string | undefined
  'aria-invalid': true | undefined
}

export interface FieldProps {
  /** The control's id; the label points at it and the hint and error ids derive from it. */
  id: string
  label: ReactNode
  /** Helper text under the control ("For delivery updates and the one-time delivery code"). */
  hint?: ReactNode
  /** A specific sentence that says what to do ("Enter a 6-digit PIN code, for example 400050"). */
  error?: string
  /** Adds "(optional)" in muted after the label. */
  optional?: boolean
  children: (props: FieldControlProps) => ReactNode
  className?: string
}

/**
 * Label above, control, then the error (madder, with an icon, announced) and the hint.
 *
 *   <Field id="pin" label="PIN code" error={err}>
 *     {(p) => <TextInput {...p} inputMode="numeric" autoComplete="postal-code" />}
 *   </Field>
 */
export function Field({ id, label, hint, error, optional = false, children, className }: FieldProps) {
  const hintId = hint ? `${id}-hint` : null
  const errorId = error ? `${id}-error` : null
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined

  return (
    <div className={className ? `${styles.field} ${className}` : styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
        {optional ? <span className={styles.optional}> (optional)</span> : null}
      </label>
      {children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined })}
      {error ? (
        <p id={errorId ?? undefined} className={styles.error} role="alert">
          <Icon name="alert" size={16} />
          <span>{error}</span>
        </p>
      ) : null}
      {hint ? (
        <p id={hintId ?? undefined} className={styles.hint}>
          {hint}
        </p>
      ) : null}
    </div>
  )
}
