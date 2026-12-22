/**
 * What an editor held when it was left without saving, kept in the browser (never sent to the
 * server) and offered back the next time the editor opens. Pure: the component (KeptWords in
 * src/ui/admin/DraftBar) reads and writes the browser's storage.
 */

/** How long words are kept: long enough for a holiday, not for ever. */
const KEPT_DAYS = 14

export interface Kept<T> {
  value: T
  /** The version the words were typed on. */
  version: number
  at: Date
}

/** The storage name of an editor's words ("page-12", "home.men"). */
export const keptKey = (editor: string) => `office-words:${editor}`

export function keptEntry(value: unknown, version: number, at: Date = new Date()): string {
  return JSON.stringify({ value, version, at: at.toISOString() })
}

/** The words in a storage entry, or null when there are none, they cannot be read or they are too old. */
export function readKept<T>(entry: string | null, now: Date = new Date()): Kept<T> | null {
  if (!entry) return null
  try {
    const { value, version, at } = JSON.parse(entry) as { value?: T; version?: unknown; at?: unknown }
    const time = new Date(String(at))
    if (value === undefined || value === null || typeof version !== 'number' || !(now.getTime() - time.getTime() < KEPT_DAYS * 86_400_000)) return null
    return { value, version, at: time }
  } catch {
    return null
  }
}

/** Whether kept words are worth offering: not when the editor already holds the same. */
export function differs(kept: Kept<unknown>, value: unknown): boolean {
  return JSON.stringify(kept.value) !== JSON.stringify(value)
}
