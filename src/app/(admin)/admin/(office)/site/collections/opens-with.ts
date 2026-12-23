import type { OpeningSort } from '@/lib/listing'

/** Said while the collection opens in another order than the one of its products here. */
export const opensWithNote = (sort: OpeningSort) => `This order is not in use: the collection shows the ${sort === 'new' ? 'newest products' : sort === 'price-asc' ? 'lowest prices' : 'highest prices'} first. To use it, change Default sort order below.`

/** Said beside the order of the products while the shop shows what is sold out last (Site, Collections). */
export const SOLD_OUT_LAST_NOTE = 'Sold-out products are shown last, and return to their place when they are in stock again.'
