'use server'

import { refused } from '@/lib/admin-result'
import { errorsByField, isFormGroup, SETTINGS_FORMS } from '@/lib/site/settings-forms'
import { DOCUMENTS } from '@/lib/site/documents'
import { settingsKey } from '@/lib/site/settings'
import { saveDocument } from '@/server/admin/site/documents'
import type { SiteResult } from '@/server/admin/site/engine'
import { withSharePicture } from '@/server/admin/site/share-picture'
import { authorizeStaff } from '@/server/admin/session'
import { done, RELOAD, versionField } from './shared'

/**
 * Saves one of the settings screens (Settings: Store details, Contact and legal, Policies,
 * Delivery), sent as named fields (src/lib/site/settings-forms.ts: amounts in rupees, the express
 * switch as on or off, lists of PIN code prefixes) with `group` and the `version` it was opened at.
 * Each screen's own permission (src/lib/site/documents.ts): owners and managers for Policies, owners
 * for the others; the engine checks again. Publishes at once: every page, message and sum that
 * states or follows a value uses the new one from the next request. Problems come back under the
 * name of the field that shows them.
 */
export async function saveSettingsAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const group = form.get('group')
  const at = versionField.safeParse(form.get('version'))
  if (!isFormGroup(group) || !at.success) return refused(RELOAD)
  const access = await authorizeStaff(DOCUMENTS[settingsKey(group)].edit)
  if (!access.ok) return refused(access.message)
  const value = SETTINGS_FORMS[group].fromForm(Object.fromEntries(form))
  // The picture for shared links is cut from its photograph as Store details is saved.
  const prepared = group === 'store' ? await withSharePicture(value) : { ok: true as const, value }
  if (!prepared.ok) return prepared
  const result = await saveDocument(access.staff, settingsKey(group), prepared.value, at.data, { publish: true })
  if (!result.ok && result.fieldErrors) return done({ ...result, fieldErrors: errorsByField(result.fieldErrors) })
  return done(result)
}
