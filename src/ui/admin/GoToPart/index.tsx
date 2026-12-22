'use client'

import { usePathname } from 'next/navigation'
import { useEffect } from 'react'

const FIELD = 'input, select, textarea, button, a[href]'
const WAIT_MS = 15_000
/** What someone does who has started on the page themselves: they are not moved any more. */
const STARTED = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const

/** The part with this id where it can be seen, any disclosure around it opened; null while it has not arrived, waits in a form that is not ready (OfficeForm: it takes no focus yet), or is on a page the router keeps hidden. */
function partOnPage(id: string): HTMLElement | null {
  const part = document.getElementById(id)
  if (!part || part.closest('[inert]')) return null
  for (let around = part.closest('details'); around; around = around.parentElement?.closest('details') ?? null) around.open = true
  return part.getClientRects().length ? part : null
}

/**
 * Brings a part of the page into view: a field in the middle of the screen, ready to type in; a
 * section (its heading has the id) or a group of fields at the top, as the place the keyboard and a
 * screen reader go on from. False when the page has no such part (yet).
 */
export function goToPart(id: string): boolean {
  const part = partOnPage(id)
  if (!part) return false
  if (part.matches(FIELD)) {
    part.scrollIntoView({ block: 'center' })
  } else {
    if (!part.hasAttribute('tabindex')) part.tabIndex = -1
    const whole = part.matches('h1, h2, h3') ? part.closest('section') : null
    ;(whole ?? part).scrollIntoView()
  }
  part.focus({ preventScroll: true })
  return true
}

/**
 * Opens an office screen at the part its address names ("/admin/settings/contact#setting-gstin"). The
 * parts of a screen stream in after the page itself, too late for the browser or the router to
 * find them, so this waits for the part to arrive. Once, in the office's layout, inside a Suspense
 * boundary (it reads the path).
 */
export function GoToPart() {
  const pathname = usePathname()

  useEffect(() => {
    // Every id of the office is plain letters, digits and hyphens, so an address needs no decoding.
    const id = window.location.hash.slice(1)
    if (!id || goToPart(id)) return
    const arrivals = new MutationObserver(() => {
      if (goToPart(id)) stop()
    })
    const timer = setTimeout(stop, WAIT_MS)
    function stop() {
      arrivals.disconnect()
      clearTimeout(timer)
      for (const event of STARTED) window.removeEventListener(event, stop)
    }
    arrivals.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'style', 'inert'] })
    for (const event of STARTED) window.addEventListener(event, stop, { passive: true })
    return stop
  }, [pathname])

  return null
}
