/**
 * Changes the shop makes by itself to words the office has saved: a link that follows a page to its
 * new address, a link renamed with its category. Nobody reads the result before it is in the shop, so
 * no text is taken past its checks: one without room for a longer name or address stays as it was, and
 * every other text changes. Pure (tests/unit/within-checks.test.ts).
 */

import type { z } from 'zod'

/**
 * A change made text by text: it asks `stays` about each text it would change, by its path
 * ("blocks.3.text"), and leaves the ones that stay. A value with nothing to change is answered as it is.
 */
export type TextChange = (value: unknown, stays: (path: string) => boolean) => unknown

const problemsOf = (schema: z.ZodType, value: unknown): string[] => schema.safeParse(value).error?.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`) ?? []

/** The value changed, and whether a text in it stayed as it was. */
export function changedWithinChecks(schema: z.ZodType, value: unknown, change: TextChange): { value: unknown; stayed: boolean } {
  const whole = change(value, () => false)
  if (whole === value) return { value, stayed: false }
  const texts: string[] = []
  const none = change(value, (path) => {
    texts.push(path)
    return true
  })
  // What an unfinished draft fails already is its editor's to put right, and holds nothing back.
  const before = new Set(problemsOf(schema, none))
  const fails = (next: unknown) => problemsOf(schema, next).some((problem) => !before.has(problem))
  if (!fails(whole)) return { value: whole, stayed: false }
  const staying = new Set(texts.filter((path) => fails(change(value, (other) => other !== path))))
  const next = change(value, (path) => staying.has(path))
  return { value: fails(next) ? none : next, stayed: true }
}

/** Whether words that pass their checks still pass them after a change; those of an unfinished draft may fail as they did. */
export function keepsPassing(schema: z.ZodType, value: unknown, next: unknown): boolean {
  return schema.safeParse(next).success || !schema.safeParse(value).success
}
