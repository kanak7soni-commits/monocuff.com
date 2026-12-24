/*
 * A new version of the shop goes online while its pages are open.
 *
 * What is sent from such a page is done by the new version. But the framework does not draw one version into the other:
 * it loads the page again, at the address it has. What the answer was about to open or to say goes with the old page: a
 * customer who had just placed an order stood before the checkout as if nothing had happened, and could place it twice.
 * So a page that goes leaves a note for the one after it: where it had set out for, and what it was showing.
 */

import { store } from '@/theme/store'

const KEY = store.storageKeys.note
/** What is loaded later than this is another visit. */
const SOON_MS = 60_000

interface Note {
  at: number
  /** The page that left it. */
  by: string
  /** Where that page had set out for, and had not arrived. */
  to: string | null
  /** The page after it has gone on there. */
  gone?: true
  /** What its parts were showing, by the part's name. */
  shown: Record<string, unknown>
}

/** An address without the part of the page it names, which the framework leaves out as it loads the page again. */
function address(url: string): string {
  const { origin, pathname, search } = new URL(url, window.location.href)
  return origin + pathname + search
}

let setOutFor: { to: string; from: string; at: number } | null = null
const parts = new Map<string, (leaving: boolean) => unknown>()
let brought: Record<string, unknown> = {}

/** The page is about to be left for this address: by the router, or by `leaveFor`. */
export function settingOut(to: string): void {
  setOutFor = { to: new URL(to, window.location.href).href, from: address(window.location.href), at: Date.now() }
}

/** Leaves for the address an answer has brought, on another site: the payment provider's page. Use it in place of `location.assign`. */
export function leaveFor(url: string): void {
  settingOut(url)
  window.location.assign(url)
}

/**
 * What a part of the page shows is shown by the next one too: `showing` gives it as plain data, or null for nothing.
 * It is told whether the page is being left for another, or only loaded again. Returns what ends it.
 */
export function carry(part: string, showing: (leaving: boolean) => unknown): () => void {
  parts.set(part, showing)
  return () => {
    if (parts.get(part) === showing) parts.delete(part)
  }
}

/** What this part was showing on the page that has made way for this one. Told once. */
export function broughtAlong<T>(part: string): T | null {
  const shown = brought[part] as T | undefined
  delete brought[part]
  return shown ?? null
}

/** Storage can be full, or off in a private window: the page is then loaded again without a word, as the framework does it. */
function leave(note: Note | null): void {
  try {
    if (note) sessionStorage.setItem(KEY, JSON.stringify(note))
    else sessionStorage.removeItem(KEY)
  } catch {}
}

function leaveNote(): void {
  const by = address(window.location.href)
  const to = setOutFor?.from === by && address(setOutFor.to) !== by && Date.now() - setOutFor.at < SOON_MS ? setOutFor.to : null
  const shown = Object.fromEntries([...parts].map(([part, showing]) => [part, showing(to !== null)]).filter(([, what]) => what !== null))
  if (to || Object.keys(shown).length) leave({ at: Date.now(), by, to, shown })
}

/** The note of the page that has made way for this one: not of a page the customer has loaded again, come back to, or gone to by its address. */
function findNote(): Note | null {
  try {
    const note = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Note | null
    const [loaded] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
    const sent = document.referrer !== '' && (!loaded || loaded.type === 'navigate')
    return note && sent && address(document.referrer) === note.by && Date.now() - note.at < SOON_MS ? note : null
  } catch {
    return null
  }
}

/** Goes on where the page before this one had set out for, or keeps what it was showing. To be asked before the page is drawn (src/instrumentation-client.ts). */
export function goOnAfterUpdate(): void {
  const note = findNote()
  leave(null)
  if (note) {
    const here = address(window.location.href)
    // Once: should that address lead back here, this is where the customer is to be.
    if (note.to && !note.gone && note.by === here) {
      leave({ ...note, at: Date.now(), gone: true })
      window.location.replace(note.to)
      return
    }
    if (note.by === here || (note.to && address(note.to) === here)) brought = note.shown
  }
  window.addEventListener('pagehide', leaveNote)
}
