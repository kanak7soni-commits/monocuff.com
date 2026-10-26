import type { Metadata } from 'next'
import { NotFoundBody } from '@/ui/NotFoundBody'
import { Selvedge } from '@/ui/Selvedge'

// Next.js adds <meta name="robots" content="noindex"> to 404 responses.
export const metadata: Metadata = {
  title: 'Page not found',
  description: 'The link may be out of date, or the page may have moved.',
}

/**
 * The 404 page, for unknown addresses and for notFound() in any route. The site header and
 * footer (wave 2) go around the body here; until then the selvedge tops the page on its own.
 */
export default function NotFound() {
  return (
    <>
      <Selvedge />
      <main id="main">
        <NotFoundBody />
      </main>
    </>
  )
}
