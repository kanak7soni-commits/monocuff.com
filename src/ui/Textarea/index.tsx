'use client'

import type { ComponentPropsWithRef } from 'react'
import { CharacterCount, useCharacterCount } from '@/ui/CharacterCount'
import styles from './Textarea.module.css'

export type TextareaProps = ComponentPropsWithRef<'textarea'>

/**
 * A multi-line field. With `maxLength` it shows a live counter, "32 of 200 characters", linked to
 * the field, and quietly tells screen-reader users how many characters are left near the limit. A longer
 * text is taken whole, never cut as it is pasted: the counter then says how much of it is too much, and
 * the form's own check refuses it.
 */
export function Textarea({ maxLength, className, onChange, value, defaultValue, rows = 3, ...props }: TextareaProps) {
  const { length, over, announcement, count } = useCharacterCount({ value, defaultValue, max: maxLength, near: Math.max(10, Math.round((maxLength ?? 0) * 0.1)) })
  const counterId = maxLength && props.id ? `${props.id}-count` : undefined

  return (
    <>
      <textarea
        {...props}
        rows={rows}
        value={value}
        defaultValue={defaultValue}
        onChange={(event) => {
          count(event.target.value)
          onChange?.(event)
        }}
        aria-describedby={[props['aria-describedby'], counterId].filter(Boolean).join(' ') || undefined}
        aria-invalid={props['aria-invalid'] ?? (over || undefined)}
        className={className ? `${styles.textarea} ${className}` : styles.textarea}
      />
      {maxLength ? (
        <>
          <CharacterCount id={counterId} length={length} max={maxLength} />
          <span className="visually-hidden" aria-live="polite">
            {announcement}
          </span>
        </>
      ) : null}
    </>
  )
}
