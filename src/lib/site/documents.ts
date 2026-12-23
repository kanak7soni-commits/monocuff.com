/**
 * Every site document the office edits, by key: what it is called, what it changes on the shop,
 * where to see it there, whether it keeps a draft, who may edit it and its schema. The office's
 * engine (src/server/admin/site/documents.ts) and the shop's reads (src/server/site) both work
 * from this table; adding a document is adding a row here and its starting value
 * (src/server/site/starting-content.ts).
 *
 * Settings and lists publish as soon as they are saved (they are small, checked and restorable);
 * the home page, collection words and journal index keep a draft until it is published. Written
 * pages and journal stories are rows of their own (content_pages, journal_stories), with the same
 * draft and version pattern.
 */

import type { z } from 'zod'
import type { FactsAllowed } from './checks'
import { collectionsDocumentSchema, fabricsIndexSchema, homeDocumentSchema, journalIndexSchema } from './content'
import type { CopyField } from './copy-checks'
import { announcementFields, collectionsFields, fabricsIndexFields, homeFields, journalIndexFields, menusFields, storeFields, wordingFields } from './copy-fields'
import { STORE_PATHS_WITH_FACTS } from './facts'
import { messageProblems, messageSettingsSchema } from './messages'
import { SETTINGS_SCHEMAS, type SettingsGroup } from './settings'
import { sizeChartsSchema } from './size-charts'

/** Who may edit: managers and owners (the site's words; the Policies, Delivery and Shop status screens), or owners only (src/server/admin/permissions.ts). */
export type EditPermission = 'content.edit' | 'settings.policies' | 'settings.edit'

export interface DocumentDefinition<Schema extends z.ZodTypeAny = z.ZodTypeAny> {
  /** "Announcement": the screen's title and the history's subject. */
  label: string
  /** What it changes on the shop, in one line, under the screen's title. */
  changes: string
  /** Where to see it on the shop ("View in shop"). */
  shopHref: string
  /** Keeps a draft until published (otherwise saving publishes). */
  drafts: boolean
  /**
   * Its words may hold facts ({{returnDays}}): all of them, none, or only those at the paths
   * listed. Off for the settings that facts are worked out from (store details but for its words
   * for search engines, contact, policies, delivery), so a fact never refers to itself. The shop's
   * messages hold details of their own instead, with their own check (src/lib/site/messages.ts).
   */
  facts: FactsAllowed
  edit: EditPermission
  schema: Schema
  /** Its words, for the copy checks (a method, so each document's own value type fits the table). */
  copy?(value: z.output<Schema>): CopyField[]
  /** The office screen that edits it. */
  officeHref: string
  /** What a saved draft says of publishing it, where that does not update the shop's pages. */
  publishLine?: string
  /** Kept in the database but not in use: it never counts as a place where something is linked or used. */
  dormant?: true
}

const settings = <G extends SettingsGroup>(group: G, definition: Omit<DocumentDefinition<(typeof SETTINGS_SCHEMAS)[G]>, 'schema' | 'drafts' | 'facts'> & { facts?: DocumentDefinition['facts'] }) => ({
  facts: false,
  ...definition,
  schema: SETTINGS_SCHEMAS[group],
  drafts: false,
})

export const DOCUMENTS = {
  'settings.store': {
    ...settings('store', {
      label: 'Store details',
      changes: 'The store’s name, wordmark, logo and icon, the season, and what search results and shared links show.',
      shopHref: '/',
      edit: 'settings.edit',
      officeHref: '/admin/settings/store',
      facts: STORE_PATHS_WITH_FACTS,
    }),
    copy: storeFields,
  },
  'settings.contact': settings('contact', {
    label: 'Contact and legal details',
    changes: 'The telephone, WhatsApp, email and opening hours, the company’s legal details, the address for parcels and returns, and the Grievance Officer.',
    shopHref: '/help/contact',
    edit: 'settings.edit',
    officeHref: '/admin/settings/contact',
  }),
  'settings.policies': settings('policies', {
    label: 'Policies',
    changes: 'The return window, delivery fees, express delivery, payment methods and their limits, and reply times.',
    shopHref: '/help/returns',
    // The money rules are owners' and managers' to change (STITCHFORD.md §5).
    edit: 'settings.policies',
    officeHref: '/admin/settings/policies',
  }),
  'settings.delivery': settings('delivery', {
    label: 'Delivery settings',
    changes: 'Working days and holidays, delivery times and areas, PIN codes, couriers and the delivery code.',
    shopHref: '/help/delivery',
    // Whoever sets the delivery fees and closes the shop sets the couriers and the holidays too.
    edit: 'settings.policies',
    officeHref: '/admin/settings/delivery',
  }),
  'settings.status': settings('status', {
    label: 'Shop status',
    changes: 'Whether the shop is open, and the message customers see when it is not.',
    shopHref: '/',
    edit: 'settings.policies',
    officeHref: '/admin/settings/status',
  }),
  'settings.announcement': {
    ...settings('announcement', {
      label: 'Announcement',
      changes: 'The message above the header on every page of the shop.',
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
      changes: 'The main menu, phone menu, popular searches, social media pages and footer.',
      shopHref: '/',
      edit: 'content.edit',
      officeHref: '/admin/site/menus',
      facts: true,
    }),
    drafts: true,
    copy: menusFields,
  },
  'settings.words': {
    ...settings('words', {
      label: 'Standard wording',
      changes: 'The wording of Page not found, the empty bag and wishlist, searches without results, the error page, signing in, the order confirmation and Track an order.',
      shopHref: '/',
      edit: 'content.edit',
      officeHref: '/admin/site/wording',
      facts: true,
    }),
    copy: wordingFields,
  },
  'settings.appearance': settings('appearance', {
    label: 'Appearance',
    changes: 'The shop’s colours, heading font and wordmark letter spacing.',
    shopHref: '/',
    edit: 'settings.edit',
    officeHref: '/admin/settings/appearance',
  }),
  // Pinned to men (STITCHFORD.md §3): kept because every read of the shop's scope reads it, with no
  // screen of its own; nothing in the office saves or restores it.
  'settings.sides': settings('sides', {
    label: 'Department',
    changes: 'The department shown in the shop: men’s clothing.',
    shopHref: '/',
    edit: 'settings.edit',
    officeHref: '/admin',
  }),
  // Dormant (STITCHFORD.md §3): kept, neutral, so stored content still parses; the shop never shows it
  // and no list, usage or refusal in the office names it.
  'home.women': {
    label: 'Second home page (not in use)',
    changes: 'Kept from an earlier version of the shop. Customers cannot see it.',
    shopHref: '/',
    drafts: true,
    facts: true,
    edit: 'content.edit',
    schema: homeDocumentSchema,
    copy: homeFields,
    officeHref: '/admin/site/home',
    dormant: true,
  },
  'home.men': {
    label: 'Home page',
    changes: 'Everything on the home page: the main photograph, the headline, the sections and their order.',
    shopHref: '/',
    drafts: true,
    facts: true,
    edit: 'content.edit',
    schema: homeDocumentSchema,
    copy: homeFields,
    officeHref: '/admin/site/home',
  },
  collections: {
    label: 'Collections',
    changes: 'Collection introductions, pictures, search results, default sort order, filters, Shop the look and the message shown for an empty collection.',
    shopHref: '/',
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
  'fabrics.index': {
    label: 'Fabrics page',
    changes: 'The title, introduction and closing line of the Fabrics page, and whether the shop has a Fabrics section.',
    shopHref: '/fabrics',
    drafts: false,
    facts: true,
    edit: 'content.edit',
    schema: fabricsIndexSchema,
    copy: fabricsIndexFields,
    officeHref: '/admin/site/fabrics',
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
  messages: {
    label: 'Message wording',
    changes: 'The wording of the shop’s emails, SMS and WhatsApp messages, which of them are sent, and how every email is signed.',
    shopHref: '/',
    drafts: true,
    facts: messageProblems,
    edit: 'content.edit',
    schema: messageSettingsSchema,
    officeHref: '/admin/messages/wording',
    publishLine: 'Publish it to use it in new messages.',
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
 * Which sides of the shop are open (`settings.sides`, pinned to men: STITCHFORD.md §3):
 * `getShopScope()` and every read that depends on the scope carry it.
 */
export const SIDES_TAG = 'site:sides'
