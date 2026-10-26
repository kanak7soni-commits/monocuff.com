import type { Metadata } from 'next'
import { NotFoundBody } from '@/ui/NotFoundBody'

export const metadata: Metadata = {
  title: 'Page not found',
  description: 'The link may be out of date, or the page may have moved.',
}

/**
 * notFound() in any shop page (an unknown product, category or side): the 404 body inside the
 * shop layout, which already supplies the header, <main> and the footer. Addresses that match no
 * route at all use src/app/not-found.tsx, which brings the same frame with it.
 */
export default function ShopNotFound() {
  return <NotFoundBody />
}
