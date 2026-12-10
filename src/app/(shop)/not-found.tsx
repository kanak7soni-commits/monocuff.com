import { NotFoundForRequest, notFoundMetadata } from '@/ui/NotFoundBody/request'

export const generateMetadata = notFoundMetadata

/**
 * notFound() in any shop page (an unknown product, category or side): the 404 body inside the
 * shop layout, which already supplies the header, <main> and the footer. Addresses that match no
 * route at all use src/app/not-found.tsx, which brings the same frame with it.
 */
export default function ShopNotFound() {
  return <NotFoundForRequest />
}
