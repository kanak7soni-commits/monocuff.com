import 'server-only'

import { asc, eq } from 'drizzle-orm'
import { linksIn } from '@/content/text'
import { DEFAULT_SHARE_SRC } from '@/lib/metadata'
import type { CollectionsDocument } from '@/lib/site/content'
import { documentDefinition, isDocumentKey } from '@/lib/site/documents'
import { linkKind } from '@/lib/site/link-kind'
import { pagePath } from '@/lib/site/links'
import { stringsIn } from '@/lib/site/checks'
import { factsIn } from '@/lib/site/facts'
import { db } from '../../db/client'
import { categories, fabrics, productImages, products } from '../../db/schema'
import { readPickedCollections, readStandingCollections } from '../../listing-paths'
import { readAddressesThrough } from '../../open-addresses'
import { documentRows, pageRows, storyRows } from '../../site/rows'
import { readStoredSettings } from '../../site/stored'
import { currentFacts, readableTitle } from './engine'

/*
 * Where things are used across the site's content, published and in drafts: which documents,
 * pages and stories link to an address (said before it leaves the shop; a page cannot be removed for
 * good while anything links to it), and which use a photograph (a photograph in use cannot be removed from the library).
 */

/** A place in the office where something is used: what staff call it and where to open it. */
export interface Place {
  label: string
  officeHref: string
}

interface Scanned {
  place: Place
  /** The kind and id of what holds it, so a page can leave itself out. */
  owner: { kind: 'document' | 'page' | 'story'; ref: string }
  value: unknown
}

/** Every document in use, page and story, with what is on the shop and any draft (never the unused second home page, which no screen could change). */
async function scanSite(): Promise<Scanned[]> {
  const [documents, pages, stories, facts] = await Promise.all([
    documentRows(),
    pageRows(),
    storyRows(),
    currentFacts(),
  ])
  const titleOf = (value: unknown) => readableTitle(value, facts)
  return [
    ...documents.flatMap((d) => {
      const definition = isDocumentKey(d.key) ? documentDefinition(d.key) : null
      if (!definition || definition.dormant) return []
      return [{ place: { label: definition.label, officeHref: definition.officeHref }, owner: { kind: 'document' as const, ref: d.key }, value: [d.published, d.draft] }]
    }),
    ...pages.map((p) => ({
      place: { label: `${titleOf(p.draft) ?? titleOf(p.published) ?? p.href} (page)`, officeHref: `/admin/site/pages/${p.id}` },
      owner: { kind: 'page' as const, ref: String(p.id) },
      value: [p.published, p.draft],
    })),
    ...stories.map((s) => ({
      place: { label: `${titleOf(s.draft) ?? titleOf(s.published) ?? s.slug} (journal story)`, officeHref: `/admin/site/journal/${s.id}` },
      owner: { kind: 'story' as const, ref: String(s.id) },
      value: [s.published, s.draft],
    })),
  ]
}

/** What staff call the documents, pages and stories that a change across the site altered or left as they were (./rewrite.ts), and where each is opened. */
export async function placesOf(items: readonly { kind: string; ref: string }[]): Promise<Place[]> {
  if (!items.length) return []
  return (await scanSite()).filter(({ owner }) => items.some((one) => one.kind === owner.kind && one.ref === owner.ref)).map((item) => item.place)
}

/** The site addresses a string links to: itself when it is an address, else its [label](address) links. */
function linkedPaths(path: string, text: string): string[] {
  const key = path.split('.').at(-1)
  if (key === 'href' || linkKind(text) === 'site') return linkKind(text) === 'site' ? [pagePath(text)] : []
  return linksIn(text)
    .map((link) => link.href)
    .filter((href) => linkKind(href) === 'site')
    .map(pagePath)
}

/** The collection a row of products takes its newest from (the home page's row of items, a page's Products section), as its address ("sections.5.category": "oxford-shirts" → "/men/oxford-shirts"), else null. */
function categoryChosen(path: string, text: string): string | null {
  return /\b(?:sections\.\d+\.category|blocks\.\d+\.collection)$/.test(path) ? `/men/${text}` : null
}

/**
 * Everything that links to a page of the site ("/help/returns"), published or in a draft: menus,
 * the footer, buttons, the announcement and other pages' and stories' words, a link at an old address
 * that opens the page included; for a category, also a row of its newest products. `except` leaves out the page or story itself.
 */
export async function whereLinked(href: string, except?: { kind: 'page' | 'story'; ref: string }): Promise<Place[]> {
  const target = pagePath(href)
  const [items, through] = await Promise.all([scanSite(), readAddressesThrough()])
  return items.filter((item) => !(except && item.owner.kind === except.kind && item.owner.ref === except.ref) && addressesIn(item.value, through).has(target)).map((item) => item.place)
}

/** Every address a document, a page or a story links to, with those each is sent on to (`readAddressesThrough`). */
function addressesIn(value: unknown, through: (path: string) => string[]): Set<string> {
  return new Set(
    stringsIn(value).flatMap(({ path, text }) => {
      const category = categoryChosen(path, text)
      return category ? [category] : linkedPaths(path, text).flatMap(through)
    }),
  )
}

/** Whether a stored value links to an address itself: a button, a link in its words or a row of a collection's newest products. */
export function linksTo(value: unknown, path: string): boolean {
  return addressesIn(value, (address) => [address]).has(path)
}

/** whereLinked for every address at once, for a list: what links to each, old addresses included. A page that links only to itself is not in it. */
export async function linkedPlaces(): Promise<Map<string, Place[]>> {
  const [items, pages, through] = await Promise.all([scanSite(), pageRows(), readAddressesThrough()])
  const own = new Map(pages.map((page) => [String(page.id), page.href]))
  const linked = new Map<string, Place[]>()
  for (const item of items) {
    for (const address of addressesIn(item.value, through)) {
      if (item.owner.kind === 'page' && own.get(item.owner.ref) === address) continue
      linked.set(address, [...(linked.get(address) ?? []), item.place])
    }
  }
  return linked
}

/**
 * Everything on the site that shows a product or links to it, published or in a draft: the home
 * page's look, a collection's Shop the look (named by its collection), stories, pages and links.
 * Said before the product leaves the shop, which then leaves it out of them.
 */
export async function whereProductShown(slug: string): Promise<Place[]> {
  const path = `/products/${slug}`
  const [items, categoryRows, picked, standing] = await Promise.all([scanSite(), db.select({ side: categories.side, slug: categories.slug, name: categories.name }).from(categories), readPickedCollections(), readStandingCollections()])
  const shows = (value: unknown) => stringsIn(value).some((s) => (s.text === slug && PRODUCT_FIELDS.some((field) => s.path.split('.').includes(field))) || linkedPaths(s.path, s.text).includes(path))
  return items.flatMap((item): Place[] => {
    if (item.owner.kind !== 'document' || item.owner.ref !== 'collections') return shows(item.value) ? [item.place] : []
    const places: Place[] = []
    for (const words of item.value as (Partial<CollectionsDocument> | null)[]) {
      for (const row of words?.lookRows ?? []) {
        if (!shows(row)) continue
        const name = [...categoryRows.filter((c) => c.side === row.side), ...picked, ...standing].find((c) => c.slug === row.slug)?.name ?? row.slug
        const place = { label: `Shop the look on ${name}`, officeHref: `/admin/site/collections/${row.side}/${row.slug}` }
        if (!places.some((p) => p.label === place.label)) places.push(place)
      }
      if (shows(words?.introductions ?? {}) && !places.some((p) => p.officeHref === item.place.officeHref)) places.push(item.place)
    }
    return places
  })
}

/** The fields that hold a product's address: a look, "Shop the story", New in's own list, the products of a section or page, and those beside the categories and in a menu's panel. */
const PRODUCT_FIELDS = ['look', 'productSlugs', 'newIn', 'categoryFeature', 'blocks', 'sections', 'panel']

/** Where a journal story is chosen by its address: the home page's journal section. (Another story's "Read next" shows the newest instead once it has gone, so it never holds a story back.) */
export async function whereStoryChosen(slug: string): Promise<Place[]> {
  const places: Place[] = []
  for (const item of await scanSite()) {
    if (item.owner.kind === 'document' && stringsIn(item.value).some(({ path, text }) => text === slug && path.split('.').includes('journal'))) places.push(item.place)
  }
  return places
}

/** Where each photograph is used (by its address), across every document, page and story, and as a fabric's swatch (Catalogue, Fabrics). */
export async function photographUsage(): Promise<Map<string, Place[]>> {
  const usage = new Map<string, Place[]>()
  for (const item of await scanSite()) {
    const sources = new Set(stringsIn(item.value).filter(({ path }) => path.split('.').at(-1) === 'src').map(({ text }) => text))
    for (const src of sources) usage.set(src, [...(usage.get(src) ?? []), item.place])
  }
  const swatches = await db.select({ id: fabrics.id, name: fabrics.name, src: fabrics.swatchImage }).from(fabrics)
  for (const swatch of swatches) usage.set(swatch.src, [...(usage.get(swatch.src) ?? []), { label: `${swatch.name} (fabric swatch)`, officeHref: `/admin/fabrics/${swatch.id}` }])
  const pictures = await db
    .selectDistinct({ src: productImages.src, name: products.name, slug: products.slug })
    .from(productImages)
    .innerJoin(products, eq(products.id, productImages.productId))
    .orderBy(asc(products.name))
  for (const picture of pictures) usage.set(picture.src, [...(usage.get(picture.src) ?? []), { label: `${picture.name} (product)`, officeHref: productPhotographs(picture.slug) }])
  // The standard picture for shared links, until the store has its own.
  if (!(await readStoredSettings()).store.sharePicture) usage.set(DEFAULT_SHARE_SRC, [...(usage.get(DEFAULT_SHARE_SRC) ?? []), SHARED_LINKS])
  return usage
}

/** Where a product's own photographs are changed. */
export const productPhotographs = (slug: string) => `/admin/products/${slug}#photographs`
const SHARED_LINKS: Place = { label: 'the picture for shared links (Store details)', officeHref: '/admin/settings/store' }

/**
 * Where each fact is stated: the documents, pages and stories (published or in a draft) whose words
 * write it ({{returnDays}}), by fact name. The settings screens list these under each value ("Pages
 * that state this"), since changing the value changes what each of them says.
 */
export async function factUsage(): Promise<Map<string, Place[]>> {
  const usage = new Map<string, Place[]>()
  for (const item of await scanSite()) {
    const names = new Set(stringsIn(item.value).flatMap(({ text }) => factsIn(text)))
    for (const name of names) usage.set(name, [...(usage.get(name) ?? []), item.place])
  }
  return usage
}

/** "the footer and the About page": places listed in a sentence. */
export function placesSentence(places: readonly Place[]): string {
  const labels = [...new Set(places.map((p) => p.label))]
  if (labels.length <= 1) return labels.join('')
  return `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`
}
