/**
 * The catalogue's lists as the office edits them (Catalogue: Categories, Fabrics): the rules a
 * category's address follows, the forms of a category and a fabric, the words checked before
 * saving, which menu links a hidden category takes off the shop, and how the fabric grids are laid
 * out by how many fabrics there are (spec SIDES.md §9, decision 30). Pure, so the office's forms,
 * the server and the unit tests share them.
 */

import { z } from 'zod'
import { itemNameField, searchWordsField } from '@/lib/admin-products'
import { withOpenLinks } from '@/content/text'
import { slugify, SPECIAL_COLLECTIONS, STANDING_COLLECTIONS, type SpecialCollection } from '@/lib/listing'
import { oneSide, type ShopState } from '@/lib/sides'
import type { CopyField } from './copy-checks'
import { ADDRESS_PART, altSchema, line, optionalProse, photoSrcSchema, SEARCH_TITLE_MAX } from './fields'
import { leadsSomewhere, pagePath } from './links'
import { menusKeeping } from './menus'
import type { AnnouncementSettings, AnnouncementWords, MenusSettings } from './settings'
import type { WordingSettings } from './wording'

/* ───────────────────────── Categories ───────────────────────── */

/**
 * The side a category is stored under. The shop sells men's clothing, so the office adds
 * categories for men alone (`newCategorySchema`) and lists only those; 'women' and 'unisex' stay in
 * the type because the column and the shop's side machinery still name them.
 */
export type CategorySide = 'women' | 'men' | 'unisex'

/** The longest address a category can have ("/men/" and up to 40 characters). */
export const CATEGORY_ADDRESS_MAX = 40

/** Addresses the shop already uses for collections of its own: New in, Sale and All products. */
export const RESERVED_CATEGORY_ADDRESSES: readonly string[] = SPECIAL_COLLECTIONS

/** The address offered for a new category's name: "Resort shirts" → "resort-shirts". */
export function suggestedCategoryAddress(name: string): string {
  return slugify(name).slice(0, CATEGORY_ADDRESS_MAX).replace(/-+$/, '')
}

/**
 * Why an address cannot be a new category's, in words, or null when it can: the form it must take,
 * New in, Sale and All products (reserved), and an address a category or a hand-picked collection
 * already has. `taken` lists the addresses in use, hidden ones included.
 */
export function categoryAddressProblem(address: string, side: CategorySide, taken: readonly string[]): string | null {
  const value = address.trim()
  if (!value) return 'Enter the web address.'
  if (value.length < 2) return 'Use at least 2 characters for the web address.'
  if (value.length > CATEGORY_ADDRESS_MAX) return `Keep the web address to ${CATEGORY_ADDRESS_MAX} characters.`
  if (!ADDRESS_PART.test(value)) return 'Use lower-case letters, numbers and hyphens for the web address, for example resort-shirts.'
  const prefix = side === 'unisex' ? '' : `/${side}/`
  if (RESERVED_CATEGORY_ADDRESSES.includes(value)) {
    return `${prefix}${value} is reserved for ${STANDING_COLLECTIONS[value as SpecialCollection].name}. Choose another web address.`
  }
  if (taken.includes(value)) return `There is already a page at ${prefix}${value}. Choose another web address.`
  return null
}

/** The shop address of a category: "/men/oxford-shirts" (null for a category stored as 'unisex', which has no page of its own). */
export function categoryPath(side: CategorySide, slug: string): string | null {
  return side === 'unisex' ? null : `/${side}/${slug}`
}

/** "In a sentence": the name as it reads inside one ("Nehru jackets", "the Diwali edit"); blank, it is worked out from the name. */
const inSentenceField = z
  .string()
  .trim()
  .max(40, 'Keep the name in a sentence to 40 characters.')
  .refine((value) => !/[\r\n{}]/.test(value), 'Use letters, numbers and spaces only.')
  .nullish()
  .transform((value) => value || null)

/** What can change once a category exists (its address changes apart: src/server/admin/site/addresses.ts). What it gives new products is read apart (`newProductSchema`). */
export const categoryDetailsSchema = z.object({
  /** In the menus and as the collection's heading. */
  name: line('the category name', 32),
  inSentence: inSentenceField,
  /** A sentence about it, used where its collection has no introduction of its own. */
  description: z
    .string()
    .trim()
    .max(200, 'Keep the description to 200 characters.')
    .refine((value) => !/[\r\n]/.test(value), 'Keep the description on one line.')
    .transform((value) => value || null),
  /** Other words customers may type for it, read only by the shop's search. */
  searchWords: searchWordsField,
  /** What one of its items is called on the product page ("Shirt", "Kurta"); null for what its address says. */
  itemName: itemNameField,
})
export type CategoryDetails = z.output<typeof categoryDetailsSchema>

export const newCategorySchema = categoryDetailsSchema.extend({
  /** Always 'men': the shop sells men's clothing, so nothing can add a category to another side. */
  side: z.literal('men', { error: 'The shop sells men’s clothing, so every category is for men.' }),
  slug: z.string({ error: 'Enter the web address.' }).trim().toLowerCase(),
  /** Add a link to the menu (Site, Menus and footer) as it is added. */
  addToMenu: z.boolean(),
  /** Show it on the shop at once, or keep it hidden while it is prepared. */
  hidden: z.boolean(),
})
export type NewCategory = z.output<typeof newCategorySchema>

/** The name of a collection that is not a category, as a category's. */
export const collectionNameSchema = z.object({ name: line('the name', 32), inSentence: inSentenceField })

/** A new hand-picked collection. Its products, picture and other words are added on its page. */
export const newCollectionSchema = z.object({
  name: line('the name', 32),
  slug: z.string({ error: 'Enter the web address.' }).trim().toLowerCase(),
  introduction: optionalProse('the introduction', 400),
  addToMenu: z.boolean(),
  hidden: z.boolean(),
})

/** The most products a hand-picked collection holds. */
export const PICKED_PRODUCTS_MAX = 200

/** A category's words for the copy checks. */
export function categoryFields(value: { name: string; description: string | null }): CopyField[] {
  return [
    { path: 'name', text: value.name, kind: 'text' },
    { path: 'description', text: value.description ?? '', kind: 'text' },
  ]
}

/** Where a new category's link goes in the menu: after the last category link, else before Sale and the journal, else at the end. */
export function menuWithCategory(items: MenusSettings['nav']['men'], link: { label: string; href: string }, categoryPaths: readonly string[]): MenusSettings['nav']['men'] {
  if (items.some((item) => item.href === link.href)) return items
  const lastCategory = items.reduce((at, item, index) => (categoryPaths.includes(item.href) ? index : at), -1)
  const beforeSale = items.findIndex((item) => item.emphasis === 'sale' || item.href === '/journal' || /\/sale$/.test(item.href))
  const at = lastCategory >= 0 ? lastCategory + 1 : beforeSale >= 0 ? beforeSale : items.length
  return [...items.slice(0, at), { label: link.label, href: link.href }, ...items.slice(at)]
}

/** The menu with its links to categories and hand-picked collections in the order those have (`paths`), the other links where they are; the same list when nothing moves. */
export function menuInCategoryOrder<T extends { href: string }>(items: readonly T[], paths: readonly string[]): readonly T[] {
  const place = (item: T) => paths.indexOf(pagePath(item.href))
  const sorted = items.filter((item) => place(item) >= 0).sort((a, b) => place(a) - place(b))
  let at = 0
  const next = items.map((item) => (place(item) >= 0 ? sorted[at++]! : item))
  return next.every((item, index) => item === items[index]) ? items : next
}

/**
 * The menus as the shop shows them: every link to an address that does not answer now is left out (a
 * hidden collection, a page, product or fabric taken off the shop, the journal while it is off):
 * the menu, the phone menu and the footer's columns; the dormant second menu too, so it never brings
 * one back. The stored menus keep the links, so they return with what they open. A footer column left
 * with no link is left out too.
 */
export function menusLeading(menus: MenusSettings, open: ReadonlySet<string>): MenusSettings {
  const shown = menusKeeping(menus, (link) => leadsSomewhere(link.href, open))
  // A menu panel's photograph stays, without its link.
  const nav = shown.nav.men.map((item) => (item.panel?.kind === 'photo' && !leadsSomewhere(item.panel.link.href, open) ? { ...item, panel: { ...item.panel, link: { label: '', href: '' } } } : item))
  return { ...shown, nav: { ...shown.nav, men: nav } }
}

/** The stored menus without a collection that no longer exists: every link to it or to a filtered view of it, and a menu panel's photograph that leads to it. A footer column left with no link goes too. */
export function menusWithout(menus: MenusSettings, path: string): MenusSettings {
  const leads = (href: string) => pagePath(href) === path
  const kept = menusKeeping(menus, (link) => !leads(link.href))
  const men = kept.nav.men.map((item) => (item.panel?.kind === 'photo' && leads(item.panel.link.href) ? { ...item, panel: { kind: 'none' as const } } : item))
  return { ...kept, nav: { ...kept.nav, men } }
}

/** The usual announcement and the one for certain days as the shop shows them: their words stay, and a link to what is off the shop is left out (the bar shows no link without an address). */
export function announcementLeading(announcement: AnnouncementSettings, open: ReadonlySet<string>): AnnouncementSettings {
  const leading = <T extends AnnouncementWords>(part: T): T => (leadsSomewhere(part.link.href, open) ? part : { ...part, link: { ...part.link, href: '' } })
  return { ...leading(announcement), days: leading(announcement.days) }
}

/** The standard wording as the shop shows it: a link to what is not on the shop now is left out of Page not found's list, and drawn as plain words in a text. */
export function wordingLeading(words: WordingSettings, open: ReadonlySet<string>): WordingSettings {
  const linkIsOpen = (href: string) => leadsSomewhere(href, open)
  const opening = (text: string) => withOpenLinks(text, { linkIsOpen })
  const shown = <T extends { text: string }>(part: T): T => ({ ...part, text: opening(part.text) })
  const { track } = words
  return {
    notFound: { ...shown(words.notFound), links: words.notFound.links.filter((link) => linkIsOpen(link.href)) },
    bag: shown(words.bag),
    wishlist: shown(words.wishlist),
    search: shown(words.search),
    error: shown(words.error),
    signIn: shown(words.signIn),
    order: shown(words.order),
    track: { ...track, intro: opening(track.intro), accountText: opening(track.accountText), helpText: opening(track.helpText) },
  }
}

/* ───────────────────────── Fabrics ───────────────────────── */

/** "Wording for one side" for one field: the words shown instead while the shop sells only women or only men (SIDES.md §12.2). */
function oneSideVersion(what: string, max: number) {
  const version = () =>
    z
      .string()
      .trim()
      .max(max, `Keep the replacement text for ${what} to ${max} characters.`)
      .optional()
      .transform((value) => value || undefined)
  return z
    .object({ women: version(), men: version() })
    .optional()
    .transform((value) => (value && (value.women || value.men) ? value : undefined))
}

export const fabricSchema = z.object({
  name: line('the fabric name', 40),
  /** Its name after other words ("Styles in Kota doria"); null works it out. */
  inSentence: inSentenceField,
  /** Knitted and not woven, so its page says "Made in". */
  knitted: z.boolean().optional().transform((value) => value ?? false),
  /** "Ahmedabad, Gujarat": where it is made. */
  origin: line('the origin', 60),
  /** "620 g per metre"; a fabric stored without one gives null. */
  weight: z
    .string()
    .trim()
    .max(40, 'Keep the weight to 40 characters.')
    .refine((value) => !/[\r\n]/.test(value), 'Keep the weight on one line.')
    .nullish()
    .transform((value) => value || null),
  /** What it is like, set in the house face on its page. */
  description: z
    .string({ error: 'Enter a description.' })
    .trim()
    .min(20, 'Enter a description of at least 20 characters.')
    .max(400, 'Keep the description to 400 characters.'),
  /** What it is used for: "Oxford shirts", "Cuban collar and formal shirts". Shown once a piece in it is on sale. */
  usedFor: line('the “Used for” text', 60),
  /** The title and description of its page in search results; null for the automatic ones. */
  searchTitle: line('the title for search engines', SEARCH_TITLE_MAX, { min: 0 })
    .nullish()
    .transform((value) => value || null),
  searchDescription: optionalProse('the description for search engines', 200)
    .nullish()
    .transform((value) => value || null),
  swatch: z.object({
    src: photoSrcSchema,
    width: z.number().int().positive().nullable().optional(),
    height: z.number().int().positive().nullable().optional(),
    alt: altSchema,
  }),
  oneSide: z
    .object({
      usedFor: oneSideVersion('the “Used for” text', 60),
      description: oneSideVersion('the description', 400),
    })
    .optional()
    .transform((value) => {
      const out: { usedFor?: { women?: string; men?: string }; description?: { women?: string; men?: string } } = {}
      if (!value) return out
      if (value.usedFor) out.usedFor = value.usedFor
      if (value.description) out.description = value.description
      return out
    }),
})
export type FabricInput = z.input<typeof fabricSchema>
export type FabricValue = z.output<typeof fabricSchema>

export const newFabricSchema = fabricSchema.extend({
  /** Keep it off the shop while it is prepared. */
  hidden: z.boolean().optional().transform((value) => value ?? false),
  slug: z.string({ error: 'Enter the web address.' }).trim().toLowerCase(),
})

/** Why an address cannot be a new fabric's ("/fabrics/<address>"), or null. */
export function fabricAddressProblem(address: string, taken: readonly string[]): string | null {
  const value = address.trim()
  if (!value) return 'Enter the web address.'
  if (value.length < 2) return 'Use at least 2 characters for the web address.'
  if (value.length > CATEGORY_ADDRESS_MAX) return `Keep the web address to ${CATEGORY_ADDRESS_MAX} characters.`
  if (!ADDRESS_PART.test(value)) return 'Use lower-case letters, numbers and hyphens for the web address, for example cotton-seersucker.'
  if (taken.includes(value)) return `There is already a fabric at /fabrics/${value}.`
  return null
}

/** The description of a swatch when none is written: "Oxford cotton, close up" (as the shop has always said). */
export function swatchAlt(fabric: { name: string; swatchAlt?: string | null }): string {
  return fabric.swatchAlt?.trim() || `${fabric.name}, close up`
}

/**
 * The caption under a fabric's large swatch (the home page's fabric story and the fabric's own page),
 * below the picture and never on it: what it shows, then its credit (DESIGN.md §14). A generated
 * swatch says it is an illustration ("Oxford cotton, close up. Image for illustration purposes
 * only.", STITCHFORD.md §2.7) and a credited photograph names its photographer. With no credit to
 * give there is no caption: the fabric's name heads the words beside it.
 */
export function swatchCaption(fabric: { name: string }, credit: string | null): string | null {
  return credit ? `${fabric.name}, close up. ${credit}` : null
}

/** A fabric's words for the copy checks. */
export function fabricFields(value: { name: string; origin: string; weight: string | null; description: string; usedFor: string; searchTitle?: string | null; searchDescription?: string | null; swatch: { src: string; width?: number | null; height?: number | null; alt: string }; oneSide?: FabricValue['oneSide'] }): CopyField[] {
  const fields: CopyField[] = [
    { path: 'name', text: value.name, kind: 'text' },
    { path: 'origin', text: value.origin, kind: 'text' },
    { path: 'weight', text: value.weight ?? '', kind: 'text' },
    { path: 'description', text: value.description, kind: 'text' },
    { path: 'usedFor', text: value.usedFor, kind: 'text' },
    ...(value.searchTitle ? [{ path: 'searchTitle', text: value.searchTitle, kind: 'text' } as const] : []),
    ...(value.searchDescription ? [{ path: 'searchDescription', text: value.searchDescription, kind: 'meta' } as const] : []),
    { path: 'swatch.src', text: value.swatch.src, kind: 'photo', photo: { width: value.swatch.width ?? undefined, height: value.swatch.height ?? undefined } },
    { path: 'swatch.alt', text: value.swatch.alt, kind: 'alt' },
  ]
  for (const side of ['women', 'men'] as const) {
    const usedFor = value.oneSide?.usedFor?.[side]
    const description = value.oneSide?.description?.[side]
    if (usedFor) fields.push({ path: `oneSide.usedFor.${side}`, text: usedFor, kind: 'text' })
    if (description) fields.push({ path: `oneSide.description.${side}`, text: description, kind: 'text' })
  }
  return fields
}

/** A fabric's "Used for" and description as the shop shows them in a state (both sides: as stored). */
export function fabricWording<F extends { usedFor: string | null; description: string; oneSide?: FabricValue['oneSide'] | null }>(fabric: F, state: ShopState): F {
  if (state === 'both' || !fabric.oneSide) return fabric
  return {
    ...fabric,
    usedFor: fabric.usedFor === null ? null : oneSide(fabric.usedFor, fabric.oneSide.usedFor, state),
    description: oneSide(fabric.description, fabric.oneSide.description, state),
  }
}

/* ───────────────────────── The fabric grids, by count (SIDES.md §9, decision 30) ───────────────────────── */

/**
 * How /fabrics lays out its swatches from 1080 px: in the three, four or five equal columns that
 * leave its last row fullest (`columns`; the more columns of two that do as well), so the five
 * starting fabrics share one row and six, with the T-shirts' jersey shown, make two rows of three;
 * one or two in the first columns of a three-column grid with the closing line beside them
 * (`beside`). Phones keep two columns whatever the count; tablets three, or the five.
 */
export type FabricIndexForm = { kind: 'columns'; columns: 3 | 4 | 5 } | { kind: 'beside' }

export function fabricIndexForm(count: number): FabricIndexForm {
  if (count < 3) return { kind: 'beside' }
  const emptyIn = (columns: number) => (columns - (count % columns)) % columns
  const columns = ([5, 4, 3] as const).reduce((best, next) => (emptyIn(next) < emptyIn(best) ? next : best))
  return { kind: 'columns', columns }
}

/** The most swatches "Other fabrics" shows: two rows of two on phones, one row from 768 px. */
const OTHER_FABRICS = 4

/**
 * The fabrics a fabric's page shows under "Other fabrics", in the owner's order. Of more than four, the
 * four that follow it (after the last, the first), so each page shows its own and every fabric is reached
 * from another; "All fabrics (n)" leads to the rest.
 */
export function otherFabrics<F extends { slug: string }>(fabrics: readonly F[], slug: string): F[] {
  const at = fabrics.findIndex((fabric) => fabric.slug === slug)
  const following = [...fabrics.slice(at + 1), ...fabrics.slice(0, Math.max(at, 0))].slice(0, OTHER_FABRICS)
  return fabrics.filter((fabric) => following.includes(fabric))
}

/**
 * How a fabric page's "Other fabrics" lays out: one to three in the home band's short form (the
 * heading, a note and "All fabrics (n)" take the columns the swatches leave: two or three of four
 * from 1080 px, one of three from 768 px); four in four equal columns from 768 px; none, no section.
 */
export type OtherFabricsForm = { kind: 'none' } | { kind: 'four' } | { kind: 'short'; count: 1 | 2 | 3 }

export function otherFabricsForm(count: number): OtherFabricsForm {
  if (count < 1) return { kind: 'none' }
  return count < OTHER_FABRICS ? { kind: 'short', count: count as 1 | 2 | 3 } : { kind: 'four' }
}

/** The image `sizes` of a swatch in each /fabrics form (the frame's width). */
export function fabricIndexSizes(form: FabricIndexForm): string {
  switch (form.kind) {
    case 'columns':
      if (form.columns === 5) return '(min-width: 1440px) 245px, (min-width: 1080px) 17vw, (min-width: 768px) 16vw, 46vw'
      return form.columns === 3
        ? '(min-width: 1440px) 421px, (min-width: 1080px) 29vw, (min-width: 768px) 30vw, 46vw'
        : '(min-width: 1440px) 310px, (min-width: 1080px) 22vw, (min-width: 768px) 30vw, 46vw'
    case 'beside':
      return '(min-width: 1440px) 421px, (min-width: 1080px) 29vw, (min-width: 768px) 30vw, 46vw'
  }
}
