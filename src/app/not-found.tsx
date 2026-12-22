import { NotFoundForRequest, notFoundMetadata } from '@/ui/NotFoundBody/request'
import { ShopFrame } from '@/ui/ShopFrame'

// Next.js adds <meta name="robots" content="noindex"> to 404 responses.
export const generateMetadata = notFoundMetadata

/**
 * The 404 page, for unknown addresses (/women among them: the shop sells men's clothing only) and for
 * notFound() in any route. It renders inside the root layout only, so it brings the shop's header
 * and footer with it. One page serves every unknown address, so the header follows the address once
 * it has hydrated (deferPath).
 */
export default function NotFound() {
  return (
    <ShopFrame deferPath>
      <NotFoundForRequest />
    </ShopFrame>
  )
}
