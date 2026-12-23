import type { ComponentPropsWithRef } from 'react'
import styles from './Select.module.css'

export type SelectProps = ComponentPropsWithRef<'select'>

/** A native select with the house chevron and the same metrics as TextInput. Pair it with `Field`. */
export function Select({ className, children, ...props }: SelectProps) {
  return (
    <span className={className ? `${styles.wrap} ${className}` : styles.wrap}>
      <select {...props} className={styles.select}>
        {children}
      </select>
      <svg className={styles.chevron} width="12" height="8" viewBox="0 0 12 8" aria-hidden="true" focusable="false">
        <path d="M1 1.5 6 6.5 11 1.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
      </svg>
    </span>
  )
}
