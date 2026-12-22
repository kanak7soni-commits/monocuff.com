/**
 * What the shop shows in place of what a stored home page does not say, as the document would say it:
 * for a page stored before a field was editable. The office's editor opens and restores with it, so
 * saving keeps the page as it is; the schema (./content.ts) uses it to read Services as first stored.
 * Pure (tests/unit/site-chome.test.ts).
 */

import { MAKING_BAND, servicesWith } from '@/content/campaign'
import type { HomeDocument, HomeServicesBand } from './content'
import { tokenFacts } from './facts'
import { defaultHomeTitle, homeSections, JOURNAL_BAND_SIZE, NEW_IN_SHOWN } from './home'

/** Services as first stored: a delivery and a returns row, each opening its help page, and the size assistance words. */
interface EarlierServices {
  title: string
  sentence: string
  whatsappLink: string
  delivery: { name: string; text: string }
  returns?: { name: string; text: string }
}

/**
 * Services as a list of rows, from a value stored while it had fixed ones (the returns row, not
 * editable at first, then says the starting words); any other value as it is. The rows Stitchford
 * does not offer (STITCHFORD.md §8: fittings, alterations, repairs) are dropped.
 */
export function servicesAsRows(value: unknown): unknown {
  if (!value || typeof value !== 'object' || !('delivery' in value)) return value
  const { title, sentence, whatsappLink, delivery, returns } = value as EarlierServices
  const starting = servicesWith(tokenFacts).rows[1]!
  return {
    title,
    rows: [
      { ...delivery, href: '/help/delivery' },
      { ...(returns ?? { name: starting.name, text: starting.text }), href: '/help/returns' },
    ],
    assistance: { shown: true, text: sentence, whatsappLink },
  }
}

/**
 * A home page with every field its editor changes. A draft is as it was stored, never read through the
 * schema (readDocument in src/server/admin/site/documents.ts), so Services kept as fixed rows become a
 * list here too.
 */
export function homeWithDefaults(value: HomeDocument): HomeDocument {
  return {
    ...value,
    title: value.title ?? defaultHomeTitle(),
    label: value.label ?? tokenFacts.season,
    newIn: { shown: value.newIn?.shown ?? true, picks: value.newIn?.picks ?? [], count: value.newIn?.count ?? NEW_IN_SHOWN },
    sections: homeSections(value.sections),
    categoryFeature: { ...value.categoryFeature, show: value.categoryFeature.show ?? 'product' },
    categoryList: value.categoryList ?? { counts: true, leftOut: [] },
    making: value.making ?? structuredClone(MAKING_BAND),
    services: value.services ? (servicesAsRows(value.services) as HomeServicesBand) : servicesWith(tokenFacts),
    journalCount: value.journalCount ?? JOURNAL_BAND_SIZE,
  }
}
