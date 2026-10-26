import type { ComponentPropsWithRef } from 'react'
import styles from './TextInput.module.css'

export type TextInputProps = Omit<ComponentPropsWithRef<'input'>, 'prefix'> & {
  /** A fixed prefix inside the field, such as "+91" for a mobile number. It is announced with the field. */
  prefix?: string
}

/**
 * A 48 px text field: thread border, calico fill, madder border when `aria-invalid`.
 * Safe to use from Server and Client Components. Pair it with `Field` for the label, hint and error.
 */
export function TextInput({ prefix, className, type = 'text', ...props }: TextInputProps) {
  if (!prefix) {
    return <input type={type} {...props} className={className ? `${styles.input} ${className}` : styles.input} />
  }

  const prefixId = props.id ? `${props.id}-prefix` : undefined
  const describedBy = [prefixId, props['aria-describedby']].filter(Boolean).join(' ') || undefined
  return (
    <span className={className ? `${styles.group} ${className}` : styles.group} data-disabled={props.disabled || undefined}>
      <span id={prefixId} className={styles.prefix}>
        {prefix}
      </span>
      <input type={type} {...props} aria-describedby={describedBy} className={styles.bare} />
    </span>
  )
}
