/**
 * The site's written content, as typed data. Routes import from here; see ./README.md for
 * which page is served where and how blocks map to components.
 */

import type { Side } from '@/theme/store'
import { housePages } from './about'
import { helpPages } from './help'
import { journalStories } from './journal'
import { legalPages } from './legal'
import type { ContentPage, ContentSection, JournalStory } from './types'

export type * from './types'
export { creditedPhotographs, getHousePage, housePages, photographLabel } from './about'
export { facts, hourLabel } from './facts'
export { getHelpPage, helpPages, sizeCharts, toHalfInch } from './help'
export { getStory, journalIndex, journalStories } from './journal'
export { getLegalPage, legalPages } from './legal'
export { isSitePath, linksIn, parseInline, plainText, readTimeLabel } from './text'
export type { InlineRun } from './text'

/** Every help, legal and house page. */
export const contentPages: ContentPage[] = [...helpPages, ...legalPages, ...housePages]

/** The page served at a path such as "/legal/terms" or "/gift-cards". */
export function getContentPage(href: string): ContentPage | undefined {
  return contentPages.find((p) => p.href === href)
}

/** The pages of one section, in the order they are listed in the footer. */
export function pagesInSection(section: ContentSection): ContentPage[] {
  return contentPages.filter((p) => p.section === section)
}

/** Stories for the Women or Men journal: that side's own and those for both, newest first. */
export function storiesForSide(side: Side): JournalStory[] {
  return journalStories.filter((s) => s.side === side || s.side === 'both')
}
