/**
 * The office's lists keep their state in the address (filters, sort, page), so a view can be
 * reloaded, bookmarked and shared, and works without JavaScript. These pure helpers read that
 * state from `searchParams` and write the links that change it. Safe anywhere.
 */

export type SearchParamsRecord = Record<string, string | string[] | undefined>
export type SortDirection = 'asc' | 'desc'
export interface SortState<Key extends string = string> {
  key: Key
  dir: SortDirection
}

/** The first value of a parameter, trimmed; undefined when absent or empty. Without the null character, which the database refuses. */
export function param(params: SearchParamsRecord, name: string): string | undefined {
  const raw = params[name]
  const value = (Array.isArray(raw) ? raw[0] : raw)?.replaceAll('\0', '').trim()
  return value ? value.slice(0, 200) : undefined
}

/** A parameter that must be one of `allowed` (a status, say); anything else is ignored. */
export function oneOf<T extends string>(params: SearchParamsRecord, name: string, allowed: readonly T[]): T | undefined {
  const value = param(params, name)
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : undefined
}

/** A date parameter in YYYY-MM-DD (from `<input type="date">`), checked to be a real day. */
export function dateParam(params: SearchParamsRecord, name: string): string | undefined {
  const value = param(params, name)
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : undefined
}

/** The page asked for: a whole number from 1 (default 1, at most 10,000). */
export function pageParam(params: SearchParamsRecord, name = 'page'): number {
  const value = Number(param(params, name))
  return Number.isInteger(value) && value >= 1 ? Math.min(value, 10_000) : 1
}

/** `?sort=placed&dir=asc`, limited to the sortable keys; the fallback otherwise. */
export function sortParam<Key extends string>(params: SearchParamsRecord, allowed: readonly Key[], fallback: SortState<Key>): SortState<Key> {
  const key = oneOf(params, 'sort', allowed)
  if (!key) return fallback
  const dir = oneOf(params, 'dir', ['asc', 'desc'] as const) ?? 'asc'
  return { key, dir }
}

/**
 * `path` with the current parameters and some changed: `null` or `''` removes one. Changing
 * anything but the page goes back to the first page (a page number belongs to one view).
 *
 *   hrefWith('/admin/orders', { status: 'packed', page: '3' }, { sort: 'total', dir: 'desc' })
 *   → '/admin/orders?status=packed&sort=total&dir=desc'
 */
export function hrefWith(path: string, params: SearchParamsRecord, changes: Record<string, string | number | null | undefined>): string {
  const query = new URLSearchParams()
  for (const [name, raw] of Object.entries(params)) {
    const value = Array.isArray(raw) ? raw[0] : raw
    if (value) query.set(name, value)
  }
  if (!('page' in changes)) query.delete('page')
  for (const [name, value] of Object.entries(changes)) {
    if (value === null || value === undefined || value === '') query.delete(name)
    else query.set(name, String(value))
  }
  if (query.get('page') === '1') query.delete('page')
  const text = query.toString()
  return text ? `${path}?${text}` : path
}

/** The rows of one page: `{ offset, limit }` for a query, from the page number and size. */
export function pageWindow(page: number, pageSize: number): { offset: number; limit: number } {
  return { offset: (Math.max(1, page) - 1) * pageSize, limit: pageSize }
}

/** The number of the last page (1 when there is nothing to show). */
export function lastPage(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(Math.max(0, total) / Math.max(1, pageSize)))
}
