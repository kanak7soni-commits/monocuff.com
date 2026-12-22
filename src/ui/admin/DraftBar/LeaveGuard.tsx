'use client'

import { startTransition, useEffect, useRef, useState } from 'react'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'

/**
 * Whether the form with this id has been changed since it opened or was last saved: any `input`,
 * `change` or `site-edit` event inside it (editors that keep their value in state dispatch
 * `site-edit` on the form). A change of `savedKey` (the version after a save, or a count of saves)
 * means what is on screen is what is stored again.
 */
export function useUnsavedChanges(form: string, savedKey: unknown): boolean {
  const [dirty, setDirty] = useState(false)
  const [seenKey, setSeenKey] = useState(savedKey)
  if (!Object.is(seenKey, savedKey)) {
    // Saved (or someone else's version opened): what is on screen is what is stored.
    setSeenKey(savedKey)
    setDirty(false)
  }

  useEffect(() => {
    const element = document.getElementById(form)
    if (!element) return
    // As a transition: an urgent update here, on the form, would render before React's own handler
    // has read the keystroke, and a controlled field in the same component would lose it.
    const changed = (event: Event) => {
      // A file field sends its file as it is chosen: what it adds to the form is announced once taken.
      if (event.target instanceof HTMLInputElement && event.target.type === 'file') return
      startTransition(() => setDirty(true))
    }
    element.addEventListener('input', changed)
    element.addEventListener('change', changed)
    element.addEventListener('site-edit', changed)
    return () => {
      element.removeEventListener('input', changed)
      element.removeEventListener('change', changed)
      element.removeEventListener('site-edit', changed)
    }
  }, [form])

  return dirty
}

/**
 * Tells the DraftBar that the form changed (it listens for typing, and for this event): for changes
 * made without typing (a product picked, a row moved, a crop chosen, a switch turned).
 */
export function markEdited(formId: string): void {
  document.getElementById(formId)?.dispatchEvent(new Event('site-edit'))
}

/**
 * Asks before changes not saved are left behind. Following a link inside the office (the
 * navigation, a breadcrumb, Overview) opens "Leave without saving?" with Leave without saving and
 * Stay; reloading, closing the tab or typing another address asks through the browser's own
 * question. Links that open a new tab, downloads, clicks with a modifier key and links within this
 * page are left alone. The browser's Back and Forward buttons cannot be held up in the App Router,
 * so they are not asked about: KeptWords offers the words back instead.
 *
 * Leaving loads the next page afresh: the router keeps a visited page as it was, and would show the
 * words given up again on the way back.
 *
 * With `kept` (an editor that has KeptWords) it says the changes are kept in the browser.
 *
 * Leaving loads the next page afresh: the router keeps a visited page as it was, and would show the
 * words given up again on the way back.
 *
 * Render it while the form holds changes: `<LeaveGuard active={dirty && !readOnly} />`.
 */
export function LeaveGuard({ active, kept = false }: { active: boolean; kept?: boolean }) {
  const [leavingTo, setLeavingTo] = useState<string | null>(null)
  // Set once staff choose to leave, so the browser's own question is not asked as well.
  const released = useRef(false)

  useEffect(() => {
    if (!active) return
    released.current = false
    const warn = (event: BeforeUnloadEvent) => {
      if (released.current) return
      event.preventDefault()
    }
    // In the capture phase, before next/link sees the click: a link whose click is prevented does not navigate.
    const onClick = (event: MouseEvent) => {
      // Another editor on the page has asked already.
      if (event.defaultPrevented) return
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null
      if (!(link instanceof HTMLAnchorElement)) return
      if ((link.target && link.target !== '_self') || link.hasAttribute('download')) return
      const url = new URL(link.href, window.location.href)
      if (url.origin !== window.location.origin) return
      // A link within this page (a field's problem, "On this page") keeps everything typed.
      if (url.pathname === window.location.pathname && url.search === window.location.search) return
      event.preventDefault()
      setLeavingTo(`${url.pathname}${url.search}${url.hash}`)
    }
    window.addEventListener('beforeunload', warn)
    document.addEventListener('click', onClick, true)
    return () => {
      window.removeEventListener('beforeunload', warn)
      document.removeEventListener('click', onClick, true)
    }
  }, [active])

  const destination = leavingTo
  return (
    <ConfirmDialog
      title="Leave without saving?"
      confirmLabel="Leave without saving"
      pendingLabel="Leaving"
      cancelLabel="Stay on this page"
      open={destination !== null}
      onClose={() => setLeavingTo(null)}
      action={leaveAction}
      onDone={() => {
        if (!destination) return
        released.current = true
        window.location.assign(destination)
      }}
    >
      <p>{kept ? 'Your changes have not been saved. They are kept in this browser, and offered to you when you open this screen again.' : 'Your unsaved changes on this page will be lost.'}</p>
    </ConfirmDialog>
  )
}

// Nothing to send: leaving happens in the browser.
async function leaveAction() {
  return { ok: true as const }
}
