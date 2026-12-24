import 'server-only'

import { cacheTag } from 'next/cache'
import { CATEGORIES_TAG, PAGES_TAG, SETTINGS_TAG, STORIES_TAG } from '@/lib/site/documents'
import { addressesThrough } from '@/lib/site/addresses'
import { scopeOf, type Side } from '@/lib/sides'
import { readEditorialPathsWithSides } from './editorial-paths'
import { readCollectionSlugs } from './listing-paths'
import { answersOf, oldAddressRows, readLeadingAddresses } from './old-addresses'
import { readProductPaths } from './product-paths'
import { contentLife } from './site/rows'
import { readStoredSettings } from './site/stored'

/** The addresses with a page of their own on the shop now, and where the old ones lead. */
async function readAddresses(closed: Side | null): Promise<{ pages: Set<string>; old: Map<string, string> }> {
  const [editorial, collections, products] = await Promise.all([readEditorialPathsWithSides(), readCollectionSlugs(), readProductPaths()])
  const pages = new Set([
    ...editorial.filter((entry) => !closed || entry.side !== closed).map((entry) => entry.path),
    ...(['women', 'men'] as const).filter((side) => side !== closed).flatMap((side) => collections[side].map((slug) => `/${side}/${slug}`)),
    ...products.filter((product) => product.side !== closed).map((product) => `/products/${product.slug}`),
  ])
  return { pages, old: await readLeadingAddresses(pages) }
}

/**
 * Every address the shop answers now among those the office can take off it: the written pages, the
 * journal and its stories, the fabrics, the collections and the products (what src/proxy.ts answers
 * from), and the old addresses that send visitors on to one of them, without those of a side that is
 * off (`closed`). A link the owner wrote to any other address of these parts leads nowhere, so the shop shows its words without it and leaves the button or menu link out (`leadsSomewhere` in
 * src/lib/site/links.ts); it comes back with the page. Read without 'use cache'.
 */
export async function readOpenAddresses(closed: Side | null): Promise<Set<string>> {
  const { pages, old } = await readAddresses(closed)
  return new Set([...pages, ...old.keys()])
}

/** Where each old address (Site, Old addresses) sends a visitor now, for src/proxy.ts and the office's list. */
export async function readOldAddresses(closed: Side | null): Promise<Map<string, string>> {
  return (await readAddresses(closed)).old
}

/** What a link at each address goes through, up to the page it opens (`addressesThrough`): a text may still link to an old address (Site, Old addresses). */
export async function readAddressesThrough(): Promise<(path: string) => string[]> {
  const [{ pages }, rows] = await Promise.all([readAddresses(null), oldAddressRows()])
  return addressesThrough(rows, answersOf(pages))
}

/** readOpenAddresses, kept until a page, a story, a collection or a product comes or goes. */
export async function openAddresses(): Promise<Set<string>> {
  'use cache'
  await contentLife()
  cacheTag('catalog', CATEGORIES_TAG, PAGES_TAG, STORIES_TAG, SETTINGS_TAG)
  const { sides } = await readStoredSettings()
  return readOpenAddresses(scopeOf(sides).closed)
}
