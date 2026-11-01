import type { MetadataRoute } from 'next'
import { absoluteUrl } from '@/lib/metadata'
import { getCategories, getProductSlugs } from '@/server/catalog'
import { getSettings, listPages, listStories } from '@/server/site'
import type { Side } from '@/theme/store'

const SIDES: Side[] = ['women', 'men']

/**
 * /sitemap.xml: the pages worth indexing. Catalogue reads are cached ('use cache'), so the
 * sitemap is prerendered with the static shell and refreshed when the catalogue tag is
 * revalidated. Empty categories are left out until they have something in them. Dates are given
 * only where the content records them (journal stories, legal pages).
 *
 * If the category read fails, the error is logged and that side's navigation links stand in for
 * its categories: a sitemap with every page linked from the menu is better than none.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [categoriesBySide, productSlugs, stories, pages, settings] = await Promise.all([
    Promise.all(SIDES.map(async (side) => ({ side, categories: await categoriesOf(side) }))),
    getProductSlugs(),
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
    add(`/${side}`)
    if (!categories) {
      for (const item of nav[side]) if (item.href.startsWith(`/${side}/`)) add(item.href)
      continue
    }
    const slugs = new Set(categories.map((c) => c.slug))
    // New in and Sale come from the navigation: they are views across categories, not categories.
    for (const item of nav[side]) {
      const slug = item.href.split('/')[2]
      if (item.href.startsWith(`/${side}/`) && slug && !slugs.has(slug)) add(item.href)
    }
    for (const category of categories) if (category.count > 0) add(`/${side}/${category.slug}`)
  }

  for (const slug of [...productSlugs].sort()) add(`/products/${slug}`)

  add('/fabrics')
  add('/journal')
  for (const story of stories) add(story.href, { lastModified: story.date })

  for (const page of pages) add(page.href, page.updated ? { lastModified: page.updated } : {})

  return [...entries.values()]
}

async function categoriesOf(side: Side) {
  try {
    return await getCategories(side)
  } catch (error) {
    console.error(`[sitemap] Could not read the ${side} categories; listing the ${side} navigation instead.`, error)
    return null
  }
}
