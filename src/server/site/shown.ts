import 'server-only'

import { cacheLife, cacheTag } from 'next/cache'
import type { JournalStory } from '@/content/types'
import { SPECIAL_COLLECTIONS } from '@/lib/listing'
import { SETTINGS_TAG } from '@/lib/site/documents'
import type { ShownAddresses } from '@/lib/site/home'
import { isProductShown, isStoryShown } from '@/lib/site/shown'
import { scopeOf } from '@/lib/sides'
import { getCategories } from '../catalog'
import { db } from '../db/client'
import { products } from '../db/schema'
import { getSettings, listStories } from './index'

/*
 * What the shop shows now, for an editor's picks (a home page's look, gifts, the photograph beside
 * Shop by category, its links and journal band; a collection's shop-the-look row): each decided by
 * src/lib/site/shown.ts (`isProductShown`, `isStoryShown`) with the shop's state from the live
 * settings. Cached in the static shell, tagged with the catalogue and the settings (and the
 * stories), so a product archived or a story taken off changes the picks at once.
 */

/** The addresses of the products shown on the shop now. */
export async function shownProductSlugs(): Promise<string[]> {
  'use cache'
  cacheLife('hours')
  cacheTag('catalog', SETTINGS_TAG)
  const [rows, settings] = await Promise.all([db.select({ slug: products.slug, status: products.status, side: products.side }).from(products), getSettings()])
  const scope = scopeOf(settings.sides)
  return rows.filter((row) => isProductShown(row, scope)).map((row) => row.slug)
}

/** The journal's stories shown on the shop now, newest first. */
export async function shownStories(): Promise<JournalStory[]> {
  const [stories, settings] = await Promise.all([listStories(), getSettings()])
  const scope = scopeOf(settings.sides)
  // listStories() reads the published stories: each is checked here, so the rule stays in one place.
  return stories.filter((story) => isStoryShown({ published: true, side: story.side }, scope))
}

/** Every address an editor's link can lead to that is shown now: products, stories and each side's collections. */
export async function shownAddresses(): Promise<ShownAddresses> {
  const [slugs, stories, women, men] = await Promise.all([shownProductSlugs(), shownStories(), getCategories('women'), getCategories('men')])
  const collections = [
    ...women.map((c) => `/women/${c.slug}`),
    ...men.map((c) => `/men/${c.slug}`),
    ...(['women', 'men'] as const).flatMap((side) => SPECIAL_COLLECTIONS.map((slug) => `/${side}/${slug}`)),
  ]
  return { products: new Set(slugs), stories: new Set(stories.map((s) => s.slug)), collections: new Set(collections) }
}
