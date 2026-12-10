import type { CollectionsDocument } from '@/lib/site/content'
import type { CopyIssue } from '@/lib/site/copy-checks'
import type { OfficeCollection } from '@/server/admin/site/home-editors'

/*
 * Names for the collection words' parts as staff read them, for the problems a collection's editor
 * cannot show beside a field of its own: the collection words are one document, so a problem in
 * another collection (a piece of its look row taken off the shop) also stops this one being saved,
 * and is listed with where to change it.
 */

/** "Linen shirts": the shop sells men only, so a collection is named alone (one stored for women, never shown, says so). */
export function collectionLabel(collection: Pick<OfficeCollection, 'name' | 'side'>): string {
  return collection.side === 'men' ? collection.name : `${collection.name} (not on the shop)`
}

function labelForKey(key: string, collections: readonly OfficeCollection[]): string {
  const found = collections.find((c) => c.key === key)
  return found ? collectionLabel(found) : key
}

const LOOK_ROW_LABELS: Record<string, string> = {
  eyebrow: 'Small line above the title',
  title: 'The look row’s title',
  caption: 'Caption',
  'image.src': 'Photograph',
  'image.alt': 'Description of the photograph',
}

/**
 * What a collection's editor calls a field in its notes and problems ("Words beside the heading",
 * "Caption"), by the field's path in the collection words ("introductions.women/coats-jackets",
 * "lookRows.0.caption"); a label already written for staff (problemsElsewhere) is kept as it is.
 */
export function collectionFieldLabel(path: string): string {
  if (path.startsWith('introductions.')) return 'Words beside the heading'
  const row = /^lookRows\.\d+\.(.+)$/.exec(path)
  if (row) return row[1]!.startsWith('productSlugs') ? 'The pieces' : (LOOK_ROW_LABELS[row[1]!] ?? 'Shop the look')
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
