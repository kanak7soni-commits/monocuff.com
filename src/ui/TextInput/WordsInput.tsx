'use client'

import type { ComponentPropsWithRef } from 'react'
import { CharacterCount, useCharacterCount } from '@/ui/CharacterCount'

/** A line of words with a limit, for TextInput: a longer one is taken whole, never cut as it is pasted, and the field says how much of it is too much. */
export function WordsInput({ maxLength, value, defaultValue, onChange, ...props }: ComponentPropsWithRef<'input'>) {
  const { length, over, announcement, count } = useCharacterCount({ value, defaultValue, max: maxLength, near: -1 })
  const countId = over && props.id ? `${props.id}-count` : undefined

  return (
    <>
      <input
        type="text"
        {...props}
        value={value}
        defaultValue={defaultValue}
        onChange={(event) => {
          count(event.target.value)
          onChange?.(event)
        }}
        aria-describedby={[props['aria-describedby'], countId].filter(Boolean).join(' ') || undefined}
        aria-invalid={props['aria-invalid'] ?? (over || undefined)}
      />
      {over && maxLength ? <CharacterCount id={countId} length={length} max={maxLength} /> : null}
      <span className="visually-hidden" aria-live="polite">
        {announcement}
      </span>
    </>
  )
}
