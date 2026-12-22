import { FACET_TITLE, type FilterKey } from '@/lib/listing'
import type { CollectionsDocument } from '@/lib/site/content'
import type { CopyIssue } from '@/lib/site/copy-checks'
import type { OfficeCollection } from '@/server/admin/site/home-editors'

/*
 * Names for the collection words' parts as staff read them, for the problems a collection's editor
 * cannot show beside a field of its own: the collection words are one document, so a problem in
 * another collection (a product of its Shop the look section taken off the shop) also stops this one being saved,
 * and is listed with where to change it.
 */

/** "Linen shirts": the shop sells men only, so a collection is named alone (one stored for women, never shown, says so). */
export function collectionLabel(collection: Pick<OfficeCollection, 'name' | 'side'>): string {
  return collection.side === 'men' ? collection.name : `${collection.name} (hidden)`
}

/** Said beside words kept in the browser: the collections share one draft, so any of them may have been saved since. */
export const COLLECTIONS_SAVED_AGAIN = 'The collections have been saved again since, so check your changes before you save.'

function labelForKey(key: string, collections: readonly OfficeCollection[]): string {
  const found = collections.find((c) => c.key === key)
  return found ? collectionLabel(found) : key
}

const LOOK_ROW_LABELS: Record<string, string> = {
  eyebrow: 'Label above the title',
  title: 'Title',
  caption: 'Caption',
  'image.src': 'Photograph',
  'image.alt': 'Description of the photograph',
}

/** The filters, as the owner turns each on and off. */
export const FILTER_NAMES: Record<FilterKey, string> = { ...FACET_TITLE, sale: 'Sale' }

/** The parts of the collection words kept by collection, as "search.men/oxford-shirts.title". */
const PART_LABELS: Record<string, string> = { introductions: 'Introduction', search: 'Search results', pictures: 'Picture', sorts: 'Default sort order' }

/** The part and the collection's key a path belongs to, or null for a look row or the shared words. */
export function partAt(path: string): { part: string; key: string } | null {
  const [, part, key] = /^(introductions|search|pictures|sorts)\.([^.]+)/.exec(path) ?? []
  return part && key ? { part: PART_LABELS[part]!, key } : null
}

/**
 * What a collection's editor calls a field in its notes and problems ("Introduction",
 * "Caption"), by the field's path in the collection words ("introductions.men/oxford-shirts",
 * "lookRows.0.caption"); a label already written for staff (problemsElsewhere) is kept as it is.
 */
export function collectionFieldLabel(path: string): string {
  if (/^search\..+\.title$/.test(path)) return 'Title for search engines'
  if (/^search\..+\.description$/.test(path)) return 'Description for search engines'
  const own = partAt(path)
  if (own) return own.part
  const row = /^lookRows\.\d+\.(.+)$/.exec(path)
  if (row) return row[1]!.startsWith('productSlugs') ? 'Products' : (LOOK_ROW_LABELS[row[1]!] ?? 'Shop the look')
  if (/^lookRows\.\d+$/.test(path)) return 'Shop the look'
  return path
}

/** The problems that belong to other parts of the collection words, each named. */
export function problemsElsewhere(
  errors: Readonly<Record<string, string>>,
  collection: OfficeCollection,
  rowIndex: number,
  collections: readonly OfficeCollection[],
  value: CollectionsDocument,
): CopyIssue[] {
  const issues: CopyIssue[] = []
  for (const [path, message] of Object.entries(errors)) {
    const own = partAt(path)
    if (own?.key === collection.key) continue
    if (rowIndex >= 0 && (path === `lookRows.${rowIndex}` || path.startsWith(`lookRows.${rowIndex}.`))) continue
    if (own) {
      issues.push({ path: `${own.part}: ${labelForKey(own.key, collections)}`, message })
    } else if (path.startsWith('lookRows.')) {
      const row = value.lookRows[Number(path.split('.')[1])]
      issues.push({ path: row ? `Shop the look: ${labelForKey(`${row.side}/${row.slug}`, collections)}` : 'Shop the look', message })
    } else if (path.startsWith('empty') || path.startsWith('filtersLeftOut')) {
      issues.push({ path: 'Filters and empty collections', message })
    } else if (path !== 'form') {
      issues.push({ path: 'Collections', message })
    }
  }
  return issues
}
