import type { Metadata } from 'next'
import { NotFoundBody } from '@/ui/NotFoundBody'
import { ShopFrame } from '@/ui/ShopFrame'

// Next.js adds <meta name="robots" content="noindex"> to 404 responses.
export const metadata: Metadata = {
  title: 'Page not found',
  description: 'The link may be out of date, or the page may have moved.',
}

/**
 * The 404 page, for unknown addresses and for notFound() in any route. It renders inside the root
 * layout only, so it brings the shop's header and footer with it. One page serves every unknown
 * address, so the header follows the address once it has hydrated (deferPath).
 */
export default function NotFound() {
  return (
    <ShopFrame deferPath>
      <NotFoundBody />
    </ShopFrame>
  )
}
