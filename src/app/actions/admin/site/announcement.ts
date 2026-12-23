'use server'

import { refused } from '@/lib/admin-result'
import { formValues } from '@/lib/form-values'
import { announcementFromForm } from '@/lib/site/settings'
import { saveDocument } from '@/server/admin/site/documents'
import type { SiteResult } from '@/server/admin/site/engine'
import { authorizeStaff } from '@/server/admin/session'
import { done, RELOAD, versionField } from './shared'

/**
 * Saves the announcement (Site, Announcement), the worked example of src/server/site/README.md:
 * a form sent as named fields (`on`, `text`, `shortText`, `link.label`, `link`, and the same after
 * `days.` for the announcement for certain days, with its first and last day) with the `version` it
 * was opened at. Managers and owners (content.edit). Publishes at once: the shop's announcement bar
 * shows it on the next page load. Problems come back by field name.
 */
export async function saveAnnouncementAction(_previous: unknown, form: FormData): Promise<SiteResult> {
  const access = await authorizeStaff('content.edit')
  if (!access.ok) return refused(access.message)
  const at = versionField.safeParse(form.get('version'))
  if (!at.success) return refused(RELOAD)
  return done(await saveDocument(access.staff, 'settings.announcement', announcementFromForm(formValues(form)), at.data, { publish: true }))
}
