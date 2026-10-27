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

/*
 * Collections (/women/coats-jackets, /men/new-in) are prerendered for every category. With partial
 * prefetching, the first request for any other second segment (/women/kids) would be served the
 * route's shared shell with a 200 before the page could call notFound(), so unknown collections
 * are answered here too. The list comes from the catalogue and is kept for a minute, so a new
 * category opens within a minute without a rebuild.
 */
const COLLECTIONS_TTL_MS = 60_000
let collections: { at: number; slugs: Record<'women' | 'men', Set<string>> } | null = null
let loading: Promise<Record<'women' | 'men', Set<string>> | null> | null = null

async function collectionSlugs(): Promise<Record<'women' | 'men', Set<string>> | null> {
  if (collections && Date.now() - collections.at < COLLECTIONS_TTL_MS) return collections.slugs
  loading ??= import('@/server/listing-paths')
    .then(({ readCollectionSlugs }) => readCollectionSlugs())
    .then((found) => {
      const slugs = { women: new Set(found.women), men: new Set(found.men) }
      collections = { at: Date.now(), slugs }
      return slugs
    })
    // If the catalogue cannot be read, let the page answer for itself.
    .catch(() => collections?.slugs ?? null)
    .finally(() => {
      loading = null
    })
  return loading
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  // The bare address opens the side the shopper last browsed, Women by default.
  if (pathname === '/') {
    const side = request.cookies.get('tenter_side')?.value === 'men' ? 'men' : 'women'
    return NextResponse.redirect(new URL(`/${side}`, request.url), 307)
  }
  const segments = pathname.split('/').filter(Boolean)
  const first = segments[0] ?? ''
  if (!KNOWN_FIRST_SEGMENTS.has(first)) return NextResponse.rewrite(new URL('/_not-found', request.url))

  if ((first === 'women' || first === 'men') && segments.length === 2) {
    const known = await collectionSlugs()
    if (known && !known[first].has(decodeSegment(segments[1]!))) {
      return NextResponse.rewrite(new URL('/_not-found', request.url))
    }
  }
  return NextResponse.next()
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

export const config = {
  // Next's own files never reach the proxy.
  matcher: ['/((?!_next/).*)'],
}
