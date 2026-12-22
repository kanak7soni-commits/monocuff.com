'use client'

import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { plainText } from '@/content/text'
import { factToken, type FactGroup, type FactOption } from '@/lib/site/facts'
import { Button } from '@/ui/Button'
import { Drawer } from '@/ui/Drawer'
import { Icon } from '@/ui/Icon'
import { TextInput } from '@/ui/TextInput'
import styles from './FactsMenu.module.css'

export { addressReading, onTheShop, readsDifferently, shopReading } from './reading'

/**
 * A field's hint with, under it, how the shop reads what is typed ("On the shop: Free returns
 * within 15 days.", "WhatsApp address: https://wa.me/…"), from onTheShop or addressReading. Part of
 * the hint, so it is read out with the field.
 */
export function hintWithReading(hint: ReactNode, reading: string | null): ReactNode {
  if (!reading) return hint
  return (
    <>
      {hint ? <span>{hint}</span> : null}
      <span className={styles.reading}>{reading}</span>
    </>
  )
}

export interface FactsMenuProps {
  /** Every fact with its value now (editorContext().facts). */
  facts: readonly FactOption[]
  /** The id of the input or textarea the fact goes into, at the cursor. */
  target: string
  /** The field is set in the house typeface (titles, headings, quotes, journal text): amounts are not offered. */
  serif?: boolean
  /** Links ([label](address)) can be used in the field: the facts written as links are offered. */
  links?: boolean
  /** Told the fact inserted ("{{returnDays}}"), after the field has it. */
  onInsert?: (token: string) => void
  /** The button's words. */
  label?: string
}

const GROUP_ORDER: FactGroup[] = ['Policies', 'Service promises', 'Delivery', 'Contact', 'Store', 'Shop']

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
 * "Insert a fact": the store's live values (the return window, the express fee, the telephone…)
 * with what each is now, to put into the words where the cursor is, written {{returnDays}}. The
 * shop fills each in when the page is shown, so a policy changed in Settings changes every page
 * that states it. Opens a panel (a bottom sheet on phones) with a search; choosing a fact puts it
 * in the field and returns there. Amounts are left out of fields set in the house typeface, which
 * never sets an amount; facts written as links only where links can go.
 */
export function FactsMenu({ facts, target, serif = false, links = false, onInsert, label = 'Insert a fact' }: FactsMenuProps) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const range = useRef<{ start: number; end: number } | null>(null)

  const offered = useMemo(() => facts.filter((f) => f.offered && (!serif || !f.amount) && (links || !f.link)), [facts, serif, links])
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    return offered.filter((f) => words.every((w) => `${f.label} ${f.description} ${f.value}`.toLowerCase().includes(w)))
  }, [offered, q])

  function openMenu() {
    const element = document.getElementById(target) as HTMLInputElement | HTMLTextAreaElement | null
    range.current = element ? { start: element.selectionStart ?? element.value.length, end: element.selectionEnd ?? element.value.length } : null
    setQ('')
    setOpen(true)
  }

  // The fact waiting to go in: put in once the panel has closed and handed focus back to the button.
  const waiting = useRef<string | null>(null)

  function insertWaiting() {
    const token = waiting.current
    if (!token) return
    waiting.current = null
    const element = document.getElementById(target) as HTMLInputElement | HTMLTextAreaElement | null
    if (element) insertAtCursor(element, token, range.current ?? undefined)
    onInsert?.(token)
  }

  function choose(fact: FactOption) {
    waiting.current = factToken(fact.name)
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
      <Drawer open={open} onClose={() => setOpen(false)} title="Insert a fact" subtitle="Facts are details from your settings, such as fees and delivery times. They update automatically wherever they are used." side="bottom" width={520}>
        <div className={styles.search}>
          <label htmlFor={`${id}-q`} className={styles.searchLabel}>
            Find a fact
          </label>
          <TextInput id={`${id}-q`} type="search" value={q} onChange={(e) => setQ(e.target.value)}
            // Inside an editor's form: Enter searches, it never sends the form.
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.preventDefault()
            }}
            placeholder="For example return, express or telephone"
            autoComplete="off"
          />
          {serif ? <p className={styles.note}>Facts with prices are not listed because prices cannot be used in this field.</p> : null}
        </div>
        <div id={`${id}-list`} aria-live="polite" className={styles.count}>
          {shown.length === offered.length ? `${offered.length} facts` : `${shown.length} of ${offered.length} facts`}
        </div>
        {GROUP_ORDER.map((group) => {
          const inGroup = shown.filter((f) => f.group === group)
          if (!inGroup.length) return null
          return (
            <section key={group} className={styles.group} aria-labelledby={`${id}-${group}`}>
              <h3 id={`${id}-${group}`} className={styles.groupTitle}>
                {group}
              </h3>
              <ul className={styles.facts}>
                {inGroup.map((fact) => (
                  <li key={fact.name}>
                    <button type="button" className={styles.fact} onClick={() => choose(fact)}>
                      <span className={styles.factLabel}>{fact.label}</span>
                      {/* As customers read it: a fact written as a link shows its words. */}
                      <span className={styles.factValue}>{plainText(fact.value)}</span>
                      <span className={styles.factDescription}>{fact.description}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
        {shown.length === 0 ? <p className={styles.note}>No facts found. Try another word, such as days, fee or address.</p> : null}
      </Drawer>
    </>
  )
}
