import type { Paise } from '@/lib/money'
import { slugInWords } from '@/lib/site/links'
import type { PickedProduct } from '@/server/admin/site/products'

/**
 * A product a document names by its address, from what the page knows of it. One the page does not
 * know (it is not in the catalogue, or it was chosen on an earlier visit and never saved) is named by
 * its address read as words; ProductPicker asks the server for it, and says when there is none.
 */
export function productNamed(slug: string, ...known: readonly Readonly<Record<string, PickedProduct>>[]): PickedProduct {
  for (const products of known) {
    const product = products[slug]
    if (product) return product
  }
  return { slug, name: slugInWords(slug), fabricLine: '', price: 0 as Paise, side: 'unisex', image: null, inShop: false, hiddenWith: null, known: false }
}
