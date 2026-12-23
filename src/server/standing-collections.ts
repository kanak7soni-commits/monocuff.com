import 'server-only'

import { cacheLife, cacheTag } from 'next/cache'
import { nameInSentence, sentenceName, type SpecialCollection } from '@/lib/listing'
import type { ShopScope, Side } from '@/lib/sides'
import type { HomeLink } from '@/lib/site/home'
import { getCategories, hasNewItems } from './catalog'
import { readPickedCollections, readStandingCollections, type PickedCollection, type StandingCollection } from './listing-paths'

/*
 * New in, Sale and All products as pages read them (Catalogue, Categories): their names, and whether
 * each is on the shop. A hidden one answers 404 and nothing leads to it: the menus, footer,
 * announcement and written words leave out its links with every other address that does not answer
 * (./open-addresses.ts), and the links the shop writes itself come from here.
 */

export async function getStandingCollections(): Promise<StandingCollection[]> {
  'use cache'
  cacheLife('days')
  cacheTag('catalog')
  return readStandingCollections()
}

export async function getStandingCollection(slug: SpecialCollection): Promise<StandingCollection> {
  return (await getStandingCollections()).find((collection) => collection.slug === slug)!
}

/** The hand-picked collections, hidden ones included. Lists of collections read those on the shop with the categories (`getCategories` in ./catalog.ts). */
export async function getPickedCollections(): Promise<PickedCollection[]> {
  'use cache'
  cacheLife('days')
  cacheTag('catalog')
  return readPickedCollections()
}

/**
 * Where the shop sends a customer who has nothing in front of them (an empty bag or wishlist, a home
 * page button whose address is off the shop or empty): New in; hidden or empty, All products; hidden
 * too, the first category with items; with no items at all, the home page.
 */
export async function shopLink(side: Side, scope?: ShopScope): Promise<HomeLink> {
  const [standing, categories, arrivals] = await Promise.all([getStandingCollections(), getCategories(side, scope), hasNewItems(side, scope)])
  const shown = (slug: SpecialCollection) => standing.find((collection) => collection.slug === slug && !collection.hidden)
  if (shown('new-in') && arrivals) return { label: 'Shop new arrivals', href: `/${side}/new-in` }
  const category = categories.find((c) => c.count > 0)
  if (!category) return { label: 'Continue shopping', href: '/' }
  const all = shown('all')
  if (all) return { label: `Shop ${nameInSentence(all.name)}`, href: `/${side}/all` }
  return { label: `Shop ${sentenceName(category)}`, href: `/${side}/${category.slug}` }
}
