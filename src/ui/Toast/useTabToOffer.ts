'use client'

import { useEffect } from 'react'
import { focusOn } from '@/ui/focus-on'

/** What had the focus before a message, while the message has it. */
let before: HTMLElement | null = null
/** The message whose offer the keyboard has been taken to, once. */
let taken: number | undefined

const inMessage = () => Boolean(document.activeElement?.closest('[data-toast]'))

/** Gives the focus back to where it was, a heading or a row too: once an offer has been taken, or passed over. */
export function leaveOffer() {
  if (before && inMessage()) focusOn(before)
  before = null
}

/**
 * A message stands at the end of the page and goes after some seconds: too far for the keyboard. The next Tab goes to
 * what the `newest` one offers ("Undo", "View bag"), once; the one after goes on from where the focus was, and Shift and
 * Tab back to it.
 */
export function useTabToOffer(newest: number | undefined) {
  useEffect(() => {
    if (newest === undefined) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return
      if (inMessage()) {
        if (!before?.isConnected) return
        // Without Shift, the browser goes on from here to what comes next.
        leaveOffer()
        if (event.shiftKey) event.preventDefault()
        return
      }
      if (event.shiftKey || taken === newest) return
      taken = newest
      const from = document.activeElement
      const offer = document.querySelector<HTMLElement>(`[data-toast="${newest}"] :is(a, button)`)
      offer?.focus({ preventScroll: true })
      // Behind an open dialog it takes no focus.
      if (!offer || document.activeElement !== offer) return
      before = from instanceof HTMLElement ? from : null
      event.preventDefault()
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [newest])
}
