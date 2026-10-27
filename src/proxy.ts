import { NextResponse, type NextRequest } from 'next/server'

/**
 * Every first path segment the shop answers to. Anything else is answered with the 404 page here,
 * before rendering starts: once a page has begun streaming its static shell (as the /[side] route
 * does for an unknown value), the status is already 200 and can no longer become 404.
 */
const KNOWN_FIRST_SEGMENTS = new Set([
  'women',
  'men',
  'products',
  'search',
  'wishlist',
  'bag',
  'checkout',
  'pay',
  'order',
  'sign-in',
  'account',
  'invoice',
  'track',
  'fabrics',
  'journal',
  'help',
  'legal',
  'about',
  'services',
  'gift-cards',
  'credits',
  'styleguide',
  // Files and endpoints
  'api',
  'images',
  'textures',
  'robots.txt',
  'sitemap.xml',
  'favicon.ico',
  'icon',
  'apple-icon',
  'manifest.webmanifest',
  '_not-found',
])

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  // The bare address opens the side the shopper last browsed, Women by default.
  if (pathname === '/') {
    const side = request.cookies.get('tenter_side')?.value === 'men' ? 'men' : 'women'
    return NextResponse.redirect(new URL(`/${side}`, request.url), 307)
  }
  const first = pathname.split('/', 2)[1] ?? ''
  if (KNOWN_FIRST_SEGMENTS.has(first)) return NextResponse.next()
  return NextResponse.rewrite(new URL('/_not-found', request.url))
}

export const config = {
  // Next's own files never reach the proxy.
  matcher: ['/((?!_next/).*)'],
}
