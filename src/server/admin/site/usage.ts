import 'server-only'

import { linksIn } from '@/content/text'
import type { CollectionsDocument } from '@/lib/site/content'
import { documentDefinition, isDocumentKey } from '@/lib/site/documents'
import { linkKind } from '@/lib/site/fields'
import { pagePath } from '@/lib/site/links'
import { stringsIn } from '@/lib/site/checks'
import { factsIn } from '@/lib/site/facts'
import { db } from '../../db/client'
import { categories, contentPages, fabrics, journalStories, siteDocuments } from '../../db/schema'
import { currentFacts, readableTitle } from './engine'

/*
 * Where things are used across the site's content, published and in drafts: which documents,
 * pages and stories link to an address (a page cannot be removed or unpublished while anything
 * links to it), and which use a photograph (a photograph in use cannot be removed from the library).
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
    db.select({ key: siteDocuments.key, published: siteDocuments.published, draft: siteDocuments.draft }).from(siteDocuments),
    db.select({ id: contentPages.id, href: contentPages.href, published: contentPages.published, draft: contentPages.draft }).from(contentPages),
    db.select({ id: journalStories.id, slug: journalStories.slug, published: journalStories.published, draft: journalStories.draft }).from(journalStories),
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

/** The site addresses a string links to: itself when it is an address, else its [label](address) links. */
function linkedPaths(path: string, text: string): string[] {
  const key = path.split('.').at(-1)
  if (key === 'href' || linkKind(text) === 'site') return linkKind(text) === 'site' ? [pagePath(text)] : []
  return linksIn(text)
    .map((link) => link.href)
    .filter((href) => linkKind(href) === 'site')
    .map(pagePath)
}

/** The category a home page's row of items takes its newest from, as its address ("sections.5.category": "oxford-shirts" → "/men/oxford-shirts"), else null. */
function categoryChosen(path: string, text: string): string | null {
  return /\bsections\.\d+\.category$/.test(path) ? `/men/${text}` : null
}

/**
 * Everything that links to a page of the site ("/help/returns"), published or in a draft: menus,
 * the footer, buttons, the announcement and other pages' and stories' words; for a category, also a
 * row of its items on the home page. `except` leaves out
 * the page or story itself.
 */
export async function whereLinked(href: string, except?: { kind: 'page' | 'story'; ref: string }): Promise<Place[]> {
  const target = pagePath(href)
  const places: Place[] = []
  for (const item of await scanSite()) {
    if (except && item.owner.kind === except.kind && item.owner.ref === except.ref) continue
    const links = stringsIn(item.value).some(({ path, text }) => linkedPaths(path, text).includes(target) || (item.owner.kind === 'document' && categoryChosen(path, text) === target))
    if (links) places.push(item.place)
  }
  return places
}

/**
 * Everything on the site that shows a product or links to it, published or in a draft: the home
 * page's look, a collection's Shop the look (named by its collection), stories, pages and links.
 * Said before the product leaves the shop, which then leaves it out of them.
 */
export async function whereProductShown(slug: string): Promise<Place[]> {
  const path = `/products/${slug}`
  const [items, categoryRows] = await Promise.all([scanSite(), db.select({ side: categories.side, slug: categories.slug, name: categories.name }).from(categories)])
  const shows = (value: unknown) => stringsIn(value).some((s) => (s.text === slug && PRODUCT_FIELDS.some((field) => s.path.split('.').includes(field))) || linkedPaths(s.path, s.text).includes(path))
  return items.flatMap((item): Place[] => {
    if (item.owner.kind !== 'document' || item.owner.ref !== 'collections') return shows(item.value) ? [item.place] : []
    const places: Place[] = []
    for (const words of item.value as (Partial<CollectionsDocument> | null)[]) {
      for (const row of words?.lookRows ?? []) {
        if (!shows(row)) continue
        const name = categoryRows.find((c) => c.side === row.side && c.slug === row.slug)?.name ?? (row.slug === 'sale' ? 'Sale' : 'New in')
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

/** Everything that offers a journal story by its address: "Read next" of other stories, and the home page's journal section. */
export async function whereStoryChosen(slug: string, exceptStoryId?: number): Promise<Place[]> {
  const places: Place[] = []
  for (const item of await scanSite()) {
    if (item.owner.kind === 'story' && exceptStoryId != null && item.owner.ref === String(exceptStoryId)) continue
    const chosen = stringsIn(item.value).some(({ path, text }) => {
      const parts = path.split('.')
      return text === slug && (parts.includes('readNext') || (item.owner.kind === 'document' && parts.includes('journal')))
    })
    if (chosen) places.push(item.place)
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
  return usage
}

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
