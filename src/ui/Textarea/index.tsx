'use client'

import { useEffect, useRef, useState, type ChangeEvent, type ComponentPropsWithRef } from 'react'
import styles from './Textarea.module.css'

export type TextareaProps = ComponentPropsWithRef<'textarea'>

/**
 * A multi-line field. With `maxLength` it shows a live counter, "32 of 200 characters", linked to
 * the field, and quietly tells screen-reader users how many characters are left near the limit.
 * Inside `Field` the counter sits at the right of the hint row.
 */
export function Textarea({ maxLength, className, onChange, value, defaultValue, rows = 3, ...props }: TextareaProps) {
  const controlled = value !== undefined
  const [typedLength, setTypedLength] = useState(() => textLength(defaultValue))
  const length = controlled ? textLength(value) : typedLength
  const [announcement, setAnnouncement] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )

  const hasCounter = typeof maxLength === 'number' && maxLength > 0
  const counterId = hasCounter && props.id ? `${props.id}-count` : undefined
  const describedBy = [props['aria-describedby'], counterId].filter(Boolean).join(' ') || undefined

  function handleChange(event: ChangeEvent<HTMLTextAreaElement>) {
    const next = event.target.value.length
    if (!controlled) setTypedLength(next)
    onChange?.(event)
    if (!hasCounter) return
    // Announce only near the limit, and only once typing pauses, so the count never chatters.
    if (timer.current) clearTimeout(timer.current)
    const remaining = maxLength - next
    const threshold = Math.max(10, Math.round(maxLength * 0.1))
    timer.current = setTimeout(() => setAnnouncement(remaining <= threshold ? remainingText(remaining) : ''), 700)
  }

  return (
    <>
      <textarea
        {...props}
        rows={rows}
        maxLength={maxLength}
        value={value}
        defaultValue={defaultValue}
        onChange={handleChange}
        aria-describedby={describedBy}
        className={className ? `${styles.textarea} ${className}` : styles.textarea}
      />
      {hasCounter ? (
        <span id={counterId} className={styles.counter} data-field-slot="counter">
          <span className="num">{length}</span> of <span className="num">{maxLength}</span> characters
        </span>
      ) : null}
      {hasCounter ? (
        <span className="visually-hidden" aria-live="polite">
          {announcement}
        </span>
      ) : null}
    </>
  )
}

function textLength(value: TextareaProps['value'] | TextareaProps['defaultValue']): number {
  if (value === undefined || value === null) return 0
  return Array.isArray(value) ? value.join('').length : String(value).length
}

function remainingText(remaining: number): string {
  if (remaining <= 0) return 'No characters left'
  return remaining === 1 ? '1 character left' : `${remaining} characters left`
}
