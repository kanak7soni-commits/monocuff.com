import type { OpeningSort } from '@/lib/listing'

/** Said while the collection opens in another order than the one of its products here. */
export const opensWithNote = (sort: OpeningSort) => `Not used now: the collection opens with ${sort === 'new' ? 'the newest' : sort === 'price-asc' ? 'the lowest price' : 'the highest price'} first. Change Opening order below to use it.`
