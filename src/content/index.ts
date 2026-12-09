/**
 * The site's written content, as typed data. Routes import from here; see ./README.md for
 * which page is served where and how blocks map to components.
 */

import type { FactValues } from '@/lib/site/facts'
import type { Side } from '@/theme/store'
import { housePages, housePagesWith } from './about'
import { helpPages, helpPagesWith } from './help'
import { journalStories } from './journal'
import { legalPages, legalPagesWith } from './legal'
import type { ContentPage, ContentSection, JournalStory } from './types'

export type * from './types'
export { creditedPhotographs, getHousePage, housePages, housePagesWith, photographLabel } from './about'
export { facts, hourLabel } from './facts'
export { getHelpPage, helpPages, helpPagesWith, sizeCharts, toHalfInch } from './help'
export { getStory, journalIndex, journalIndexWith, journalStories, journalStoriesWith } from './journal'
export { getLegalPage, legalPages, legalPagesWith } from './legal'
export { isSitePath, linksIn, parseInline, plainText, readTimeLabel } from './text'
export type { InlineRun } from './text'

/** Every help, legal and house page. */
export const contentPages: ContentPage[] = [...helpPages, ...legalPages, ...housePages]

/** Every help, legal and house page, with each fact's value from `f` (src/lib/site/facts.ts). */
export function contentPagesWith(f: FactValues): ContentPage[] {
  return [...helpPagesWith(f), ...legalPagesWith(f), ...housePagesWith(f)]
}

/** The page served at a path such as "/legal/terms" or "/gift-cards". */
export function getContentPage(href: string): ContentPage | undefined {
  return contentPages.find((p) => p.href === href)
}

/** The pages of one section (help, legal or house). */
export function pagesInSection(section: ContentSection): ContentPage[] {
  return contentPages.filter((p) => p.section === section)
}

/** Stories for the Women or Men journal: that side's own and those for both, newest first. */
export function storiesForSide(side: Side): JournalStory[] {
  return journalStories.filter((s) => s.side === side || s.side === 'both')
}
