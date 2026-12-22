'use client'

import { useId, useMemo, useRef, useState } from 'react'
import { Button } from '@/ui/Button'
import { Drawer } from '@/ui/Drawer'
import { Icon } from '@/ui/Icon'
import { TextInput } from '@/ui/TextInput'
import styles from './InsertMenu.module.css'

/** Something that can be put into a field: what it is called, what it says, and what is written for it. */
export interface InsertOption {
  label: string
  /** What it says now, or in the example shown. */
  value: string
  /** What it is for, under the label. */
  description?: string
  /** What goes into the field ("{{returnDays}}"). */
  token: string
}

export interface InsertMenuProps {
  /** The id of the input or textarea it goes into, at the cursor. */
  target: string
  /** The button's words, and the panel's title. */
  label: string
  /** Under the panel's title: what these details are. */
  subtitle: string
  groups: readonly { title: string; options: readonly InsertOption[] }[]
  /** Examples of what to search for ("For example return, express or telephone"). */
  placeholder: string
  /** Told what was inserted, after the field has it. */
  onInsert?: (token: string) => void
}

/** Puts text into an input or textarea at its cursor, the way typing would (React's onChange runs). */
export function insertAtCursor(element: HTMLInputElement | HTMLTextAreaElement, text: string, range?: { start: number; end: number }): void {
  const start = range?.start ?? element.selectionStart ?? element.value.length
  const end = range?.end ?? element.selectionEnd ?? start
  const next = element.value.slice(0, start) + text + element.value.slice(end)
  const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, next)
  element.dispatchEvent(new Event('input', { bubbles: true }))
  element.focus()
  element.setSelectionRange(start + text.length, start + text.length)
}

/**
 * A button that puts a detail into the words of a field where the cursor is, written {{name}}: a panel (a
 * bottom sheet on phones) lists the details by group with what each says, and searches them; choosing one
 * puts it in the field and returns there. FactsMenu offers the store's settings with it, and the words of
 * the messages their own details (Messages, Wording).
 */
export function InsertMenu({ target, label, subtitle, groups, placeholder, onInsert }: InsertMenuProps) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const range = useRef<{ start: number; end: number } | null>(null)

  const total = groups.reduce((sum, group) => sum + group.options.length, 0)
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    const matches = (option: InsertOption) => words.every((w) => `${option.label} ${option.description ?? ''} ${option.value}`.toLowerCase().includes(w))
    return groups.map((group) => ({ ...group, options: group.options.filter(matches) })).filter((group) => group.options.length)
  }, [groups, q])
  const found = shown.reduce((sum, group) => sum + group.options.length, 0)

  function openMenu() {
    const element = document.getElementById(target) as HTMLInputElement | HTMLTextAreaElement | null
    range.current = element ? { start: element.selectionStart ?? element.value.length, end: element.selectionEnd ?? element.value.length } : null
    setQ('')
    setOpen(true)
  }

  // What waits to go in: put in once the panel has closed and handed focus back to the button.
  const waiting = useRef<string | null>(null)

  function insertWaiting() {
    const token = waiting.current
    if (!token) return
    waiting.current = null
    const element = document.getElementById(target) as HTMLInputElement | HTMLTextAreaElement | null
    if (element) insertAtCursor(element, token, range.current ?? undefined)
    onInsert?.(token)
  }

  function choose(option: InsertOption) {
    waiting.current = option.token
    setOpen(false)
    // Should focus not come back to the button (it was removed), put it in all the same.
    window.setTimeout(insertWaiting, 700)
  }

  return (
    <>
      <Button type="button" variant="text" onClick={openMenu} onFocus={() => {
          // The panel hands focus back here as it closes (twice: the browser, then the panel); insert after both.
          if (waiting.current) window.setTimeout(insertWaiting, 0)
        }} icon={<Icon name="plus" size={16} />} aria-haspopup="dialog" aria-controls={open ? `${id}-list` : undefined}>
        {label}
      </Button>
      <Drawer open={open} onClose={() => setOpen(false)} title={label} subtitle={subtitle} side="bottom" width={520}>
        <div className={styles.search}>
          <label htmlFor={`${id}-q`} className={styles.searchLabel}>
            Find a detail
          </label>
          <TextInput id={`${id}-q`} type="search" value={q} onChange={(e) => setQ(e.target.value)}
            // Inside an editor's form: Enter searches, it never sends the form.
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.preventDefault()
            }}
            placeholder={placeholder}
            autoComplete="off"
          />
        </div>
        <div id={`${id}-list`} aria-live="polite" className={styles.count}>
          {found === total ? `${total} details` : `${found} of ${total} details`}
        </div>
        {shown.map((group, i) => (
          <section key={group.title} className={styles.group} aria-labelledby={`${id}-group-${i}`}>
            <h3 id={`${id}-group-${i}`} className={styles.groupTitle}>
              {group.title}
            </h3>
            <ul className={styles.options}>
              {group.options.map((option) => (
                <li key={option.token}>
                  <button type="button" className={styles.option} onClick={() => choose(option)}>
                    <span className={styles.optionLabel}>{option.label}</span>
                    <span className={styles.optionValue}>{option.value}</span>
                    {option.description ? <span className={styles.optionDescription}>{option.description}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {found === 0 ? <p className={styles.note}>No details found. Try another word, such as days, fee or address.</p> : null}
      </Drawer>
    </>
  )
}
