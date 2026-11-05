import { NotFoundForRequest, notFoundMetadata } from '@/ui/NotFoundBody/request'

export const generateMetadata = notFoundMetadata

/**
 * notFound() in any shop page (an unknown product, category or side): the 404 body inside the
 * shop layout, which already supplies the header, <main> and the footer. Addresses that match no
 * route at all use src/app/not-found.tsx, which brings the same frame with it. While a side is off
 * it is the closed-side page when src/proxy.ts named the side: a page of that side drawn again after
 * a Server Action posted from it, drawn before the change (spec/SIDES.md §18.4).
 */
export default function ShopNotFound() {
  return <NotFoundForRequest />
}
