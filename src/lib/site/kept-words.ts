/**
 * What an editor held when it was left without saving, kept in the browser (never sent to the
 * server) and offered back the next time the editor opens. It is kept with the document as it was
 * stored then, so that only what was changed goes back into the document as it is by then: what
 * others have saved in it since stays (./rejoin.ts). A screen that edits one part of a document
 * others edit too (a collection's words) keeps its part alone. Pure: the component (KeptWords in
 * src/ui/admin/DraftBar) reads and writes the browser's storage.
 */

import { rejoin, sameWords } from './rejoin'

/** How long words are kept: long enough for a holiday, not for ever. */
const KEPT_DAYS = 14

/** One screen's part of a document. */
export interface DocumentPart<T, P> {
  /** The part, as the document holds it. */
  of: (value: T) => P
  /** The document with this part in place of its own, and everything else as it is. */
  into: (value: T, part: P) => T
}

/** What an entry holds: the whole document an editor edits, or its part of a shared one. */
export type KeptAs = 'value' | 'part'

export interface Kept<T> {
  value: T
  /** The same as it was stored then, before anything was typed. */
  stored: T
  /** The version of the document the words were typed on. */
  version: number
  at: Date
}

/** The storage name of an editor's words ("page-12", "home.men"). */
export const keptKey = (editor: string) => `office-words:${editor}`

export function keptEntry<T>({ value, stored, version }: Omit<Kept<T>, 'at'>, as: KeptAs, at: Date = new Date()): string {
  return JSON.stringify({ [as]: value, stored, version, at: at.toISOString() })
}

/**
 * The words in a storage entry, or null when there are none, they cannot be read or they are too old,
 * when it does not say what was stored then (kept before it did so), or when a screen that keeps its
 * part finds a whole document: put back, those would undo what others have changed since.
 */
export function readKept<T>(entry: string | null, as: KeptAs, now: Date = new Date()): Kept<T> | null {
  if (!entry) return null
  try {
    const { [as]: value, stored, version, at } = JSON.parse(entry) as { value?: T; part?: T; stored?: T; version?: unknown; at?: unknown }
    const time = new Date(String(at))
    if ([value, stored].some((held) => held === undefined || held === null) || typeof version !== 'number' || !(now.getTime() - time.getTime() < KEPT_DAYS * 86_400_000)) return null
    return { value: value!, stored: stored!, version, at: time }
  } catch {
    return null
  }
}

/** What the editor holds now, with the kept words put back into it. */
export function withKept<T>(kept: Kept<T>, value: T): T {
  return rejoin(kept.stored, kept.value, value)
}

/** Whether kept words are worth offering: not when the editor already holds all that was changed. */
export function differs<T>(kept: Kept<T>, value: T): boolean {
  return !sameWords(withKept(kept, value), value)
}
