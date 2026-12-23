/**
 * The words of all the collections are one document with one draft, and each of its screens edits a
 * part of it: one collection's words, or what every collection shares (the filters and the messages
 * of an empty one). These are the parts, to compare them (which collections a draft changes) and to
 * put one into the document as it is now (words kept in the browser). Pure.
 */

import { collectionKey, showsSoldOutLast } from '@/content/collections'
import type { CollectionsDocument } from './content'
import type { DocumentPart } from './kept-words'

type LookRow = CollectionsDocument['lookRows'][number]
type OfCollection<K extends 'introductions' | 'search' | 'pictures' | 'sorts'> = NonNullable<CollectionsDocument[K]>[string]

/** What is stored for one collection; a part it has nothing in is left out. */
export interface CollectionWordsPart {
  introduction?: OfCollection<'introductions'>
  search?: OfCollection<'search'>
  picture?: OfCollection<'pictures'>
  sort?: OfCollection<'sorts'>
  look?: LookRow
}

/** The values kept by collection, with this one's own in place, or taken out. */
function withOwn<V>(all: Record<string, V> | undefined, key: string, own: V | undefined): Record<string, V> | undefined {
  if (own !== undefined) return { ...all, [key]: own }
  return all && Object.fromEntries(Object.entries(all).filter(([at]) => at !== key))
}

const isFor = (key: string) => (row: LookRow) => collectionKey(row.side, row.slug) === key

function withRow(rows: LookRow[], key: string, own: LookRow | undefined): LookRow[] {
  if (own === undefined) return rows.filter((row) => !isFor(key)(row))
  return rows.some(isFor(key)) ? rows.map((row) => (isFor(key)(row) ? own : row)) : [...rows, own]
}

/** One collection's words, by its key ("men/oxford-shirts"). */
export function collectionPart(key: string): DocumentPart<CollectionsDocument, CollectionWordsPart> {
  return {
    of: (value) => ({
      introduction: value.introductions[key],
      search: value.search?.[key],
      picture: value.pictures?.[key],
      sort: value.sorts?.[key],
      look: value.lookRows.find(isFor(key)),
    }),
    into: (value, part) => ({
      ...value,
      introductions: withOwn(value.introductions, key, part.introduction) ?? {},
      search: withOwn(value.search, key, part.search),
      pictures: withOwn(value.pictures, key, part.picture),
      sorts: withOwn(value.sorts, key, part.sort),
      lookRows: withRow(value.lookRows, key, part.look),
    }),
  }
}

/** What every collection shares: the filters left out, where sold-out items stand (missing from words kept before it was a choice) and what an empty collection says. */
export const SHARED_PART: DocumentPart<CollectionsDocument, { filtersLeftOut: NonNullable<CollectionsDocument['filtersLeftOut']>; soldOutLast?: boolean; empty: CollectionsDocument['empty'] }> = {
  of: (value) => ({ filtersLeftOut: value.filtersLeftOut ?? [], soldOutLast: showsSoldOutLast(value), empty: value.empty }),
  into: (value, part) => ({
    ...value,
    filtersLeftOut: part.filtersLeftOut.length ? part.filtersLeftOut : undefined,
    soldOutLast: (part.soldOutLast ?? value.soldOutLast) === false ? false : undefined,
    empty: part.empty ?? value.empty,
  }),
}
