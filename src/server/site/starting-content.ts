/**
 * The starting content: every document, written page and journal story a fresh database is loaded
 * with, built from src/theme and src/content. The words are built with **token facts**, so what is
 * stored says {{returnDays}} where the page says 30, and a policy changed in the office changes every
 * page that states it (src/lib/site/facts.ts). The same values are the shop's fallback for a
 * document with no stored value, or one that fails its schema.
 *
 * No 'server-only' and no Next.js: scripts/seed.ts and scripts/setup-db.ts load it through
 * ./load.ts. tests/unit/site-cfound.test.ts proves that the stored content, with its facts filled
 * in from the starting settings, is exactly today's content.
 */

import { campaigns, makingBandWith, servicesWith } from '@/content/campaign'
import { collectionWordsWith } from '@/content/collections'
import { contentPagesWith } from '@/content'
import { fabricsIndex } from '@/content/fabrics'
import { buildJournalStories, journalIndexWith } from '@/content/journal'
import { sizeCharts } from '@/content/size-charts'
import type { ContentSection } from '@/content/types'
import { isFixedPage, pageDocumentOf, storyDocumentOf, type PageDocument, type StoryDocument } from '@/lib/site/content'
import { DOCUMENT_KEYS, type DocumentKey, type DocumentValue } from '@/lib/site/documents'
import { startingFacts, tokenFacts } from '@/lib/site/facts'
import { NAMED_COLOURS, SETTINGS_GROUPS, type AppearanceSettings, type MenusSettings, type SettingsGroup, type SiteSettings } from '@/lib/site/settings'
import { startingSettings } from '@/lib/site/starting-settings'
import { store } from '@/theme/store'

/** A deep copy, so nothing stored or returned shares objects with the content modules. */
const copy = <T>(value: T): T => structuredClone(value) as T

/**
 * Menus hold the WhatsApp link and "About Stitchford", which follow the telephone and the name: stored
 * as the facts {{whatsappHref}} and {{name}}, so they keep following them.
 */
function menusWithFacts(menus: MenusSettings): MenusSettings {
  const name = new RegExp(`\\b${store.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g')
  const walk = (value: unknown, key?: string): unknown => {
    if (typeof value === 'string') {
      if (key === 'href' && value === startingFacts.whatsappHref) return tokenFacts.whatsappHref
      if (key === 'label' || key === 'title') return value.replace(name, tokenFacts.name)
      return value
    }
    if (Array.isArray(value)) return value.map((item) => walk(item))
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, k)]))
    return value
  }
  return walk(menus) as MenusSettings
}

/** The starting value of each settings group (appearance: the colours as tokens.css, see ./load.ts). */
export function startingSettingsGroup<G extends SettingsGroup>(group: G): SiteSettings[G] {
  if (group === 'menus') return menusWithFacts(copy(startingSettings.menus)) as SiteSettings[G]
  return copy(startingSettings[group])
}

/** Every settings group's starting value, as getSettings() falls back to. */
export function startingSiteSettings(): SiteSettings {
  return Object.fromEntries(SETTINGS_GROUPS.map((group) => [group, startingSettingsGroup(group)])) as SiteSettings
}

/** A document's starting value (stored with facts). */
export function startingDocument<K extends DocumentKey>(key: K): DocumentValue<K> {
  const value = ((): unknown => {
    if (key.startsWith('settings.')) return startingSettingsGroup(key.slice('settings.'.length) as SettingsGroup)
    switch (key) {
      case 'home.women':
      case 'home.men':
        return { ...campaigns[key === 'home.women' ? 'women' : 'men'], making: makingBandWith(tokenFacts), services: servicesWith(tokenFacts), journal: [] }
      case 'collections':
        return collectionWordsWith(tokenFacts)
      case 'journal.index':
        return journalIndexWith(tokenFacts)
      case 'fabrics.index':
        return fabricsIndex
      case 'size-charts':
        return copy(sizeCharts)
      // Nothing changed: the words are the code's (src/content/messages.ts).
      case 'messages':
        return { kinds: {} }
    }
    throw new Error(`No starting content for ${key}`)
  })()
  return copy(value) as DocumentValue<K>
}

/** Every document's starting value, by key. */
export function startingDocuments(): { key: DocumentKey; value: unknown }[] {
  return DOCUMENT_KEYS.map((key) => ({ key, value: startingDocument(key) }))
}

export interface StartingPage {
  href: string
  section: ContentSection
  slug: string
  fixed: boolean
  sort: number
  document: PageDocument
}

/** The written pages, in each section's order, stored with facts. */
export function startingPages(): StartingPage[] {
  const counts: Partial<Record<ContentSection, number>> = {}
  return contentPagesWith(tokenFacts).map((page) => {
    const sort = counts[page.section] ?? 0
    counts[page.section] = sort + 1
    return {
      href: page.href,
      section: page.section,
      slug: page.slug,
      fixed: isFixedPage(page.href),
      sort,
      document: copy(pageDocumentOf(page)),
    }
  })
}

export interface StartingStory {
  slug: string
  date: string
  document: StoryDocument
}

/** The journal stories, newest first, stored with facts (reading times are worked out when shown). */
export function startingStories(): StartingStory[] {
  return buildJournalStories().map((story) => ({ slug: story.slug, date: story.date, document: copy(storyDocumentOf(story)) }))
}

/**
 * The appearance as tokens.css sets it: each named colour (layer 1) and the wordmark's letter
 * spacing, so the office starts from the colours the shop shows.
 */
export function appearanceFromTokens(css: string): AppearanceSettings {
  const colours: AppearanceSettings['colours'] = {}
  for (const name of NAMED_COLOURS) {
    const match = new RegExp(`--c-${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`).exec(css)
    if (match) colours[name] = match[1]!.toLowerCase()
  }
  const tracking = /--tracking-wordmark:\s*([\d.]+)\s*;/.exec(css)
  return { ...startingSettings.appearance, colours, wordmarkTracking: tracking ? Number(tracking[1]) : null }
}
