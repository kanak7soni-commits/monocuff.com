/**
 * The catalogue's lists as the office edits them (Catalogue: Categories, Fabrics): the rules a
 * category's address follows, the forms of a category and a fabric, the words checked before
 * saving, which menu links a hidden category takes off the shop, and how the fabric grids are laid
 * out by how many fabrics there are (spec SIDES.md §9, decision 30). Pure, so the office's forms,
 * the server and the unit tests share them.
 */

import { z } from 'zod'
import { itemNameField, searchWordsField } from '@/lib/admin-products'
import { slugify, SPECIAL_COLLECTIONS } from '@/lib/listing'
import { oneSide, type ShopState } from '@/lib/sides'
import type { CopyField } from './copy-checks'
import { ADDRESS_PART, altSchema, line, photoSrcSchema } from './fields'
import { menusKeeping } from './menus'
import type { AnnouncementSettings, MenusSettings } from './settings'

/* ───────────────────────── Categories ───────────────────────── */

/**
 * The side a category is stored under. The shop sells men's clothing, so the office adds
 * categories for men alone (`newCategorySchema`) and lists only those; 'women' and 'unisex' stay in
 * the type because the column and the shop's side machinery still name them.
 */
export type CategorySide = 'women' | 'men' | 'unisex'

/** The longest address a category can have ("/men/" and up to 40 characters). */
export const CATEGORY_ADDRESS_MAX = 40

/** Addresses the shop already uses for collections of its own: New in and Sale. */
export const RESERVED_CATEGORY_ADDRESSES: readonly string[] = SPECIAL_COLLECTIONS

/** The address offered for a new category's name: "Resort shirts" → "resort-shirts". */
export function suggestedCategoryAddress(name: string): string {
  return slugify(name).slice(0, CATEGORY_ADDRESS_MAX).replace(/-+$/, '')
}

/**
 * Why an address cannot be a new category's, in words, or null when it can: the form it must take,
 * New in and Sale (reserved, as the shop always has them), and an address a category already has. `taken` lists
 * the addresses in use, hidden categories included.
 */
export function categoryAddressProblem(address: string, side: CategorySide, taken: readonly string[]): string | null {
  const value = address.trim()
  if (!value) return 'Enter the web address.'
  if (value.length < 2) return 'Use at least 2 characters for the web address.'
  if (value.length > CATEGORY_ADDRESS_MAX) return `Keep the web address to ${CATEGORY_ADDRESS_MAX} characters.`
  if (!ADDRESS_PART.test(value)) return 'Use lower-case letters, numbers and hyphens for the web address, for example resort-shirts.'
  const prefix = side === 'unisex' ? '' : `/${side}/`
  if (RESERVED_CATEGORY_ADDRESSES.includes(value)) {
    return `${prefix}${value} is reserved for ${value === 'sale' ? 'Sale' : 'New in'}. Choose another web address.`
  }
  if (taken.includes(value)) return `There is already a category at ${prefix}${value}.`
  return null
}

/** The shop address of a category: "/men/oxford-shirts" (null for a category stored as 'unisex', which has no page of its own). */
export function categoryPath(side: CategorySide, slug: string): string | null {
  return side === 'unisex' ? null : `/${side}/${slug}`
}

/** What can change once a category exists (its address cannot). What it gives new products is read apart (`newProductSchema`). */
export const categoryDetailsSchema = z.object({
  /** In the menus and as the collection's heading. */
  name: line('the category name', 32),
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

/** Whether a link leads to an address off the shop ("/men/t-shirts?sort=new" while T-shirts is hidden). */
const leadsTo = (href: string, hiddenPaths: ReadonlySet<string>) => hiddenPaths.has(href.split(/[?#]/)[0]!.replace(/\/+$/, ''))

/**
 * The menus as the shop shows them while some categories are hidden: every link to what is off the
 * shop with one (its collection, its products, its fabric) is left out (the menu, the phone menu
 * and the footer's columns; the dormant second menu too, so it never brings one back). The stored
 * menus keep the links, so showing the category again brings them back. A footer column left with
 * no link is left out too.
 */
export function menusWithout(menus: MenusSettings, hiddenPaths: ReadonlySet<string>): MenusSettings {
  if (!hiddenPaths.size) return menus
  const open = menusKeeping(menus, (link) => !leadsTo(link.href, hiddenPaths))
  // A menu panel's photograph stays, without its link.
  const nav = open.nav.men.map((item) => (item.panel?.kind === 'photo' && leadsTo(item.panel.link.href, hiddenPaths) ? { ...item, panel: { ...item.panel, link: { label: '', href: '' } } } : item))
  return { ...open, nav: { ...open.nav, men: nav } }
}

/** The announcement as the shop shows it while some categories are hidden: its words stay, and a link to what is off the shop is left out (the bar shows no link without an address). */
export function announcementWithout(announcement: AnnouncementSettings, hiddenPaths: ReadonlySet<string>): AnnouncementSettings {
  return leadsTo(announcement.link.href, hiddenPaths) ? { ...announcement, link: { ...announcement.link, href: '' } } : announcement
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
  /** "Ahmedabad, Gujarat": where it is woven. */
  origin: line('the origin', 60),
  /** "620 g per metre"; a fabric stored without one gives null. */
  weight: z
    .string()
    .trim()
    .max(40, 'Keep the weight to 40 characters.')
    .refine((value) => !/[\r\n]/.test(value), 'Keep the weight on one line.')
    .nullable()
    .transform((value) => value || null),
  /** What it is like, set in the house face on its page. */
  description: z
    .string({ error: 'Enter a description.' })
    .trim()
    .min(20, 'Enter a description of at least 20 characters.')
    .max(400, 'Keep the description to 400 characters.'),
  /** What it is used for: "Oxford shirts", "Cuban collar and formal shirts". Shown once a piece in it is on sale. */
  usedFor: line('the “Used for” text', 60),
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
export function fabricFields(value: { name: string; origin: string; weight: string | null; description: string; usedFor: string; swatch: { src: string; width?: number | null; height?: number | null; alt: string }; oneSide?: FabricValue['oneSide'] }): CopyField[] {
  const fields: CopyField[] = [
    { path: 'name', text: value.name, kind: 'text' },
    { path: 'origin', text: value.origin, kind: 'text' },
    { path: 'weight', text: value.weight ?? '', kind: 'text' },
    { path: 'description', text: value.description, kind: 'text' },
    { path: 'usedFor', text: value.usedFor, kind: 'text' },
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
