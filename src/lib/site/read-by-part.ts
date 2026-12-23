/**
 * Stored words that no longer pass their checks (a rule that has grown stricter since, or data
 * written by hand), read part by part, so that one part never takes the others with it: the
 * introduction of one collection, one section of a page, one message. Pure
 * (tests/unit/read-by-part.test.ts).
 */

import type { z } from 'zod'
import { editorShape } from './drafts'

type Path = readonly PropertyKey[]
type Holder = Record<PropertyKey, unknown>

const holds = (value: unknown): value is Holder => typeof value === 'object' && value !== null
const at = (value: unknown, path: Path): unknown => path.reduce<unknown>((part, key) => (holds(part) ? part[key] : undefined), value)

/** Every text in a value, however deep, through `read`. */
function texts(value: unknown, read: (text: string) => string): unknown {
  if (typeof value === 'string') return read(value)
  if (Array.isArray(value)) return value.map((item) => texts(item, read))
  return holds(value) ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, texts(item, read)])) : value
}

/** Cuts the text at a path to a length. Answers it whole and cut, or null when no text is there. */
function cutText(value: unknown, path: Path, length: number): { whole: string; cut: string } | null {
  let holder = value
  for (const key of path) {
    if (!holds(holder)) return null
    const part = holder[key]
    if (typeof part === 'string') {
      const whole = part.trim()
      const cut = whole.slice(0, length).trim()
      holder[key] = cut
      return { whole, cut }
    }
    holder = part
  }
  return null
}

/**
 * The value with each part that fails left out of its list or, for a part with a name, reading as in
 * `starting`; with neither, the part that holds it goes the same way. A text past its length is read
 * whole: it is only longer than its field allows now. Null when nothing is left to read.
 */
export function readByPart<Schema extends z.ZodType>(schema: Schema, stored: unknown, starting: unknown): z.output<Schema> | null {
  const value = structuredClone(stored)
  const cut = new Map<string, string>()
  const tried = new Map<string, number>()
  // Each turn puts one part right; far more than the longest page has.
  for (let turn = 0; turn < 2_000; turn++) {
    const parsed = schema.safeParse(value)
    if (parsed.success) return texts(parsed.data, (text) => cut.get(text) ?? text) as z.output<Schema>
    const issue = parsed.error.issues[0]!
    if (issue.code === 'too_big' && issue.origin === 'string') {
      const text = cutText(value, issue.path, Number(issue.maximum))
      if (text && text.whole !== text.cut) {
        cut.set(text.cut, text.whole)
        continue
      }
    }
    // First the part itself, then what holds it: each as it starts, then without it.
    const name = issue.path.join('.')
    const step = tried.get(name) ?? 0
    tried.set(name, step + 1)
    const path = issue.path.slice(0, issue.path.length - Math.floor(step / 2))
    const key = path.at(-1)
    if (key === undefined) return null
    const holder = at(value, path.slice(0, -1))
    if (!holds(holder)) continue
    if (step % 2 === 0) {
      const own = path.some((part) => typeof part === 'number') ? undefined : at(starting, path)
      if (own !== undefined) holder[key] = structuredClone(own)
    } else if (Array.isArray(holder)) {
      holder.splice(Number(key), 1)
      // The places of what follows have moved up.
      tried.clear()
    } else delete holder[key]
  }
  return null
}

/** A value with what `from` has and it lacks. */
function filled(value: unknown, from: unknown): unknown {
  if (value === undefined) return from
  if (!holds(value) || !holds(from) || Array.isArray(value)) return value
  return { ...from, ...Object.fromEntries(Object.entries(value).map(([key, part]) => [key, filled(part, from[key])])) }
}

/**
 * Stored words for their editor: those `read`, or, where they no longer pass their checks, as they were
 * written, so that saving them never puts others in their place. Data that no editor wrote is offered
 * as it is read.
 */
export function asWritten<T>(schema: z.ZodType, stored: unknown, read: T): T {
  return editorShape(schema, stored) && !schema.safeParse(stored).success ? (filled(stored, read) as T) : read
}
