import 'server-only'

/* What a duplicated page and a duplicated story have in common: their title and their address. */

const TITLE_MAX = 80
const SLUG_MAX = 60
const MARK = ' (copy)'

/** What a new one is a copy of, by id, and the form that asked for it: each copy has an address of its own, so the form is taken once (`transactOnce`). */
export interface Copied {
  of: number
  form?: unknown
}

/** The words with their title marked as a copy, cut to what a title may hold. */
export function asCopy(document: unknown): unknown {
  const { title, ...rest } = document as { title?: unknown }
  if (typeof title !== 'string' || !title.trim()) return { ...rest, title: 'Copy' }
  // A detail from Settings is never cut in half: a title too long to mark stays as it is.
  return { ...rest, title: title.length + MARK.length > TITLE_MAX ? title : `${title}${MARK}` }
}

/** "delivery-copy", or the first of "delivery-copy-2", "-3"… that `takenOf` does not report. */
export async function freeCopyOf(slug: string, takenOf: (slugs: string[]) => Promise<string[]>): Promise<string> {
  const base = slug.replace(/-copy(?:-\d+)?$/, '').slice(0, SLUG_MAX - '-copy-99'.length).replace(/-+$/, '')
  const tries = Array.from({ length: 99 }, (_, i) => (i === 0 ? `${base}-copy` : `${base}-copy-${i + 1}`))
  const taken = new Set(await takenOf(tries))
  return tries.find((candidate) => !taken.has(candidate)) ?? tries[0]!
}
