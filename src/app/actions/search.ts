'use server'

import { typedSearch } from '@/lib/search-words'
import { searchProducts, type ProductCardData } from '@/server/catalog'
import { countSearchResults } from '@/server/listing'
import { clientAddress, takeRate } from '@/server/rate-limit'
import { getViewer } from '@/server/session'

export interface SearchSuggestions {
  query: string
  products: ProductCardData[]
  /** Every product the search finds, for "See all 12 results"; `products` holds the first six. */
  total: number
  /** Too many searches from this browser or network in the last minute: nothing was searched. */
  limited?: boolean
}

/** Quick results for the search dialog as the shopper types (at most six), with the full count. */
export async function searchAction(query: string): Promise<SearchSuggestions> {
  const q = typedSearch(query)
  if (q.length < 2) return { query: q, products: [], total: 0 }
  // Far more than anyone types; it stops a script from using the dialog to load the database.
  const [viewer, address] = await Promise.all([getViewer(), clientAddress()])
  const allowed = await takeRate([
    { bucket: 'search:session', key: viewer?.sessionId, max: 120, windowSeconds: 60 },
    { bucket: 'search:address', key: address, max: 600, windowSeconds: 60 },
  ])
  if (!allowed.ok) return { query: q, products: [], total: 0, limited: true }
  const [products, total] = await Promise.all([searchProducts(q, 6), countSearchResults(q)])
  // The count can only be behind the list for a moment while the catalogue changes; never show fewer than the list.
  return { query: q, products, total: Math.max(total, products.length) }
}
