import type { Metadata } from 'next'
import { pageMetadata } from '@/lib/metadata'
import { getShopStatus } from '@/server/shop-status'
import { getSettings } from '@/server/site'
import { ClosedPage } from '@/ui/ClosedPage'

export async function generateMetadata(): Promise<Metadata> {
  const [{ store }, status] = await Promise.all([getSettings(), getShopStatus()])
  return pageMetadata({ title: status.heading, description: status.message, path: '/', noIndex: true, store })
}

/**
 * The one page of a closed shop, answered by src/proxy.ts at every address with 503 (this address itself is
 * not one the shop answers to). The proxy has just read that the shop is closed: a status kept in the cache from
 * the moment before a planned closing still says open, and would leave out when the shop opens.
 */
export default async function Closed() {
  return <ClosedPage status={{ ...(await getShopStatus()), mode: 'closed' }} />
}
