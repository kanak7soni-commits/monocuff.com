import { NotFoundForRequest, notFoundMetadata } from '@/ui/NotFoundBody/request'
import { ShopFrame } from '@/ui/ShopFrame'

// Next.js adds <meta name="robots" content="noindex"> to 404 responses.
export const generateMetadata = notFoundMetadata

/**
 * The 404 page, for unknown addresses and for notFound() in any route. It renders inside the root
 * layout only, so it brings the shop's header and footer with it. One page serves every unknown
 * address, so the header follows the address once it has hydrated (deferPath).
 *
 * It is also the closed-side page (spec/SIDES.md §10.4): while a side is off, src/proxy.ts answers
 * that side's addresses with this page and a request header naming the side, and the page says the
 * side is not sold at present. Which one it is depends on the request, so while a side is off the
 * words are drawn for each request, in the same response, behind a placeholder of the same height;
 * with both sides open the page is exactly as it always was, words and all in the static page
 * (src/ui/NotFoundBody/request.tsx).
 */
export default function NotFound() {
  return (
    <ShopFrame deferPath>
      <NotFoundForRequest />
    </ShopFrame>
  )
}
