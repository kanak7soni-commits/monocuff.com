import 'server-only'

import { DOCUMENTS } from '@/lib/site/documents'
import { settingsKey, type SettingsGroup } from '@/lib/site/settings'
import { historyRows, type HistoryRow } from '@/lib/site/versions'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { documentHistory, readDocument, type EditableDocument } from '@/server/admin/site/documents'
import { whereSettingsStated, type StatedIn } from '@/server/admin/site/settings'

/*
 * What a Settings screen reads at request time (inside Suspense), checked for the staff member:
 * the settings document, its versions, the state line, whether this person may change it (the
 * screen's own permission: owners and managers for Policies, owners for the others), and, when
 * asked, where each value is stated in the site's stored words.
 */

export interface SettingsScreen<G extends SettingsGroup> {
  document: EditableDocument<`settings.${G}`>
  history: HistoryRow[]
  state: string
  readOnly: string | null
  stated: Record<string, StatedIn>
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
    state: canEdit ? 'What you see here is on the shop. Saving puts your changes there at once.' : 'What you see here is on the shop.',
    readOnly: canEdit ? null : `You can see these settings but not change them. Only ${permission === 'settings.edit' ? 'owners' : 'managers and owners'} can.`,
    stated,
  }
}
