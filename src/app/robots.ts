import type { MetadataRoute } from 'next'
import { connection } from 'next/server'
import { absoluteUrl } from '@/lib/metadata'

/**
 * /robots.txt. Personal and transactional pages (account, bag, wishlist, checkout, payment),
 * the API, internal tools, the staff office and site search results are kept out of crawling; everything else is
 * open, and the sitemap lists the pages worth indexing. Answered at request time, so the address is the
 * one the running shop is given and not the one it was built with.
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  await connection()
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/account', '/bag', '/wishlist', '/checkout', '/pay', '/api/', '/styleguide', '/search', '/unsubscribe', '/admin'],
    },
    sitemap: absoluteUrl('/sitemap.xml'),
  }
}
