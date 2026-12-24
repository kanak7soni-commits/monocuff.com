'use client'

import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { useFocusOnceDrawn } from '@/ui/useFocusOnceDrawn'
import styles from './BlockEditor.module.css'

export interface AddMenuProps<T extends string> {
  label: string
  /** Each kind that can be added, with its name and what it is for. */
  kinds: readonly { type: T; label: string; description: string }[]
  onAdd: (type: T) => void
  /** The menu after the whole list (focus returns to it when the list is emptied). */
  end?: boolean
  /** Said in the menu's place when no more can be added. */
  full?: string
}

/**
 * The plain menu of section kinds: a button that opens the list in place (each kind with what it
 * is for); choosing one adds it, opens its form and moves focus into it. Esc closes the list.
 */
export function AddMenu<T extends string>({ label, kinds, onAdd, end = false, full }: AddMenuProps<T>) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  const focus = useFocusOnceDrawn()

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    setOpen(false)
    buttonRef.current?.focus()
  }

  if (full) return <p className={styles.hint}>{full}</p>

  return (
    <div className={end ? `${styles.add} ${styles.addEnd}` : styles.add} onKeyDown={onKeyDown}>
      <Button
        ref={buttonRef}
        type="button"
        variant="secondary"
        data-add={end ? 'end' : 'below'}
        aria-expanded={open}
        aria-controls={`${id}-kinds`}
        onClick={() => {
          setOpen(!open)
          focus(() => listRef.current?.querySelector('button'))
        }}
        icon={<Icon name="plus" size={16} />}
      >
        {label}
      </Button>
      {open ? (
        <div id={`${id}-kinds`} role="group" aria-label="Choose a section type" className={styles.kindsPanel}>
          <ul ref={listRef} className={styles.kinds}>
            {kinds.map((kind) => (
              <li key={kind.type}>
                <button
                  type="button"
                  className={styles.kindButton}
                  onClick={() => {
                    setOpen(false)
                    onAdd(kind.type)
                  }}
                >
                  <span className={styles.kindName}>{kind.label}</span>
                  <span className={styles.kindHint}>{kind.description}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
