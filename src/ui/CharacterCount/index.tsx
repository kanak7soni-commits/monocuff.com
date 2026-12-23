'use client'

import { useEffect, useRef, useState, type ComponentPropsWithRef } from 'react'
import { Icon } from '@/ui/Icon'
import { Measure } from '@/ui/Typeset/Measure'
import styles from './CharacterCount.module.css'

const figures = (n: number) => n.toLocaleString('en-IN')

export interface CharacterCountProps {
  /** Its id, for the field's `aria-describedby`. */
  id?: string
  length: number
  max: number
  /** What is counted beside what is typed ("including details inserted from Settings"): the count is then a sentence of its own. */
  including?: string
}

/** How long a text is against its limit: "32 of 200 characters", and past it, as a problem, "210 of 200 characters: 10 too many." Inside `Field` the count sits at the right of the hint row, and the problem under the control. */
export function CharacterCount({ id, length, max, including }: CharacterCountProps) {
  const over = length > max
  const count = (
    <>
      <Measure value={figures(length)} /> of <Measure value={figures(max)} /> characters{including ? `, ${including}` : null}
    </>
  )
  if (!over) {
    return (
      <span id={id} className={styles.count} data-field-slot="counter">
        {count}
        {including ? '.' : null}
      </span>
    )
  }
  return (
    <span id={id} className={styles.over} data-field-slot="over">
      <Icon name="alert" size={16} />
      <span>
        {count}: <Measure value={figures(length - max)} /> too many.
      </span>
    </span>
  )
}

type FieldValue = ComponentPropsWithRef<'textarea'>['value']

/** The characters a field keeps: the spaces round its words are not. */
function lengthOf(value: FieldValue): number {
  return (Array.isArray(value) ? value.join('') : String(value ?? '')).trim().length
}

/** "12 characters left", "1 character too many" */
function leftInWords(left: number): string {
  if (left === 0) return 'No characters left'
  const count = Math.abs(left)
  return `${figures(count)} ${count === 1 ? 'character' : 'characters'} ${left > 0 ? 'left' : 'too many'}`
}

/**
 * Counts what a field holds as it is typed (`count`, from its onChange), for a field that takes a text
 * longer than its limit rather than cut it. `announcement`, for a live region, says how many characters
 * are left, from `near` of them on, or too many; only once typing pauses, so the count never chatters.
 */
export function useCharacterCount({ value, defaultValue, max, near }: { value: FieldValue; defaultValue: FieldValue; max: number | undefined; near: number }) {
  const [typed, setTyped] = useState(() => lengthOf(defaultValue))
  const [announcement, setAnnouncement] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )

  function count(text: string) {
    const length = lengthOf(text)
    setTyped(length)
    if (max === undefined) return
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setAnnouncement(max - length <= near ? leftInWords(max - length) : ''), 700)
  }

  const length = value === undefined ? typed : lengthOf(value)
  return { length, over: max !== undefined && length > max, announcement, count }
}
