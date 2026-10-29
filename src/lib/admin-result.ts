/**
 * What every office Server Action returns (src/app/actions/admin/*), and what the office's forms
 * and ConfirmDialog read: `{ ok: true, message? }` (the message is shown as a confirmation) or
 * `{ ok: false, message, fieldErrors? }` (the message is announced; each field error sits beside
 * its field, keyed by the field's `name`). Pure types and helpers, safe anywhere.
 */

import type { z } from 'zod'

export type AdminFailure = { ok: false; message: string; fieldErrors?: Record<string, string> }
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

/** A refusal with one sentence, for problems that are not about one field. */
export function refused(message: string): AdminFailure {
  return { ok: false, message }
}
