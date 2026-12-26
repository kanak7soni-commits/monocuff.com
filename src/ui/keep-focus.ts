/*
 * Keeps the place of a customer, or of a colleague in the office, who uses the keyboard or a screen reader.
 *
 * A new page: the framework keeps the page before in the document, hidden, and leaves the focus in it. The next
 * Tab went on from there, to the newsletter field in the footer, and a screen reader was given the name of the
 * page just left. The focus goes to the heading of the new page (or the part of it the link names), which is read
 * out; where it stays on a link of the header, the name of the page is spoken instead. Back returns to the link
 * that was followed. Another search on the search page is a new page too, by its heading; a list of the office, filtered
 * or searched, says how many it has found (`data-found`).
 *
 * "Skip to content" gives the focus to the page's content, for as long as it has it. Were `main` able to take it all
 * the time, a press on any words of the page would give it the focus, and the next Tab went back to the beginning.
 *
 * A step finished: its button has gone ("Mark as packed"), or its row has moved, and the focus with it. A button
 * that comes back, or is drawn anew, gets it back; otherwise it goes to the row now in that place, or to the heading
 * of the part. One that is switched off by its own work ("Move up", once the row is at the top) gives it to its row.
 *
 * A bar that is there only while the page stands at a certain place (a product's Add to bag at the foot of a phone,
 * `data-scrolls-away`) goes with the focus in it as the page is scrolled: nothing was finished, and it is left at that.
 *
 * "Next" under a list: the view goes back to the top, and the focus with it, to the beginning of the list.
 *
 * It acts only when the focus is on nothing and was not taken away on purpose, so whatever a page does for
 * itself comes first. The page stays where it is, but for somebody who uses the keys and would not see where they are now:
 * at the heading of an editor whose changes have been discarded, far above.
 */

import { focusOn } from './focus-on'
import { sayAloud } from './say-aloud'
import { isNowhere, isShown, placedOn } from './still-there'

const isUsable = (element: Element) => isShown(element) && !element.matches(':disabled') && !element.closest('[inert]')
const hasScrolledAway = (element: Element) => Boolean(element.closest('[data-scrolls-away][inert]'))
/** Its form is being sent: the button that sends it stays in the tab order and says that it is at work (Button, `loading`). */
const isSending = (element: Element) => Boolean(element.closest('form, dialog')?.querySelector('button[aria-disabled="true"]'))

/** How long the heading of a new page is waited for on a slow connection, a dialog that closes as the page changes, and a page that is still being filled in. */
const DRAWN_MS = 15_000
const CLOSING_MS = 1000
const BUSY_MS = 3000

const HEADINGS = 'h1, h2, h3, h4'
const shownIn = (part: ParentNode, selector: string) => [...part.querySelectorAll<HTMLElement>(selector)].find(isShown)
const nameOf = (control: Element) => control.getAttribute('aria-label') ?? control.textContent
const wordsOf = (heading: Element | undefined) => heading?.textContent.replace(/\s+/g, ' ').trim() ?? ''

/** The focus is where the view is not: on the link of the footer that opened a page, now shown from its beginning. */
const isOutOfView = () => {
  const { top, bottom } = document.activeElement!.getBoundingClientRect()
  return bottom <= 0 || top >= innerHeight
}

/** The part of the page that its address names after the "#" ("#returns" on the page of frequent questions). */
function namedByAddress() {
  let name = location.hash.slice(1)
  try {
    name = decodeURIComponent(name)
  } catch {
    // Cut off or mistyped ("#100%"): it names nothing.
  }
  const part = name && document.getElementById(name)
  if (!part || !isShown(part)) return
  return part.matches(HEADINGS) ? part : (shownIn(part, HEADINGS) ?? part)
}

interface Place {
  control: HTMLElement
  /** The elements round it from the inside out, each with the place of the one inside it. */
  round: [Element, number][]
}

export function keepFocus(): void {
  /** What had the focus last. */
  let last: Place | null = null
  /** What had it as each dialog was opened. */
  const behind = new WeakMap<Element, Place>()
  /** The focus went because the page changed under it, and when. */
  let lost = false
  let lostAt = 0
  /** How often a place has been tried that did not take it. */
  let tried = 0
  /** Whether the keyboard was used last, and not a press. */
  let byKeys = false
  /** A control that was switched off, and what has the focus until it can be used again. */
  let away: { from: HTMLElement; to: HTMLElement } | null = null
  let timer = 0

  let path = location.pathname
  /** A page has been opened and not named yet: when, and whether by Back. */
  let arrival: { at: number; back: boolean } | null = null
  let poppedTo: string | null = null
  /** What had the focus on each page when it was left. */
  const left = new Map<string, WeakRef<HTMLElement>>()

  /** Where a list with pages stands ("Page 1 of 5", Pagination) as "Next" is reached, and whether it has been pressed. */
  let pages: string | undefined
  let query = location.search
  let turning = false
  /** The heading of the page as it was used last, and until when to wait for another after a search. */
  let called = ''
  let searched = 0
  /** What the list of the page said then that it had found, and where. */
  let found: { part?: HTMLElement; words?: string } = {}

  /** The same control drawn anew, the row now in its place, the item it was in, or the heading of the part it was in. */
  function placeNear({ control, round }: Place, passed = new Set<Element>()): HTMLElement | undefined {
    let nearest = true
    for (const [element, at] of round) {
      if (!isShown(element)) {
        // A dialog that has closed: where it was opened from. Two may have been opened from each other (the bag and a look).
        const opener = passed.has(element) ? undefined : behind.get(element)
        passed.add(element)
        if (opener) return isUsable(opener.control) ? opener.control : placeNear(opener, passed)
        continue
      }
      if (element.matches('ul, ol, tbody')) {
        const row = element.children[Math.min(at, element.children.length - 1)]
        if (row instanceof HTMLElement && isShown(row)) return row
      }
      if (nearest) {
        nearest = false
        const same = [...element.querySelectorAll<HTMLElement>(control.tagName)].filter((other) => nameOf(other) === nameOf(control) && isUsable(other))
        if (same.length === 1) return same[0]
      }
      if (element.matches('li, tr, article')) return element as HTMLElement
      if (element.matches('section, fieldset, form, aside, dialog, main')) {
        const heading = shownIn(element, HEADINGS)
        if (heading) return heading
      }
    }
    return shownIn(document, 'h1')
  }

  function arrive({ at, back }: { at: number; back: boolean }) {
    const waited = performance.now() - at
    // The drawer or the menu that led here is closing, and gives the focus back to what opened it.
    if (waited < CLOSING_MS && document.querySelector('dialog:modal')) return lookSoon()
    const heading = shownIn(document, 'h1')
    // The page is on its way, with its title already there: its own title comes next, and would be read out as well.
    if (waited < BUSY_MS && heading?.closest('[aria-busy="true"]')) return lookSoon()
    const was = back ? left.get(path)?.deref() : undefined
    if (was && isNowhere() && isUsable(was)) focusOn(was)
    const main = shownIn(document, 'main')
    if (isNowhere() || document.activeElement === main || (heading && !back && isOutOfView())) {
      if (heading) focusOn(namedByAddress() ?? heading)
      else if (main) focusOn(main)
      // Behind a dialog nothing takes the focus.
      if (heading && isNowhere() && waited < DRAWN_MS) return lookSoon()
    } else if (heading) sayAloud(wordsOf(heading))
    if (heading || waited > DRAWN_MS) arrival = null
  }

  const nowFound = () => {
    const part = shownIn(document, '[data-found]')
    return { part, words: part?.dataset.found }
  }

  /** The same page for other words ("Results for linen"), or its list for another search ("12 orders"), once they are there. */
  function hearResults() {
    const now = wordsOf(shownIn(document, 'h1'))
    const list = nowFound()
    if (now && now !== called) sayAloud((called = now))
    // Drawn anew for each search, so that as many as before are found too.
    else if (list.words && (list.part !== found.part || list.words !== found.words)) sayAloud(list.words)
    else if (performance.now() < searched) return
    found = list
    searched = 0
  }

  /** The next page of a list, once it is there. */
  function turn() {
    const below = shownIn(document, '[data-pages]')
    const now = below?.dataset.pages
    if (!now || now === pages) return
    turning = false
    const list = shownIn(document, '[data-list]')
    if (list) focusOn(list)
    sayAloud(now)
    found = nowFound()
  }

  function look() {
    timer = 0
    if (arrival) return arrive(arrival)
    if (turning) return turn()
    if (searched) hearResults()
    if (away && isUsable(away.from)) return focusOn(away.from)
    if (!lost || !last || !isNowhere()) return
    const { control } = last
    const isOff = isShown(control) && !isUsable(control)
    // Waiting for the shop's answer: it is given back when the answer is there. With none to wait for it may be off for good.
    if (isOff && isSending(control)) return
    if (isOff && performance.now() < lostAt + 1000) return lookSoon()
    const place = isUsable(control) ? control : placeNear(last)
    if (!place) return
    if (isOff) away = { from: control, to: place }
    focusOn(place)
    placedOn(place)
    if (byKeys && document.activeElement === place && isOutOfView()) place.scrollIntoView({ block: 'center' })
    // Behind a dialog that is still sliding away nothing takes the focus yet.
    if (isNowhere() && tried++ < 10) lookSoon()
  }

  function lookSoon() {
    timer ||= window.setTimeout(look, 80)
  }

  document.addEventListener('focusin', ({ target }) => {
    if (!(target instanceof HTMLElement) || target === document.body) return
    const dialog = target.closest('dialog')
    // Not from a step inside it that has gone since (the mobile number, once the code is asked for).
    if (dialog && last && !last.round.some(([element]) => element === dialog)) behind.set(dialog, last)
    last = { control: target, round: [] }
    placedOn(null)
    lost = false
    tried = 0
    if (target !== away?.to) away = null
    turning = false
    pages = target.closest<HTMLElement>('[data-pages]')?.dataset.pages
    called = wordsOf(shownIn(document, 'h1'))
    // Not while a list is still on its way: it is what has changed since the search.
    if (!searched) found = nowFound()
    for (let inner: Element = target; inner.parentElement; inner = inner.parentElement) last.round.push([inner.parentElement, [...inner.parentElement.children].indexOf(inner)])
  })

  document.addEventListener('keydown', () => void (byKeys = true), true)

  // A press beside every control gives the focus up on purpose.
  document.addEventListener('pointerdown', () => {
    byKeys = false
    last = null
    lost = false
    away = null
  }, true)

  document.addEventListener('focusout', ({ target, relatedTarget }) => {
    if (relatedTarget || !last || target !== last.control) return
    if (hasScrolledAway(last.control)) last = null
    else if (!isUsable(last.control)) {
      lost = true
      lostAt = performance.now()
      lookSoon()
    }
    // Given up by the page itself (`blur()`), unless it is being taken out or moved at this moment.
    else setTimeout(() => {
      if (last?.control === target && !lost && isNowhere()) last = null
    })
  })

  document.addEventListener('click', ({ target }) => {
    const link = target instanceof Element ? target.closest<HTMLAnchorElement>('.skip-link') : null
    const content = link && document.getElementById(link.hash.slice(1))
    if (content) focusOn(content)
  })

  addEventListener('popstate', () => (poppedTo = location.pathname))

  new MutationObserver((records) => {
    if (location.pathname !== path) {
      if (last) left.set(path, new WeakRef(last.control))
      path = location.pathname
      query = location.search
      turning = false
      searched = 0
      arrival = { at: performance.now(), back: poppedTo === path }
      poppedTo = null
      look()
      return
    }
    if (location.search !== query) {
      query = location.search
      turning = pages !== undefined
      // The next page of a list says which it is.
      searched = turning ? 0 : performance.now() + DRAWN_MS
    }
    // Asked at every change of the page, so without measuring it.
    if (last && !lost && (document.activeElement ?? document.body) === document.body) {
      const from = last.control
      if (hasScrolledAway(from)) last = null
      else lost = !isUsable(from) || records.some(({ removedNodes }) => [...removedNodes].some((node) => node.contains(from)))
      if (lost) lostAt = performance.now()
    }
    if (lost || away || arrival || turning || searched) lookSoon()
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['disabled', 'hidden', 'inert', 'open', 'style'] })
}
