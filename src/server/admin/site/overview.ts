import 'server-only'

import { and, desc, eq, inArray, like, or, type SQL } from 'drizzle-orm'
import { ADMIN_SECTIONS, type AdminSection, type AdminSectionKey } from '../permissions'
import { db } from '../../db/client'
import { staff, staffActions, type AuditEntity } from '../../db/schema'

/*
 * When each Site and Settings screen (and Categories, Fabrics, Size guide, Newsletter) last changed
 * the shop, and who changed it: "Last changed today at 3:40 pm by Priya Nair." on the screen's
 * header and on the Site and Settings overviews. Read from the audit log (staff_actions), so every
 * change made through the engine (documents, pages, stories, photographs) counts at once, as do the
 * catalogue lists' own entries (a category renamed, a subscriber removed) under the entity named here.
 */

/** What a screen's changes are recorded as in the audit log: an entity, and the ids within it (all when left out), or a step taken on other screens, by its name ("address_changed"). */
type Source = { entity: AuditEntity; ids?: readonly string[] } | { step: string }

/** The audit entries that count as a change made on each screen. */
export const SECTION_SOURCES: Partial<Record<AdminSectionKey, readonly Source[]>> = {
  discounts: [{ entity: 'discount' }],
  reviews: [{ entity: 'review' }],
  newsletter: [{ entity: 'subscriber' }],
  categories: [{ entity: 'category' }, { entity: 'collection' }],
  fabrics: [{ entity: 'fabric' }],
  'size-guide': [{ entity: 'document', ids: ['size-charts'] }],
  // home.bands: Why choose us and Services, before the home page held them.
  'site-home': [{ entity: 'document', ids: ['home.men', 'home.bands'] }],
  'site-collections': [{ entity: 'document', ids: ['collections'] }, { entity: 'collection' }],
  'site-pages': [{ entity: 'page' }],
  'site-fabrics': [{ entity: 'document', ids: ['fabrics.index'] }],
  'site-journal': [{ entity: 'story' }, { entity: 'document', ids: ['journal.index'] }],
  'site-menus': [{ entity: 'document', ids: ['settings.menus'] }],
  'site-announcement': [{ entity: 'document', ids: ['settings.announcement'] }],
  'site-wording': [{ entity: 'document', ids: ['settings.words'] }],
  'site-photographs': [{ entity: 'media' }],
  // An address changed on any screen adds its old one to the list.
  'site-addresses': [{ entity: 'address' }, { step: 'address_changed' }],
  'settings-status': [{ entity: 'document', ids: ['settings.status'] }],
  'settings-store': [{ entity: 'document', ids: ['settings.store'] }],
  'settings-contact': [{ entity: 'document', ids: ['settings.contact'] }],
  'settings-policies': [{ entity: 'document', ids: ['settings.policies'] }],
  'settings-delivery': [{ entity: 'document', ids: ['settings.delivery'] }],
  'settings-appearance': [{ entity: 'document', ids: ['settings.appearance'] }],
  'settings-notices': [{ entity: 'site', ids: ['notices'] }],
}

export interface LastChange {
  at: Date
  /** The staff member's name. */
  by: string
  /** The audit action ("document.saved"). */
  action: string
}

function condition(source: Source): SQL | undefined {
  if ('step' in source) return like(staffActions.action, `%.${source.step.replaceAll('_', '\\_')}`)
  return source.ids ? and(eq(staffActions.entity, source.entity), inArray(staffActions.entityId, [...source.ids])) : eq(staffActions.entity, source.entity)
}

/** The latest change made on one screen, or null when nothing has been changed there in the office. */
export async function lastChange(section: AdminSectionKey): Promise<LastChange | null> {
  const sources = SECTION_SOURCES[section]
  if (!sources?.length) return null
  const [row] = await db
    .select({ at: staffActions.createdAt, by: staff.name, action: staffActions.action })
    .from(staffActions)
    .innerJoin(staff, eq(staff.id, staffActions.staffId))
    .where(or(...sources.map(condition)))
    .orderBy(desc(staffActions.createdAt), desc(staffActions.id))
    .limit(1)
  return row ?? null
}

/** The latest change on each of several screens (the Site and Settings overviews). */
export async function lastChanges(sections: readonly AdminSection[]): Promise<Partial<Record<AdminSectionKey, LastChange>>> {
  const found = await Promise.all(sections.map(async (s) => [s.key, await lastChange(s.key)] as const))
  return Object.fromEntries(found.filter(([, change]) => change)) as Partial<Record<AdminSectionKey, LastChange>>
}

/** A section by its key (its label, description, address and where to see it on the shop). */
export function sectionByKey(key: AdminSectionKey): AdminSection {
  return ADMIN_SECTIONS.find((s) => s.key === key)!
}
