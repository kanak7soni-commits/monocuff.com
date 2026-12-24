'use server'

import { refused } from '@/lib/admin-result'
import { formValues } from '@/lib/form-values'
import { errorsByField, isFormGroup, SETTINGS_FORMS } from '@/lib/site/settings-forms'
import { DOCUMENTS } from '@/lib/site/documents'
import { settingsKey } from '@/lib/site/settings'
import { STANDARD_HEADING, STANDARD_MESSAGES } from '@/lib/site/shop-status'
import { saveDocument } from '@/server/admin/site/documents'
import type { SiteResult } from '@/server/admin/site/engine'
import { withSharePicture } from '@/server/admin/site/share-picture'
import { authorizeStaff } from '@/server/admin/session'
import { done, RELOAD, versionIn } from './shared'

/**
 * Saves one of the settings screens (Settings: Store details, Contact and legal, Policies,
 * Delivery), sent as named fields (src/lib/site/settings-forms.ts: amounts in rupees, the express
 * switch as on or off, lists of PIN code prefixes) with `group` and the `version` it was opened at.
 * Each screen's own permission (src/lib/site/documents.ts): owners and managers for Policies, owners
 * for the others; the engine checks again. Publishes at once: every page, message and sum that
 * states or follows a value uses the new one from the next request. Problems come back under the
 * name of the field that shows them, and `changed` has the fields the save itself changed.
 */
export async function saveSettingsAction(_previous: unknown, form: FormData): Promise<SiteResult<{ changed?: Record<string, string> }>> {
  const group = form.get('group')
  const at = await versionIn(form)
  if (!isFormGroup(group) || !at.success) return refused(RELOAD)
  const access = await authorizeStaff(DOCUMENTS[settingsKey(group)].edit)
  if (!access.ok) return refused(access.message)
  const value = SETTINGS_FORMS[group].fromForm(formValues(form))
  return done(form, async (): Promise<SiteResult<{ changed?: Record<string, string> }>> => {
    // The picture for shared links is cut from its photograph as Store details is saved.
    const prepared = group === 'store' ? await withSharePicture(value) : { ok: true as const, value }
    if (!prepared.ok) return prepared
    const save = (value: unknown) => saveDocument(access.staff, settingsKey(group), value, at.data, { publish: true })
    let result = await save(prepared.value)
    let changed: Record<string, string> = {}
    while (group === 'status' && !result.ok) {
      const standard = standardWords({ ...(prepared.value as object), ...changed }, result.fieldErrors)
      if (!standard) break
      changed = { ...changed, ...standard }
      result = await save({ ...(prepared.value as object), ...changed })
    }
    if (!result.ok) return result.fieldErrors ? { ...result, fieldErrors: errorsByField(result.fieldErrors) } : result
    return Object.keys(changed).length ? { ...result, changed } : result
  })
}

/**
 * The heading and message that were refused and have no field on the screen, as the standard ones: neither is
 * read while the shop is open, nor the heading while it takes no orders, so they never stop the status from
 * being saved. Null when there is none left to replace.
 */
function standardWords(status: { mode?: unknown; heading?: unknown; message?: unknown }, problems: Record<string, string> = {}): Record<string, string> | null {
  if (status.mode === 'closed') return null
  const unread = { heading: STANDARD_HEADING, ...(status.mode === 'open' ? { message: STANDARD_MESSAGES.paused } : {}) }
  const words = Object.entries(unread).filter(([name, standard]) => name in problems && status[name as 'heading'] !== standard)
  return words.length ? Object.fromEntries(words) : null
}
