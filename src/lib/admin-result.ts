/**
 * What every office Server Action returns (src/app/actions/admin/*), and what the office's forms
 * and ConfirmDialog read: `{ ok: true, message? }` (the message is shown as a confirmation) or
 * `{ ok: false, message, fieldErrors? }` (the message is announced; each field error sits beside
 * its field, keyed by the field's `name`). Pure types and helpers, safe anywhere.
 */

import type { z } from 'zod'

/** With `conflict`, what the form was opened with has changed since: it shows ConflictNotice (src/ui/admin/DraftBar), with who and when, and nothing is saved over that change. */
export type AdminFailure = { ok: false; message: string; fieldErrors?: Record<string, string>; conflict?: true }
export type AdminSuccess<Extra extends object = object> = { ok: true; message?: string } & Extra
export type AdminResult<Extra extends object = object> = AdminSuccess<Extra> | AdminFailure

/**
 * A refusal for input that failed its zod schema: the first problem with each field, by name.
 *
 *   const parsed = schema.safeParse(Object.fromEntries(form))
 *   if (!parsed.success) return invalid(parsed.error)
 */
export function invalid(error: z.ZodError, message = 'Please check the details.'): AdminFailure {
  const fieldErrors: Record<string, string> = {}
  for (const issue of error.issues) {
    const key = issue.path.map(String).join('.') || 'form'
    fieldErrors[key] ??= issue.message
  }
  return { ok: false, message, fieldErrors }
}

/** Said when no answer came back. The form may have arrived all the same: sent again, it is not done twice (src/server/once.ts). */
export const NO_ANSWER = 'The connection was lost before your changes were confirmed. Please check your connection and try again.'

/** Said when the server no longer knows what a button asks for: the page was opened before a deployment that changed it, and only a new one helps. */
export const OLD_PAGE: AdminFailure = { ok: false, conflict: true, message: 'The office was updated after you opened this page. Please reload the page and try again.' }

/** A refusal with one sentence, for problems that are not about one field. */
export function refused(message: string): AdminFailure {
  return { ok: false, message }
}

/**
 * What a form says besides its fields' own errors: the refusal's message and the problems no field of
 * the form shows, each once, and never one already written beside a field. Null when the fields say it all.
 */
export function refusalSummary(result: AdminFailure, fieldNames: readonly string[]): string | null {
  const problems = Object.entries(result.fieldErrors ?? {})
  const beside = new Set(problems.filter(([name]) => fieldNames.includes(name)).map(([, message]) => message))
  const others = problems.filter(([name]) => !fieldNames.includes(name)).map(([, message]) => message)
  return [...new Set([result.message, ...others])].filter((message) => !beside.has(message)).join(' ') || null
}

/** What became of one product when several were changed together. */
export interface ProductOutcome {
  slug: string
  name: string
  ok: boolean
  message: string
  /** It was so already ("already in New in"), and was left as it is. */
  already?: boolean
  /** Refused, as someone else has changed since what the page showed of it. */
  conflict?: true
}

/** The outcome in a sentence that names its product ("The Oxford Shirt", or "the Oxford Shirt" inside it). */
export function outcomeLine({ name, message }: Pick<ProductOutcome, 'name' | 'message'>): string {
  return message.toLowerCase().includes(name.toLowerCase()) ? message : `${name}: ${message}`
}
