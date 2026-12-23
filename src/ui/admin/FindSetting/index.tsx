'use client'

import Link from 'next/link'
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent } from 'react'
import { findPlaces, type OfficePlace } from '@/lib/office-finder'
import { goToPart } from '@/ui/admin/GoToPart'
import { Icon } from '@/ui/Icon'
import { Selvedge } from '@/ui/Selvedge'
import styles from './FindSetting.module.css'

export interface FindSettingProps {
  /** The screens, parts and fields the staff member's role may open (placesFor in src/lib/office-finder.ts). */
  places: readonly OfficePlace[]
}

/** Two letters at least ("PAN", "hsn"), as in the shop's search. */
const MIN_QUERY = 2

/**
 * Find a setting, in the office's header: a button like the shop's search (its icon alone below 1080 px)
 * that opens a search of the office's screens and settings. "free delivery" leads to the field that sets it,
 * with where it is said beside it. Opens with "/" too; Enter follows the first result, the arrow keys
 * move through them; Esc, Close and a press on the scrim close it, and focus returns to the
 * button. Before the page is ready the button opens Settings, which lists its screens.
 */
export function FindSetting({ places }: FindSettingProps) {
  const id = useId()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const pressOnScrim = useRef(false)
  /** The place just followed: it has the focus next, so the button does not take it back. */
  const following = useRef(false)
  const [query, setQuery] = useState('')
  const asked = query.trim().length >= MIN_QUERY
  const found = asked ? findPlaces(places, query) : []

  function open() {
    const dialog = dialogRef.current
    if (!dialog || dialog.open) return
    following.current = false
    dialog.showModal()
    document.documentElement.style.overflow = 'hidden'
    inputRef.current?.focus()
    inputRef.current?.select()
  }

  const close = () => dialogRef.current?.close()

  useEffect(() => {
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) return
      // Not over another dialog, and only from the header in view (the router keeps pages it has left).
      if (document.querySelector('dialog[open]') || !buttonRef.current?.getClientRects().length) return
      event.preventDefault()
      open()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.documentElement.style.overflow = ''
    }
  }, [])

  function follow(event: MouseEvent<HTMLAnchorElement>, href: string) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    following.current = true
    close()
    // Changes on the screen are not saved yet: LeaveGuard asks first.
    if (event.defaultPrevented) return
    // On this screen already: the address alone changes, so the part is shown from here.
    const url = new URL(href, window.location.href)
    if (url.pathname === window.location.pathname && url.hash) window.setTimeout(() => goToPart(url.hash.slice(1)))
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    listRef.current?.querySelector('a')?.click()
  }

  function onKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key === 'Escape') {
      // Close rather than let the search field clear itself.
      event.preventDefault()
      close()
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const links = [...(listRef.current?.querySelectorAll('a') ?? [])]
      if (!links.length) return
      event.preventDefault()
      const at = links.indexOf(document.activeElement as HTMLAnchorElement) + (event.key === 'ArrowDown' ? 1 : -1)
      if (at < 0) inputRef.current?.focus()
      else links[Math.min(at, links.length - 1)]?.focus()
      return
    }
    if (event.key !== 'Tab') return
    const stops = [...event.currentTarget.querySelectorAll<HTMLElement>('a[href], button, input')].filter((element) => element.getClientRects().length > 0)
    const first = stops[0]
    const last = stops[stops.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last?.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first?.focus()
    }
  }

  return (
    <>
      <form
        action="/admin/settings"
        className={styles.trigger}
        onSubmit={(event) => {
          event.preventDefault()
          open()
        }}
      >
        <button ref={buttonRef} type="submit" className={styles.button} aria-haspopup="dialog">
          <Icon name="search" size={20} strokeWidth={1.4} className={styles.buttonIcon} />
          <span className={styles.buttonLabel}>Find a setting</span>
        </button>
      </form>

      <dialog
        ref={dialogRef}
        className={styles.dialog}
        aria-label="Find a setting"
        onKeyDown={onKeyDown}
        onClose={() => {
          document.documentElement.style.overflow = ''
          if (!following.current) buttonRef.current?.focus({ preventScroll: true })
        }}
        onPointerDown={(event) => {
          pressOnScrim.current = event.target === event.currentTarget
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget && pressOnScrim.current) close()
          pressOnScrim.current = false
        }}
      >
        <div className={styles.panel}>
          <Selvedge />
          <div className={styles.bar}>
            <form role="search" className={styles.form} onSubmit={submit}>
              <Icon name="search" size={20} strokeWidth={1.4} className={styles.formIcon} />
              <label htmlFor={`${id}-query`} className="visually-hidden">
                Find a setting
              </label>
              <input
                ref={inputRef}
                id={`${id}-query`}
                className={styles.input}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                enterKeyHint="go"
                aria-describedby={`${id}-hint`}
              />
            </form>
            <button type="button" className={styles.close} onClick={close}>
              <Icon name="close" size={14} strokeWidth={1.4} />
              <span className={styles.closeLabel}>Close</span>
            </button>
          </div>

          <p role="status" className="visually-hidden">
            {asked ? (found.length ? `${found.length} ${found.length === 1 ? 'result' : 'results'}` : `No results for ${query.trim()}`) : ''}
          </p>

          <div className={styles.body}>
            <p id={`${id}-hint`} className={asked ? 'visually-hidden' : styles.note}>
              Search the screens and settings of the office, for example delivery fee, holidays or invoice number.
            </p>
            {asked && !found.length ? (
              <p className={styles.note}>
                No results for “{query.trim()}”. Try another word, or open <PlainLink href="/admin/products" label="Catalogue" follow={follow} />, <PlainLink href="/admin/site" label="Site" follow={follow} /> or{' '}
                <PlainLink href="/admin/settings" label="Settings" follow={follow} />.
              </p>
            ) : null}
            {found.length ? (
              <ul ref={listRef} className={styles.results} aria-label="Results">
                {found.map((place) => (
                  <li key={place.href}>
                    <Link href={place.href} prefetch={false} className={styles.result} onClick={(event) => follow(event, place.href)}>
                      <span className={styles.name}>{place.label}</span>
                      <span className="visually-hidden">, </span>
                      <span className={styles.where}>{place.where}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      </dialog>
    </>
  )
}

function PlainLink({ href, label, follow }: { href: string; label: string; follow: (event: MouseEvent<HTMLAnchorElement>, href: string) => void }) {
  return (
    <Link href={href} prefetch={false} onClick={(event) => follow(event, href)}>
      {label}
    </Link>
  )
}
