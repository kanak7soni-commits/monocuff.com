import 'server-only'

import { and, asc, eq, ne } from 'drizzle-orm'
import { factValues, withFacts } from '@/lib/site/facts'
import { HOME_CHOICE, pagePath, SHOP_SCREENS, siteIndexOf, type LinkChoice, type SitePathIndex } from '@/lib/site/links'
import { SECTION_PATHS } from '@/lib/site/content'
import { db, type Tx } from '../../db/client'
import { categories, collections, fabrics, products } from '../../db/schema'
import { fabricsSectionShown, readFabricPlaces } from '../../fabric-places'
import { readPickedCollections, readStandingCollections } from '../../listing-paths'
import { readLeadingAddresses } from '../../old-addresses'
import { pageRows, storyRows } from '../../site/rows'
import { journalShown, readStoredSettings } from '../../site/stored'

/**
 * Everything a link can open, by name and group, for LinkField's list and the office's link checks (a
 * link to "/help/retruns" is refused): the shop's own screens, the written pages, the collections
 * under /men/ (New in, Sale, All products, the categories and the hand-picked collections: the shop
 * sells men only, and /women answers not found), the products, the fabrics and the journal. What is
 * off the shop is marked: hidden by the owner, with its category or with its section (kept for when
 * it is shown again), or not published yet. The shop leaves links to either out meanwhile (`offShop`
 * in src/server/site), so saving is never refused over one. Archived products are not offered. Read
 * fresh: the office is request-time.
 */
export async function linkChoices(): Promise<LinkChoice[]> {
  const [settings, pages, stories, section, places, fabricRows, standing, categoryRows, picked, productRows, journal] = await Promise.all([
    readStoredSettings(),
    pageRows(),
    storyRows(),
    fabricsSectionShown(),
    readFabricPlaces(),
    db.select({ slug: fabrics.slug, name: fabrics.name }).from(fabrics).orderBy(asc(fabrics.name)),
    readStandingCollections(),
    db.select({ slug: categories.slug, name: categories.name, hidden: categories.hidden }).from(categories).where(eq(categories.side, 'men')).orderBy(asc(categories.sort)),
    readPickedCollections(),
    db
      .select({ slug: products.slug, name: products.name, status: products.status, hidden: categories.hidden })
      .from(products)
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(ne(products.status, 'archived'))
      .orderBy(asc(products.name)),
    journalShown(),
  ])
  const facts = factValues(settings)
  const titled = (row: { published: unknown; draft: unknown }, address: string) => {
    const title = ((row.published ?? row.draft) as { title?: unknown } | null)?.title
    return typeof title === 'string' && title.trim() ? withFacts(title, facts) : address
  }
  const unpublished = (published: boolean) => (published ? {} : { off: 'unpublished' as const })
  const hidden = (off: boolean) => (off ? { off: 'hidden' as const } : {})
  const order = Object.keys(SECTION_PATHS)
  return [
    HOME_CHOICE,
    ...[...pages]
      .sort((a, b) => order.indexOf(a.section) - order.indexOf(b.section) || a.sort - b.sort)
      .map((page): LinkChoice => ({ href: page.href, name: titled(page, page.href), group: 'Pages', ...unpublished(page.status === 'published') })),
    ...SHOP_SCREENS,
    ...[...standing, ...categoryRows, ...picked].map((c): LinkChoice => ({ href: `/men/${c.slug}`, name: c.name, group: 'Collections', ...hidden(c.hidden) })),
    ...productRows.map((p): LinkChoice => ({ href: `/products/${p.slug}`, name: p.name, group: 'Products', ...(p.status === 'active' ? hidden(p.hidden) : unpublished(false)) })),
    { href: '/fabrics', name: 'Fabrics', group: 'Fabrics', ...hidden(!section) },
    ...fabricRows.map((f): LinkChoice => ({ href: `/fabrics/${f.slug}`, name: f.name, group: 'Fabrics', ...hidden(places.some((p) => p.slug === f.slug && p.offShop)) })),
    { href: '/journal', name: 'Journal', group: 'Journal', ...hidden(!journal) },
    ...stories.map((story): LinkChoice => ({ href: `/journal/${story.slug}`, name: titled(story, story.slug), group: 'Journal', ...(story.status === 'published' ? hidden(!journal) : unpublished(false)) })),
  ]
}

/**
 * What a link may hold: everything it can open, and the old addresses that send visitors on to one of
 * those now (Site, Old addresses), which the shop shows as links too.
 */
export async function linkableAddresses(): Promise<LinkChoice[]> {
  const choices = await linkChoices()
  const leading = await readLeadingAddresses(new Set(choices.flatMap((choice) => (choice.off ? [] : [choice.href]))))
  const old = [...leading].map(([href, target]): LinkChoice => {
    const page = choices.find((choice) => choice.href === pagePath(target))
    return { href, name: page?.name ?? target, group: page?.group ?? 'Pages', off: 'old' }
  })
  return [...choices, ...old]
}

/** The addresses the checks look links up in (`linkableAddresses`, those not published yet apart). */
export async function sitePathIndex(): Promise<SitePathIndex> {
  return siteIndexOf(await linkableAddresses())
}

/** The last parts of the addresses under /men/ that a category or a hand-picked collection has, hidden ones included. */
export async function takenAddresses(on: Tx | typeof db = db): Promise<string[]> {
  const [own, picked] = await Promise.all([
    on.select({ slug: categories.slug }).from(categories).where(eq(categories.side, 'men')),
    on.select({ slug: collections.slug }).from(collections).where(and(eq(collections.side, 'men'), eq(collections.picked, true))),
  ])
  return [...own, ...picked].map((row) => row.slug)
}

/** The addresses of the published products, those of hidden categories included (see above), for the product checks (a home page's look, "Shop the story"). */
export async function shopProductSlugs(): Promise<Set<string>> {
  const rows = await db.select({ slug: products.slug }).from(products).where(eq(products.status, 'active'))
  return new Set(rows.map((r) => r.slug))
}

/** The products not in the shop now (archived, or a draft), by address, with their names: noted in the words that use them, never a reason to refuse a save. */
export async function offShopProducts(): Promise<Map<string, string>> {
  const rows = await db.select({ slug: products.slug, name: products.name }).from(products).where(ne(products.status, 'active'))
  return new Map(rows.map((r) => [r.slug, r.name]))
}
