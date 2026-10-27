'use server'

import { searchProducts, type ProductCardData } from '@/server/catalog'
import { countSearchResults } from '@/server/listing'

export interface SearchSuggestions {
  query: string
  products: ProductCardData[]
  /** Every product the search finds, for "See all 12 results"; `products` holds the first six. */
  total: number
}

/** Quick results for the search dialog as the shopper types (at most six), with the full count. */
export async function searchAction(query: string): Promise<SearchSuggestions> {
  const q = typeof query === 'string' ? query.trim().slice(0, 80) : ''
  if (q.length < 2) return { query: q, products: [], total: 0 }
  const [products, total] = await Promise.all([searchProducts(q, 6), countSearchResults(q)])
  // The count can only be behind the list for a moment while the catalogue changes; never show fewer than the list.
  return { query: q, products, total: Math.max(total, products.length) }
}
