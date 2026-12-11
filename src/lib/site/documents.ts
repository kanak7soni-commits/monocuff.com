/**
 * Every site document the office edits, by key: what it is called, what it changes on the shop,
 * where to see it there, whether it keeps a draft, who may edit it and its schema. The office's
 * engine (src/server/admin/site/documents.ts) and the shop's reads (src/server/site) both work
 * from this table; adding a document is adding a row here and its starting value
 * (src/server/site/starting-content.ts).
 *
 * Settings and lists publish as soon as they are saved (they are small, checked and restorable);
 * the home pages, collection words and journal index keep a draft until it is published. Written
 * pages and journal stories are rows of their own (content_pages, journal_stories), with the same
 * draft and version pattern.
 */

import type { z } from 'zod'
import { collectionsDocumentSchema, homeBandsSchema, homeDocumentSchema, journalIndexSchema } from './content'
import type { CopyField } from './copy-checks'
import { announcementFields, collectionsFields, homeBandsFields, homeFields, journalIndexFields, menusFields } from './copy-fields'
import { SETTINGS_SCHEMAS, type SettingsGroup } from './settings'
import { sizeChartsSchema } from './size-charts'

/** Who may edit: managers and owners (the site's words; the Policies screen), or owners only (src/server/admin/permissions.ts). */
export type EditPermission = 'content.edit' | 'settings.policies' | 'settings.edit'

export interface DocumentDefinition<Schema extends z.ZodTypeAny = z.ZodTypeAny> {
  /** "Announcement": the screen's title and the history's subject. */
  label: string
  /** What it changes on the shop, in one line, under the screen's title. */
  changes: string
  /** Where to see it on the shop ("View on the shop"). */
  shopHref: string
  /** Keeps a draft until published (otherwise saving publishes). */
  drafts: boolean
  /**
   * Its words may hold facts ({{returnDays}}). Off for the settings that facts are worked out from
   * (store details, contact, policies, delivery), so a fact never refers to itself.
   */
  facts: boolean
  edit: EditPermission
  schema: Schema
  /** Its words, for the copy checks (a method, so each document's own value type fits the table). */
  copy?(value: z.output<Schema>): CopyField[]
  /** The office screen that edits it. */
  officeHref: string
}

const settings = <G extends SettingsGroup>(group: G, definition: Omit<DocumentDefinition<(typeof SETTINGS_SCHEMAS)[G]>, 'schema' | 'drafts' | 'facts'> & { facts?: boolean }) => ({
  facts: false,
  ...definition,
  schema: SETTINGS_SCHEMAS[group],
  drafts: false,
})

export const DOCUMENTS = {
  'settings.store': settings('store', {
    label: 'Store details',
    changes: 'The store’s name and wordmark, the season, and the description search engines show.',
    shopHref: '/',
    edit: 'settings.edit',
    officeHref: '/admin/settings/store',
  }),
  'settings.contact': settings('contact', {
    label: 'Contact and legal',
    changes: 'The telephone, email and opening hours, the atelier’s address, the company’s legal details and the Grievance Officer, wherever the site states them.',
    shopHref: '/help/contact',
    edit: 'settings.edit',
    officeHref: '/admin/settings/contact',
  }),
  'settings.policies': settings('policies', {
    label: 'Policies',
    changes: 'Return and alteration windows, delivery and cash on delivery fees, free delivery, express, payment limits and every service promise, wherever the site states them.',
    shopHref: '/help/returns',
    // The money rules are owners' and managers' to change (MONOCUFF.md §5).
    edit: 'settings.policies',
    officeHref: '/admin/settings/policies',
  }),
  'settings.delivery': settings('delivery', {
    label: 'Delivery',
    changes: 'Where express delivery goes, standard delivery times, remote areas and the courier.',
    shopHref: '/help/delivery',
    edit: 'settings.edit',
    officeHref: '/admin/settings/delivery',
  }),
  'settings.announcement': {
    ...settings('announcement', {
      label: 'Announcement',
      changes: 'The line above the header on every page of the shop.',
      shopHref: '/',
      edit: 'content.edit',
      officeHref: '/admin/site/announcement',
      facts: true,
    }),
    copy: announcementFields,
  },
  'settings.menus': {
    ...settings('menus', {
      label: 'Menus and footer',
      changes: 'The menu, the phone menu, popular searches and the footer’s columns and lines.',
      shopHref: '/',
      edit: 'content.edit',
      officeHref: '/admin/site/menus',
      facts: true,
    }),
    copy: menusFields,
  },
  'settings.appearance': settings('appearance', {
    label: 'Appearance',
    changes: 'The shop’s colours, its house typeface and the wordmark’s letter spacing.',
    shopHref: '/',
    edit: 'settings.edit',
    officeHref: '/admin/settings/appearance',
  }),
  // Pinned to men (MONOCUFF.md §3): kept because every read of the shop's scope reads it, with no
  // screen of its own; nothing in the office saves or restores it.
  'settings.sides': settings('sides', {
    label: 'Shop side',
    changes: 'The side of the shop that is open: men, as the shop sells men’s shirts only.',
    shopHref: '/',
    edit: 'settings.edit',
    officeHref: '/admin',
  }),
  // Dormant (MONOCUFF.md §3): kept, neutral, so stored content still parses; the shop never shows it.
  'home.women': {
    label: 'Second home page (not shown)',
    changes: 'Kept from before the shop sold men only. The shop does not show it.',
    shopHref: '/',
    drafts: true,
    facts: true,
    edit: 'content.edit',
    schema: homeDocumentSchema,
    copy: homeFields,
    officeHref: '/admin/site/home',
  },
  'home.men': {
    label: 'Home page',
    changes: 'The photograph, headline, paragraph, look and gifts at the top of the home page.',
    shopHref: '/',
    drafts: true,
    facts: true,
    edit: 'content.edit',
    schema: homeDocumentSchema,
    copy: homeFields,
    officeHref: '/admin/site/home',
  },
  'home.bands': {
    label: 'Gifting and atelier bands',
    changes: 'The gifting band, the atelier band and Our services on the home page.',
    shopHref: '/',
    drafts: true,
    facts: true,
    edit: 'content.edit',
    schema: homeBandsSchema,
    copy: homeBandsFields,
    officeHref: '/admin/site/home',
  },
  collections: {
    label: 'Collections',
    changes: 'The introductions beside collection headings, the shop-the-look rows and the fittings tile.',
    shopHref: '/men/oxford-shirts',
    drafts: true,
    facts: true,
    edit: 'content.edit',
    schema: collectionsDocumentSchema,
    copy: collectionsFields,
    officeHref: '/admin/site/collections',
  },
  'journal.index': {
    label: 'Journal page',
    changes: 'The title and introduction of the journal page.',
    shopHref: '/journal',
    drafts: true,
    facts: true,
    edit: 'content.edit',
    schema: journalIndexSchema,
    copy: journalIndexFields,
    officeHref: '/admin/site/journal',
  },
  'size-charts': {
    label: 'Size charts',
    changes: 'The size guide page and the size guide on product pages.',
    shopHref: '/help/size-guide',
    drafts: false,
    facts: false,
    edit: 'content.edit',
    schema: sizeChartsSchema,
    officeHref: '/admin/size-guide',
  },
} as const satisfies Record<string, DocumentDefinition>

export type DocumentKey = keyof typeof DOCUMENTS
export const DOCUMENT_KEYS = Object.keys(DOCUMENTS) as DocumentKey[]

/** The value stored under a key. */
export type DocumentValue<K extends DocumentKey> = z.output<(typeof DOCUMENTS)[K]['schema']>

export function isDocumentKey(key: unknown): key is DocumentKey {
  return typeof key === 'string' && Object.hasOwn(DOCUMENTS, key)
}

export function documentDefinition<K extends DocumentKey>(key: K): DocumentDefinition<(typeof DOCUMENTS)[K]['schema']> {
  return DOCUMENTS[key] as unknown as DocumentDefinition<(typeof DOCUMENTS)[K]['schema']>
}

/** The settings documents (getSettings() reads them together). */
export const SETTINGS_KEYS = DOCUMENT_KEYS.filter((key): key is Extract<DocumentKey, `settings.${string}`> => key.startsWith('settings.'))

/* ───────────────────────── Cache tags (src/server/site) ───────────────────────── */

/** Every settings group: getSettings() is tagged with it and with each group's document tag. */
export const SETTINGS_TAG = 'site:settings'
export const documentTag = (key: DocumentKey) => `site:doc:${key}`
/** The list of written pages (and every page). */
export const PAGES_TAG = 'site:pages'
export const pageTag = (href: string) => `site:page:${href}`
/** The list of journal stories (and every story). */
export const STORIES_TAG = 'site:stories'
export const storyTag = (slug: string) => `site:story:${slug}`
/** The photographs library. */
export const MEDIA_TAG = 'site:media'
/**
 * The categories shown or hidden (Catalogue, Categories): getSettings() leaves a hidden category's
 * links out of the menus, so hiding or showing one expires it with the catalogue's 'catalog' tag.
 */
export const CATEGORIES_TAG = 'site:categories'
/**
 * Which sides of the shop are open (`settings.sides`, pinned to men: MONOCUFF.md §3):
 * `getShopScope()` and every read that depends on the scope carry it.
 */
export const SIDES_TAG = 'site:sides'
