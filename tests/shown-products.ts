import { CATEGORIES, PRODUCTS } from '../src/server/data/catalogue'

const HIDDEN = new Set(CATEGORIES.filter((c) => c.hidden).map((c) => `${c.side}/${c.slug}`))

/**
 * The starting products a customer finds: those of every category shown on the shop. The T-shirts
 * are in the starting catalogue too, off the shop with their hidden category until the owner shows
 * it (design/STITCHFORD.md §4.6).
 */
export const SHOWN_PRODUCTS = PRODUCTS.filter((p) => !HIDDEN.has(`${p.side}/${p.category}`))
