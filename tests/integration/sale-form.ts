import { saleSeen } from '@/lib/sale'
import { saleCandidates } from '@/server/admin/sales'

/** What the office's pages send back of each product's price and sale, as they are now: the `seen` of Set a sale, and of the buttons that end or cancel one. */
export async function salesSeen(slugs: readonly string[]): Promise<string> {
  return JSON.stringify(Object.fromEntries((await saleCandidates(slugs)).map((product) => [product.slug, saleSeen(product)])))
}
