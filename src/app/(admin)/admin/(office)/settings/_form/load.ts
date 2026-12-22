import 'server-only'

import { DOCUMENTS } from '@/lib/site/documents'
import { settingsKey, type SettingsGroup } from '@/lib/site/settings'
import { historyRows, type HistoryRow } from '@/lib/site/versions'
import { can, settingsReadOnlyLine } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { documentHistory, readDocument, type EditableDocument } from '@/server/admin/site/documents'
import { whereSettingsStated, type StatedIn } from '@/server/admin/site/settings'

/*
 * What a Settings screen reads at request time (inside Suspense), checked for the staff member:
 * the settings document, its versions, the state line, whether this person may change it (the
 * screen's own permission: owners and managers for Shop status and Policies, owners for the others), and, when
 * asked, where each value is stated in the site's stored words.
 */

export interface SettingsScreen<G extends SettingsGroup> {
  document: EditableDocument<`settings.${G}`>
  history: HistoryRow[]
  state: string
  readOnly: string | null
  stated: Record<string, StatedIn>
  /** Whether this person may add photographs to the library (Site, Photographs). */
  canUpload: boolean
}

export async function loadSettingsScreen<G extends SettingsGroup>(group: G, path: string, statedPaths: readonly string[] = []): Promise<SettingsScreen<G>> {
  const staff = await requireStaff('content.view', path)
  const key = settingsKey(group)
  const [document, history, stated] = await Promise.all([readDocument(key), documentHistory(key), statedPaths.length ? whereSettingsStated(group, statedPaths) : {}])
  const permission = DOCUMENTS[key].edit
  const canEdit = can(staff.role, permission)
  return {
    document: document as EditableDocument<`settings.${G}`>,
    history: historyRows(history, document.info.version),
    state: canEdit ? 'Changes appear in the shop as soon as you save.' : 'These are the current settings.',
    readOnly: canEdit ? null : settingsReadOnlyLine(permission),
    stated,
    canUpload: can(staff.role, 'content.edit'),
  }
}
