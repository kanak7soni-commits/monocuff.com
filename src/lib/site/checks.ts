/**
 * Everything checked before a site document, page or story is saved, in one place, so the editor
 * (as staff type) and the server (before it writes) give the same answer:
 *
 * 1. its schema (lengths, counts, required fields; ./settings.ts, ./content.ts, ./size-charts.ts);
 * 2. facts: a name that is not a fact, or a fact where facts cannot be used, in any of its words;
 * 3. the copy checks (./copy-checks.ts): problems that block saving, notes that do not.
 *
 * Problems come back by the form field's name ("link.href", "blocks.3.text"), the way
 * `invalid()` (src/lib/admin-result.ts) and the office's forms expect them. Pure.
 */

import type { z } from 'zod'
import { checkCopy, type CopyContext, type CopyField, type CopyIssue } from './copy-checks'
import { factsIn, isFactName, strayBraces } from './facts'
import { hiddenIn } from './while-shown'

/** Every string in a value (objects and arrays, however deep) with its path ("footer.columns.0.title"). */
export function stringsIn(value: unknown, path = ''): { path: string; text: string }[] {
  if (typeof value === 'string') return [{ path, text: value }]
  if (Array.isArray(value)) return value.flatMap((item, index) => stringsIn(item, path ? `${path}.${index}` : String(index)))
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, item]) => stringsIn(item, path ? `${path}.${key}` : key))
  }
  return []
}

/**
 * Where a document's words may hold facts: everywhere, nowhere, or only at the paths listed. A function:
 * they hold details of the document's own in the same braces (the shop's messages), and it gives their
 * problems by path.
 */
export type FactsAllowed = boolean | readonly string[] | DetailCheck
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each document checks its own value type
export type DetailCheck = (value: any) => Record<string, string>

/** Facts that do not exist anywhere in the value but in what it hides, or any fact where facts cannot be used. */
export function factProblems(value: unknown, { allowed }: { allowed: FactsAllowed }): CopyIssue[] {
  if (typeof allowed === 'function') return Object.entries(allowed(value)).map(([path, message]) => ({ path, message }))
  const problems: CopyIssue[] = []
  const mayHoldFacts = (path: string) => (typeof allowed === 'boolean' ? allowed : allowed.some((at) => path === at || path.startsWith(`${at}.`)))
  const hidden = hiddenIn(value)
  for (const { path, text } of stringsIn(value)) {
    if (hidden(path)) continue
    const names = factsIn(text)
    if (names.length && !mayHoldFacts(path)) {
      problems.push({ path, message: 'Details from Settings cannot be inserted in this field. Enter the text itself.' })
      continue
    }
    const unknown = names.filter((name) => !isFactName(name))
    if (unknown.length) {
      problems.push({
        path,
        message: `${unknown.map((name) => `“${name}”`).join(' and ')} ${unknown.length === 1 ? 'is' : 'are'} not recognised. To add a detail such as the return window, use Insert from Settings.`,
      })
    } else if (strayBraces(text)) {
      problems.push({ path, message: 'Remove the curly brackets, or use Insert from Settings.' })
    }
  }
  return problems
}

export interface CheckOptions<Value> {
  /** Which words are which, for the copy checks. */
  copy?: (value: Value) => CopyField[]
  /** Whether facts may be used in its words, or the paths where they may. */
  factsAllowed: FactsAllowed
  /** The facts' values, and the site's addresses and products to check links against. */
  context: CopyContext
}

export type CheckResult<Value> =
  | { ok: true; value: Value; notes: CopyIssue[] }
  | { ok: false; problems: Record<string, string>; notes: CopyIssue[] }

/** The schema's first problem for each field, by its name. */
export function schemaProblems(error: z.ZodError): Record<string, string> {
  const problems: Record<string, string> = {}
  for (const issue of error.issues) problems[issue.path.map(String).join('.') || 'form'] ??= issue.message
  return problems
}

/** Checks a value before it is saved: the schema, the facts, then the copy checks. */
export function checkValue<Schema extends z.ZodType>(schema: Schema, input: unknown, options: CheckOptions<z.output<Schema>>): CheckResult<z.output<Schema>> {
  const parsed = schema.safeParse(input)
  if (!parsed.success) return { ok: false, problems: schemaProblems(parsed.error), notes: [] }
  const value = parsed.data
  const problems: Record<string, string> = {}
  for (const p of factProblems(value, { allowed: options.factsAllowed })) problems[p.path] ??= p.message
  const report = options.copy ? checkCopy(options.copy(value), options.context) : { problems: [], notes: [] }
  for (const p of report.problems) problems[p.path] ??= p.message
  if (Object.keys(problems).length) return { ok: false, problems, notes: report.notes }
  return { ok: true, value, notes: report.notes }
}
