/**
 * Small pure helpers for the office's document editors (Client Components that keep a whole
 * document in state and send it as JSON with saveDocumentAction): reading and changing a value at
 * a field path ("lookRows.2.title"), moving rows of a list, and picking out the problems the server
 * returned for one part of the form. The paths are the ones the checks use (src/lib/site/checks.ts),
 * so a problem the server finds lands beside the right field.
 */

/** The parts of a path: "lookRows.2.title" → ["lookRows", 2, "title"]. */
function parts(path: string): (string | number)[] {
  return path === '' ? [] : path.split('.').map((part) => (/^\d+$/.test(part) ? Number(part) : part))
}

/** The value at a path, or undefined. */
export function getIn(value: unknown, path: string): unknown {
  let at: unknown = value
  for (const part of parts(path)) {
    if (at == null || typeof at !== 'object') return undefined
    at = (at as Record<string | number, unknown>)[part]
  }
  return at
}

/** A copy of `value` with `next` at `path` (objects and arrays on the way are copied, nothing else). */
export function setIn<T>(value: T, path: string, next: unknown): T {
  const [head, ...rest] = parts(path)
  if (head === undefined) return next as T
  const restPath = rest.join('.')
  if (Array.isArray(value)) {
    const copy = [...value]
    copy[head as number] = setIn(copy[head as number], restPath, next)
    return copy as T
  }
  const base = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  return { ...base, [head]: setIn(base[head as string], restPath, next) } as T
}

/** The list with the item at `from` moved to `to` (both kept within the list). */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const copy = [...items]
  if (from < 0 || from >= copy.length) return copy
  const target = Math.max(0, Math.min(copy.length - 1, to))
  const [item] = copy.splice(from, 1)
  copy.splice(target, 0, item as T)
  return copy
}

/** The list without the item at `index`. */
export function removeItem<T>(items: readonly T[], index: number): T[] {
  return items.filter((_, i) => i !== index)
}

/** The list with `item` inserted at `index` (the end by default). */
export function insertItem<T>(items: readonly T[], item: T, index: number = items.length): T[] {
  const copy = [...items]
  copy.splice(Math.max(0, Math.min(copy.length, index)), 0, item)
  return copy
}

/**
 * The problems under one part of the form, with the prefix taken off: errorsUnder({ "link.href":
 * "…" }, "link") → { href: "…" }. A problem on the part itself comes back under "".
 */
export function errorsUnder(errors: Readonly<Record<string, string>>, prefix: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [path, message] of Object.entries(errors)) {
    if (path === prefix) out[''] = message
    else if (path.startsWith(`${prefix}.`)) out[path.slice(prefix.length + 1)] = message
  }
  return out
}

/**
 * Whether a list's new `order` (for each row now, the row it was before; -1 for a new one) moved
 * or removed a row. A row changed in place ([0, 1, 2]) or added at the end ([0, 1, -1]) moves
 * nothing, so every problem is still about the row it names.
 */
export function rowsMoved(order: readonly number[]): boolean {
  return !order.every((was, now) => was === now || was === -1)
}

/**
 * A list's problems after a row moved or was removed: the rows' numbers in the paths follow the
 * rows, so a problem stays beside the row it was about. `order` lists, for each row now, the row
 * it was before (-1 for a new one).
 */
export function errorsAfterReorder(errors: Readonly<Record<string, string>>, prefix: string, order: readonly number[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [path, message] of Object.entries(errors)) {
    const match = path.startsWith(`${prefix}.`) ? /^(\d+)(\..*)?$/.exec(path.slice(prefix.length + 1)) : null
    if (!match) {
      out[path] = message
      continue
    }
    const now = order.indexOf(Number(match[1]))
    if (now >= 0) out[`${prefix}.${now}${match[2] ?? ''}`] = message
  }
  return out
}
