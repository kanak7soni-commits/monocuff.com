'use client'

import { useState } from 'react'
import { Typeset } from '@/ui/Typeset'
import styles from './QuantityStepper.module.css'

export interface QuantityStepperProps {
  value: number
  min?: number
  max: number
  onChange: (value: number) => void
  /** Names the quantity, including the item: "Quantity of the Oxford Shirt". */
  label: string
  disabled?: boolean
  className?: string
}

/**
 * − value + with 44 px targets on touch. The buttons stay focusable at the limits (they are
 * `aria-disabled`, not removed from the tab order) so keyboard users keep their place, and each
 * change is announced: "Quantity of the Oxford Shirt: 2".
 */
export function QuantityStepper({ value, min = 1, max, onChange, label, disabled = false, className }: QuantityStepperProps) {
  const atMin = disabled || value <= min
  const atMax = disabled || value >= max
  const noun = label.charAt(0).toLowerCase() + label.slice(1)
  // Read out as the figure changes, never because the item is called otherwise: its size is no longer named once it is the only one.
  const [said, setSaid] = useState({ value, label })
  if (said.value !== value) setSaid({ value, label })

  return (
    <div role="group" aria-label={label} className={className ? `${styles.stepper} ${className}` : styles.stepper} data-disabled={disabled || undefined}>
      <button
        type="button"
        className={styles.step}
        aria-label={`Decrease ${noun}`}
        aria-disabled={atMin || undefined}
        onClick={() => {
          if (!atMin) onChange(Math.max(min, value - 1))
        }}
      >
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
          <path d="M1 6h10" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      </button>
      <span className={`num ${styles.value}`} aria-hidden="true">
        {value}
      </span>
      <span className="visually-hidden" aria-live="polite" aria-atomic="true">
        <Typeset text={`${said.label}: ${said.value}`} />
      </span>
      <button
        type="button"
        className={styles.step}
        aria-label={`Increase ${noun}`}
        aria-disabled={atMax || undefined}
        onClick={() => {
          if (!atMax) onChange(Math.min(max, value + 1))
        }}
      >
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
          <path d="M1 6h10M6 1v10" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      </button>
    </div>
  )
}
