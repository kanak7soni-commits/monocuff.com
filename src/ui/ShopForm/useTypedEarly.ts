'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { broughtAlong, carry } from '@/ui/after-update'
import type { SentEarly } from './early-press'

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
type Typed = Map<Control, string | boolean>
/** A field by its id, and what it held. */
type Held = [string, string | boolean]

const subscribeNothing = () => () => {}
const isTick = (control: Control): control is HTMLInputElement => control.type === 'checkbox' || control.type === 'radio'

/** What the field held as the server sent it. */
function before(control: Control): string | boolean {
  if (control instanceof HTMLSelectElement) return ([...control.options].find((option) => option.defaultSelected) ?? control.options[0])?.value ?? ''
  return isTick(control) ? control.defaultChecked : control.defaultValue
}
const now = (control: Control) => (isTick(control) ? control.checked : control.value)

/** The fields of these kinds in which something has been typed, ticked or chosen, or filled in by the browser. */
function typedIn(part: HTMLElement | null, kinds: string): Typed {
  const typed: Typed = new Map()
  for (const control of part?.querySelectorAll<Control>(kinds) ?? []) if (now(control) !== before(control)) typed.set(control, now(control))
  return typed
}

/** Tells React of a value it has not heard of, as if it were given now. */
function tell(control: Control, value: string | boolean): void {
  if (!control.isConnected || control.disabled) return
  if (control instanceof HTMLSelectElement) {
    control.value = String(value)
    control.dispatchEvent(new Event('change', { bubbles: true }))
    return
  }
  if (isTick(control)) {
    // Of two choices, the one left hears of it from the one taken.
    if (control.type === 'radio' && !value) return
    control.checked = !value
    control.click()
    return
  }
  const caret = document.activeElement === control ? control.selectionStart : null
  // React tells its own handler of a value that differs from the last one set on the element itself: this one is set past it.
  control.value = String(before(control))
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(control), 'value')!.set!.call(control, value)
  if (caret !== null) control.setSelectionRange(caret, caret)
  control.dispatchEvent(new Event('input', { bubbles: true }))
}

/** The fields of a form that are on the page to be filled in. */
const fieldsOf = (form: HTMLFormElement) => [...form.querySelectorAll<Control>('input, select, textarea')].filter((field) => field.getClientRects().length > 0)

/**
 * What is typed, ticked, chosen or sent in a form (its `id`) before React has taken it over,
 * as on a slow phone. React hears of none of it, and would put every field whose value it keeps back at the next key. The
 * fields are told of it again once React is ready, and a form sent meanwhile is then sent, unless the choices made have
 * brought a field nobody has seen yet, such as the new size of an exchange: the page goes there, and the press is left to
 * the customer. Returns whether that is still to come.
 *
 * With a name (`carriedAs`), what the form holds goes along when an update of the website loads the page again, and is
 * told in the same way.
 */
export function useTypedEarly(id: string, carriedAs?: string): boolean {
  const waits = useSyncExternalStore(
    subscribeNothing,
    () => false,
    () => true,
  )
  // Only a page that came from the server has waited. Lists and longer texts are read before React takes them over: it puts them back as it does.
  const [chosen] = useState<Typed | null>(() => (waits && typeof document !== 'undefined' ? typedIn(document.getElementById(id), 'select, textarea') : null))
  const told = useRef(false)

  useEffect(() => {
    if (!carriedAs) return
    return carry(carriedAs, (leaving): Held[] | null => {
      const part = document.getElementById(id) as HTMLFormElement | null
      return leaving || !part ? null : fieldsOf(part).flatMap((field) => (field.id ? [[field.id, now(field)]] : []))
    })
  }, [id, carriedAs])

  useEffect(() => {
    const part = document.getElementById(id) as SentEarly | null
    if (!chosen || !part || told.current) return
    const typed = new Map([...typedIn(part, 'input, select, textarea'), ...chosen])
    let timer = window.setTimeout(() => {
      told.current = true
      const seen = new Set<Element>(fieldsOf(part))
      // Each in its place: a tick that brings further fields comes before them. One that waits for an answer (express delivery) is told when it is there.
      const bring = (held: Held[], times: number) => {
        const missing = held.filter(([field, value]) => {
          const control = document.getElementById(field) as Control | null
          if (control && now(control) !== value) flushSync(() => tell(control, value))
          return !control
        })
        if (missing.length && times) timer = window.setTimeout(() => bring(missing, times - 1), 250)
      }
      bring((carriedAs && broughtAlong<Held[]>(carriedAs)) || [], 20)
      // In their order on the page: a PIN code before the city it brings. One by one: each answer is drawn before the next.
      const fields = [...typed].sort(([a], [b]) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
      for (const [control, value] of fields) flushSync(() => tell(control, value))
      const button = part.sentEarly
      if (button === undefined) return
      button?.removeAttribute('data-sent')
      const unseen = fieldsOf(part).find((field) => !seen.has(field))
      if (unseen) {
        unseen.focus({ preventScroll: true })
        unseen.scrollIntoView({ block: 'center' })
      } else part.requestSubmit(button?.isConnected ? button : undefined)
      delete part.sentEarly
    })
    return () => window.clearTimeout(timer)
  }, [id, chosen, carriedAs])

  return waits
}
