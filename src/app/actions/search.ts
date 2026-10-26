'use server'

import { searchProducts, type ProductCardData } from '@/server/catalog'

export interface SearchSuggestions {
  query: string
  products: ProductCardData[]
}

/** Quick results for the search dialog as the shopper types (at most six). */
export async function searchAction(query: string): Promise<SearchSuggestions> {
  const q = query.trim().slice(0, 80)
  if (q.length < 2) return { query: q, products: [] }
  const products = await searchProducts(q, 6)
  return { query: q, products }
}
