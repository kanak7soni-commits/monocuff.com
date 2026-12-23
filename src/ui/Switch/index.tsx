'use client'

import { useId, type ReactNode } from 'react'
import styles from './Switch.module.css'

export interface SwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  /** Names what the switch turns on ("Sale only"). */
  label: ReactNode
  /** An optional line under the label, linked as a description. */
  description?: ReactNode
  disabled?: boolean
  id?: string
  className?: string
}

/** An on/off row with a square track: `role="switch"` with `aria-checked`. Spans its container. */
export function Switch({ checked, onChange, label, description, disabled = false, id, className }: SwitchProps) {
  const autoId = useId()
  const switchId = id ?? autoId
  const labelId = `${switchId}-label`
  const descriptionId = description ? `${switchId}-description` : undefined
  // Named by the label alone; the description is read after it, not folded into the name.
  return (
    <button
      type="button"
      role="switch"
      id={switchId}
      aria-checked={checked}
      aria-labelledby={labelId}
      aria-describedby={descriptionId}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={className ? `${styles.switch} ${className}` : styles.switch}
    >
      <span className={styles.text}>
        <span id={labelId} className={styles.label}>
          {label}
        </span>
        {description ? (
          <span id={descriptionId} className={styles.description}>
            {description}
          </span>
        ) : null}
      </span>
      <span className={styles.track} aria-hidden="true">
        <span className={styles.knob} />
      </span>
    </button>
  )
}
