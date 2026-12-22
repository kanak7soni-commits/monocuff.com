import type { OpeningSort } from '@/lib/listing'

/** Said while the collection opens in another order than the one of its products here. */
export const opensWithNote = (sort: OpeningSort) => `This order is not in use: the collection shows the ${sort === 'new' ? 'newest products' : sort === 'price-asc' ? 'lowest prices' : 'highest prices'} first. To use it, change Default sort order below.`
