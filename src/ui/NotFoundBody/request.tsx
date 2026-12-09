import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { Suspense } from 'react'
import { closedSidePage, UNAVAILABLE_HEADER, type Side } from '@/lib/sides'
import { getShopScope } from '@/server/site/sides'
import { NotFoundBody } from './index'

/*
 * The 404 as the request asks for it, for both of the shop's not-found pages: src/app/not-found.tsx
 * (an address no route matches, and every address src/proxy.ts answers with the 404) and
 * src/app/(shop)/not-found.tsx (notFound() in a shop page).
 *
 * While a side is off, src/proxy.ts names it in a request header for that side's addresses (page
 * loads, and Server Actions posted from a page of that side drawn before the change), and the page
 * is the closed-side page (spec/SIDES.md §10.4): so a product page drawn again after an action that
 * changed something is the closed-side page a fresh visit gets, not the ordinary 404 (§18.4). Which
 * one it is depends on the request, so while a side is off the words are drawn for each request,
 * behind a placeholder of the same height. With both sides open it is exactly the ordinary 404.
 */

const NOT_FOUND: Metadata = {
  title: 'Page not found',
  description: 'The link may be out of date, or the page may have moved.',
}

/** The side the address belongs to when src/proxy.ts named it because that side is off, or null. */
async function closedSideAsked(closed: Side): Promise<Side | null> {
  return (await headers()).get(UNAVAILABLE_HEADER) === closed ? closed : null
}

/** The 404's title and description: the closed-side page's while it is one. Next.js adds noindex to 404s. */
export async function notFoundMetadata(): Promise<Metadata> {
  const { closed } = await getShopScope()
  if (!closed) return NOT_FOUND
  const asked = await closedSideAsked(closed)
  if (!asked) return NOT_FOUND
  const words = closedSidePage(asked)
  return { title: words.title, description: words.description }
}

/** The 404 body for this request: the ordinary one, or the closed-side page. The page supplies `<main>`. */
export async function NotFoundForRequest() {
  const { closed } = await getShopScope()
  if (!closed) return <NotFoundBody />
  return (
    <Suspense fallback={<NotFoundBody placeholder />}>
      <ClosedSideNotFound closed={closed} />
    </Suspense>
  )
}

async function ClosedSideNotFound({ closed }: { closed: Side }) {
  return <NotFoundBody closed={await closedSideAsked(closed)} />
}
