import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { Suspense } from 'react'
import { closedSidePage, UNAVAILABLE_HEADER, type Side } from '@/lib/sides'
import { getShopScope } from '@/server/site/sides'
import { NotFoundBody } from '@/ui/NotFoundBody'
import { ShopFrame } from '@/ui/ShopFrame'

const NOT_FOUND: Metadata = {
  title: 'Page not found',
  description: 'The link may be out of date, or the page may have moved.',
}

/** The side an address belongs to when src/proxy.ts answered it with this page because that side is off, or null. */
async function closedSideAsked(closed: Side): Promise<Side | null> {
  return (await headers()).get(UNAVAILABLE_HEADER) === closed ? closed : null
}

// Next.js adds <meta name="robots" content="noindex"> to 404 responses.
export async function generateMetadata(): Promise<Metadata> {
  const { closed } = await getShopScope()
  if (!closed) return NOT_FOUND
  const asked = await closedSideAsked(closed)
  if (!asked) return NOT_FOUND
  const words = closedSidePage(asked)
  return { title: words.title, description: words.description }
}

/**
 * The 404 page, for unknown addresses and for notFound() in any route. It renders inside the root
 * layout only, so it brings the shop's header and footer with it. One page serves every unknown
 * address, so the header follows the address once it has hydrated (deferPath).
 *
 * It is also the closed-side page (spec/SIDES.md §10.4): while a side is off, src/proxy.ts answers
 * that side's addresses with this page and a request header naming the side, and the page says the
 * side is not sold at present. Which one it is depends on the request, so while a side is off the
 * words are drawn for each request, in the same response, behind a placeholder of the same height;
 * with both sides open the page is exactly as it always was, words and all in the static page.
 */
export default async function NotFound() {
  const { closed } = await getShopScope()
  return (
    <ShopFrame deferPath>
      {closed ? (
        <Suspense fallback={<NotFoundBody placeholder />}>
          <RequestNotFound closed={closed} />
        </Suspense>
      ) : (
        <NotFoundBody />
      )}
    </ShopFrame>
  )
}

async function RequestNotFound({ closed }: { closed: Side }) {
  return <NotFoundBody closed={await closedSideAsked(closed)} />
}
