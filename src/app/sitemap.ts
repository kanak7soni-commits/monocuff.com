import type { MetadataRoute } from 'next'
import { absoluteUrl } from '@/lib/metadata'
import { getCategories, getFabrics, getProductSlugs } from '@/server/catalog'
import { getSettings, listPages, listStories } from '@/server/site'
import { getShopScope, getSidesChanges } from '@/server/site/sides'
import type { ShopScope } from '@/lib/sides'
import type { Side } from '@/theme/store'

/**
 * /sitemap.xml: the pages worth indexing. Catalogue reads are cached ('use cache'), so the
 * sitemap is prerendered with the static shell and refreshed when the catalogue tag is
 * revalidated. Empty categories are left out until they have something in them. Dates are given
 * only where the content records them (journal stories, legal pages).
 *
 * If the category read fails, the error is logged and that side's navigation links stand in for
 * its categories: a sitemap with every page linked from the menu is better than none.
 *
 * While a side is off (spec/SIDES.md §17.4) it lists only the side open: its home and collections,
 * the products on sale, the stories shown. A side turned on again has its home and collections
 * dated the moment it came back, so crawlers visit them again soon.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [scope, changes] = await Promise.all([getShopScope(), getSidesChanges()])
  const [categoriesBySide, productSlugs, fabrics, stories, pages, settings] = await Promise.all([
    Promise.all(scope.open.map(async (side) => ({ side, categories: await categoriesOf(side, scope) }))),
    getProductSlugs(scope),
    // Each cloth's own page, as /fabrics lists them (a fabric hidden with a side is left out).
    getFabrics(scope),
    // The journal and written pages as published in the office (cached, tagged site:stories and site:pages).
    listStories(),
    listPages(),
    // New in and Sale come from the menus as edited in the office (Site, Menus and footer).
    getSettings(),
  ])
  const nav = settings.menus.nav

  const entries = new Map<string, MetadataRoute.Sitemap[number]>()
  const add = (path: string, extra: Omit<MetadataRoute.Sitemap[number], 'url'> = {}) => {
    const url = absoluteUrl(path)
    if (!entries.has(url)) entries.set(url, { url, ...extra })
  }

  for (const { side, categories } of categoriesBySide) {
    // A side turned on again is dated the moment it came back (§17.4).
    const back = changes.turnedOnAt[side]
    const dated = back ? { lastModified: back } : {}
    // With one side open its home page is the bare address; /men answers 308 to it (STITCHFORD.md §3).
    add(scope.only ? '/' : `/${side}`, dated)
    if (!categories) {
      for (const item of nav[side]) if (item.href.startsWith(`/${side}/`)) add(item.href, dated)
      continue
    }
    const slugs = new Set(categories.map((c) => c.slug))
    // New in and Sale come from the navigation: they are views across categories, not categories.
    for (const item of nav[side]) {
      const slug = item.href.split('/')[2]
      if (item.href.startsWith(`/${side}/`) && slug && !slugs.has(slug)) add(item.href, dated)
    }
    for (const category of categories) if (category.count > 0) add(`/${side}/${category.slug}`, dated)
  }

  for (const slug of [...productSlugs].sort()) add(`/products/${slug}`)

  add('/fabrics')
  for (const fabric of fabrics) add(`/fabrics/${fabric.slug}`)
  add('/journal')
  for (const story of stories) add(story.href, { lastModified: story.date })

  for (const page of pages) add(page.href, page.updated ? { lastModified: page.updated } : {})

  return [...entries.values()]
}

async function categoriesOf(side: Side, scope: ShopScope) {
  try {
    return await getCategories(side, scope)
  } catch (error) {
    console.error(`[sitemap] Could not read the ${side} categories; listing the ${side} navigation instead.`, error)
    return null
  }
}
