'use client'

import { useState, type ComponentPropsWithRef } from 'react'
import { Icon } from '@/ui/Icon'
import styles from './TextInput.module.css'
import { unreadProblem } from './unread'

/**
 * A date, a time, both together, or a number, for TextInput. One that is not finished is no value to the browser,
 * and a form would send it as blank: a closing planned "from 28 December", its time forgotten, began at once.
 * The field says so as it is left, and the office's forms are not sent until it is put right (OfficeForm).
 */
export function ParsedInput({ onBlur, onChange, onInvalid, ...props }: ComponentPropsWithRef<'input'>) {
  const [problem, setProblem] = useState<string | null>(null)
  const problemId = problem && props.id ? `${props.id}-unread` : undefined

  return (
    <>
      <input
        {...props}
        onBlur={(event) => {
          setProblem(unreadProblem(event.currentTarget))
          onBlur?.(event)
        }}
        onChange={(event) => {
          if (problem) setProblem(null)
          onChange?.(event)
        }}
        onInvalid={(event) => {
          setProblem(unreadProblem(event.currentTarget))
          onInvalid?.(event)
        }}
        aria-describedby={[problemId, props['aria-describedby']].filter(Boolean).join(' ') || undefined}
        aria-invalid={props['aria-invalid'] ?? (problem ? true : undefined)}
      />
      {problem ? (
        <span id={problemId} role="alert" data-field-slot="over" className={styles.unread}>
          <Icon name="alert" size={16} />
          <span>{problem}</span>
        </span>
      ) : null}
    </>
  )
}
