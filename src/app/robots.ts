import type { MetadataRoute } from 'next'
import { absoluteUrl } from '@/lib/metadata'

/**
 * /robots.txt. Personal and transactional pages (account, bag, wishlist, checkout, payment),
 * the API, internal tools, the staff office and site search results are kept out of crawling; everything else is
 * open, and the sitemap lists the pages worth indexing.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/account', '/bag', '/wishlist', '/checkout', '/pay', '/api/', '/styleguide', '/search', '/unsubscribe', '/admin'],
    },
    sitemap: absoluteUrl('/sitemap.xml'),
  }
}
