import type { Metadata } from 'next'
import { NotFoundBody } from './index'

/*
 * The 404 for both of the shop's not-found pages: src/app/not-found.tsx (an address no route
 * matches, and every address src/proxy.ts answers with the 404) and src/app/(shop)/not-found.tsx
 * (notFound() in a shop page). The shop sells men only (STITCHFORD.md §3), so /women and its
 * addresses are ordinary unknown addresses: one page for every request, words and all in the
 * static page.
 */

const NOT_FOUND: Metadata = {
  title: 'Page not found',
  description: 'The link may be out of date, or the page may have moved. Every shirt is still here.',
}

/** The 404's title and description. Next.js adds noindex to 404s. */
export function notFoundMetadata(): Metadata {
  return NOT_FOUND
}

/** The 404 body. The page supplies `<main>`. */
export function NotFoundForRequest() {
  return <NotFoundBody />
}
