import type { Metadata } from 'next'
import { plainText } from '@/content/text'
import { getSettings } from '@/server/site'
import { NotFoundBody } from './index'

/*
 * The 404 for both of the shop's not-found pages: src/app/not-found.tsx (an address no route
 * matches, and every address src/proxy.ts answers with the 404) and src/app/(shop)/not-found.tsx
 * (notFound() in a shop page). The shop sells men's clothing only (STITCHFORD.md §3), so /women and
 * its addresses are ordinary unknown addresses: one page for every request, words and all in the
 * static page.
 */

/** The 404's title and description. Next.js adds noindex to 404s. */
export async function notFoundMetadata(): Promise<Metadata> {
  const { heading, text } = (await getSettings()).words.notFound
  return { title: heading, description: plainText(text).replace(/\s+/g, ' ') || undefined }
}

/** The 404 body. The page supplies `<main>`. */
export function NotFoundForRequest() {
  return <NotFoundBody />
}
