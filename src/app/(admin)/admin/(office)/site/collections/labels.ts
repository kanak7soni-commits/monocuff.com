import type { CollectionsDocument } from '@/lib/site/content'
import type { CopyIssue } from '@/lib/site/copy-checks'
import type { OfficeCollection } from '@/server/admin/site/home-editors'

/*
 * Names for the collection words' parts as staff read them, for the problems a collection's editor
 * cannot show beside a field of its own: the collection words are one document, so a problem in
 * another collection (a piece of its look row taken off the shop) also stops this one being saved,
 * and is listed with where to change it.
 */

/** "Coats & jackets (Women)". */
export function collectionLabel(collection: Pick<OfficeCollection, 'name' | 'side'>): string {
  return `${collection.name} (${collection.side === 'men' ? 'Men' : 'Women'})`
}

function labelForKey(key: string, collections: readonly OfficeCollection[]): string {
  const found = collections.find((c) => c.key === key)
  return found ? collectionLabel(found) : key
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
    if (path === `introductions.${collection.key}`) continue
    if (rowIndex >= 0 && (path === `lookRows.${rowIndex}` || path.startsWith(`lookRows.${rowIndex}.`))) continue
    if (path.startsWith('introductions.')) {
      issues.push({ path: `The introduction of ${labelForKey(path.slice('introductions.'.length), collections)}`, message })
    } else if (path.startsWith('lookRows.')) {
      const row = value.lookRows[Number(path.split('.')[1])]
      issues.push({ path: row ? `The shop-the-look row of ${labelForKey(`${row.side}/${row.slug}`, collections)}` : 'A shop-the-look row', message })
    } else if (path.startsWith('fittingsTile') || path.startsWith('empty') || path.startsWith('fittingsTileHiddenIn')) {
      issues.push({ path: 'The fittings tile and empty collections', message })
    } else if (path !== 'form') {
      issues.push({ path: 'The collection words', message })
    }
  }
  return issues
}
