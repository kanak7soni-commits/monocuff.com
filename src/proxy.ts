import { NextResponse, type NextRequest } from 'next/server'
import { ADMIN_NO_ACCESS, ADMIN_PASSWORD, ADMIN_SIGN_IN, adminSignInHref, isAdminPath, isInSection, safeAdminPath } from '@/lib/admin-paths'
import { ADMIN_SECTIONS, can, permissionForPath } from '@/server/admin/permissions'
import { catalogueChangedAt, pathsChangedAt } from '@/lib/catalogue-changes'
import { signInHref } from '@/lib/sign-in'
import { store } from '@/theme/store'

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
  // The staff office (src/app/(admin)), answered by adminResponse below.
  'admin',
  // Files and endpoints
  'api',
  'images',
  // Photographs uploaded in the office (src/app/uploads, src/server/storage).
  'uploads',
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
 * are answered here too. The list comes from the catalogue and is kept for a minute; a category
 * changed in the office on this server makes it be read again at once (src/lib/catalogue-changes.ts),
 * and an address missing from it is looked up again at most once a second, so a new category opens
 * at once without a rebuild.
 */
const COLLECTIONS_TTL_MS = 60_000
let collections: { at: number; slugs: Record<'women' | 'men', Set<string>> } | null = null
let loading: Promise<Record<'women' | 'men', Set<string>> | null> | null = null

async function collectionSlugs(maxAge = COLLECTIONS_TTL_MS): Promise<Record<'women' | 'men', Set<string>> | null> {
  if (collections && Date.now() - collections.at < maxAge && collections.at > pathsChangedAt('collections')) return collections.slugs
  // The time the read starts: a change committed while it runs makes the next request read again.
  const startedAt = Date.now()
  loading ??= import('@/server/listing-paths')
    .then(({ readCollectionSlugs }) => readCollectionSlugs())
    .then((found) => {
      const slugs = { women: new Set(found.women), men: new Set(found.men) }
      collections = { at: startedAt, slugs }
      return slugs
    })
    // If the catalogue cannot be read, let the page answer for itself.
    .catch(() => collections?.slugs ?? null)
    .finally(() => {
      loading = null
    })
  return loading
}

/*
 * Products (/products/the-ink-coat) are prerendered too, and an unknown one would likewise be
 * served the shared shell with a 200 first, so it is answered here from the products on sale,
 * kept for a minute in the same way. A change made in the office on this server (a product
 * published, archived or moved to draft) makes the list be read again at once
 * (src/lib/catalogue-changes.ts), so an archived product answers 404 straight away. A product
 * published on another server is not in the list yet, so an address missing from it is looked up
 * again (at most once a second, so a run of unknown addresses cannot keep the database busy).
 */
const RECHECK_MS = 1_000
let products: { at: number; slugs: Set<string> } | null = null
let loadingProducts: Promise<Set<string> | null> | null = null

async function productSlugs(maxAge = COLLECTIONS_TTL_MS): Promise<Set<string> | null> {
  if (products && Date.now() - products.at < maxAge && products.at > catalogueChangedAt()) return products.slugs
  // The time the read starts: a change committed while it runs makes the next request read again.
  const startedAt = Date.now()
  loadingProducts ??= import('@/server/product-paths')
    .then(({ readProductSlugs }) => readProductSlugs())
    .then((found) => {
      const slugs = new Set(found)
      products = { at: startedAt, slugs }
      return slugs
    })
    .catch(() => products?.slugs ?? null)
    .finally(() => {
      loadingProducts = null
    })
  return loadingProducts
}

/*
 * The journal, the fabrics and the help, legal and house pages are prerendered too, and any other
 * address in those sections (/help/nothing-here, /services/kids) would likewise be served a shell
 * with a 200 first, so the whole path is checked here against the pages that exist (the written
 * pages and stories on the shop, src/server/site, and the catalogue's fabrics), kept for a minute
 * in the same way: read again at once after a change in the office on this server, and looked up
 * again (at most once a second) for an address missing from it.
 */
const EDITORIAL_SECTIONS = new Set(['journal', 'fabrics', 'help', 'legal', 'about', 'services', 'gift-cards', 'credits'])
let editorial: { at: number; paths: Set<string> } | null = null
let loadingEditorial: Promise<Set<string> | null> | null = null

async function editorialPaths(maxAge = COLLECTIONS_TTL_MS): Promise<Set<string> | null> {
  if (editorial && Date.now() - editorial.at < maxAge && editorial.at > pathsChangedAt('editorial')) return editorial.paths
  const startedAt = Date.now()
  loadingEditorial ??= import('@/server/editorial-paths')
    .then(({ readEditorialPaths }) => readEditorialPaths())
    .then((found) => {
      const paths = new Set(found)
      editorial = { at: startedAt, paths }
      return paths
    })
    .catch(() => editorial?.paths ?? null)
    .finally(() => {
      loadingEditorial = null
    })
  return loadingEditorial
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  // The bare address opens the side the shopper last browsed, Women by default.
  if (pathname === '/') {
    const side = request.cookies.get(store.storageKeys.side)?.value === 'men' ? 'men' : 'women'
    return NextResponse.redirect(new URL(`/${side}`, request.url), 307)
  }
  const segments = pathname.split('/').filter(Boolean)
  const first = segments[0] ?? ''
  if (!KNOWN_FIRST_SEGMENTS.has(first)) return NextResponse.rewrite(new URL('/_not-found', request.url))
  if (first === 'admin') return adminResponse(request)

  if ((first === 'women' || first === 'men') && segments.length === 2) {
    const slug = decodeSegment(segments[1]!)
    let known = await collectionSlugs()
    if (known && !known[first].has(slug)) known = await collectionSlugs(RECHECK_MS)
    if (known && !known[first].has(slug)) {
      return NextResponse.rewrite(new URL('/_not-found', request.url))
    }
  }

  if (first === 'products' && segments.length === 2) {
    const slug = decodeSegment(segments[1]!)
    let known = await productSlugs()
    if (known && !known.has(slug)) known = await productSlugs(RECHECK_MS)
    if (known && !known.has(slug)) {
      return NextResponse.rewrite(new URL('/_not-found', request.url))
    }
  }

  if (EDITORIAL_SECTIONS.has(first)) {
    const path = `/${segments.map(decodeSegment).join('/')}`
    let known = await editorialPaths()
    if (known && !known.has(path)) known = await editorialPaths(RECHECK_MS)
    if (known && !known.has(path)) {
      return NextResponse.rewrite(new URL('/_not-found', request.url))
    }
  }

  /*
   * The account and invoices stream a shell before they read the session, so a signed-out visitor
   * is sent to sign in here with a real redirect, and another customer's order, return or invoice
   * gets a real 404 (src/server/private-paths.ts). Page loads only: Server Actions answer for themselves.
   */
  if ((first === 'account' || first === 'invoice') && (request.method === 'GET' || request.method === 'HEAD')) {
    const verdict = await import('@/server/private-paths')
      .then(({ privatePathVerdict }) => privatePathVerdict(segments.map(decodeSegment), request.cookies))
      // If the database cannot be read, let the page answer for itself.
      .catch(() => 'allow' as const)
    if (verdict === 'sign-in') return NextResponse.redirect(new URL(signInHref(pathname), request.url), 307)
    if (verdict === 'not-found') {
      // An invoice keeps the plain print frame ("We can't find that invoice"); the account, the shop's 404.
      return NextResponse.rewrite(new URL(first === 'invoice' ? '/invoice/unavailable' : '/_not-found', request.url))
    }
  }
  return NextResponse.next()
}

/*
 * The staff office. Its pages stream a shell before they read the staff session, so where a page
 * load goes is decided here, with real redirects before anything renders:
 *
 * - signed out, any office page goes to the office's sign-in, which returns to it afterwards;
 * - signed in, the sign-in page goes on to the page asked for (`next`), a temporary password to
 *   the page that asks for a new one, and a section or page the staff member's role does not
 *   include (Staff, for a manager; adding a product, for an assistant) to the page that says so.
 *
 * A signed-in request moves the session's twelve-hour expiry on, and the cookie's with it. Every
 * office response, redirects included, is kept out of search engines. The pages and Server
 * Actions still check the session and the role for themselves (src/server/admin/session.ts).
 */
async function adminResponse(request: NextRequest): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl
  const token = request.cookies.get(store.storageKeys.staff)?.value
  const session = token
    ? await import('@/server/admin/session')
        .then(async ({ staffForToken, staffCookieOptions }) => ({ found: await staffForToken(token), options: staffCookieOptions() }))
        // If the database cannot be read, let the page answer for itself.
        .catch(() => null)
    : { found: null, options: null }

  const pageLoad = request.method === 'GET' || request.method === 'HEAD'
  const path = pathname.replace(/\/+$/, '') || '/'
  const signInPage = path === ADMIN_SIGN_IN
  const staff = session?.found?.staff ?? null
  let goTo: string | null = null
  if (pageLoad && session && !staff && !signInPage) goTo = adminSignInHref(`${pathname}${search}`)
  if (pageLoad && staff) {
    if (signInPage) goTo = safeAdminPath(request.nextUrl.searchParams.get('next'))
    else if (staff.mustChangePassword && path !== ADMIN_PASSWORD) goTo = `${ADMIN_PASSWORD}?next=${encodeURIComponent(safeAdminPath(`${pathname}${search}`))}`
    else if (path === ADMIN_NO_ACCESS) {
      // An old link to the page that says a section is not part of the role, for a role that has it now.
      const asked = ADMIN_SECTIONS.find((s) => s.key === request.nextUrl.searchParams.get('section'))
      if (asked && can(staff.role, asked.permission)) goTo = asked.href
    } else {
      const needed = permissionForPath(path)
      if (needed && !can(staff.role, needed)) {
        // "Staff is not part of the manager role" names the section only when the whole section is
        // closed to the role; a page inside an open one (adding a product) is "That page".
        const section = ADMIN_SECTIONS.find((s) => isInSection(s.href, path))
        goTo = section && section.permission === needed ? `${ADMIN_NO_ACCESS}?section=${section.key}` : ADMIN_NO_ACCESS
      }
    }
  }
  const response = goTo && isAdminPath(goTo.split('?')[0]!) ? NextResponse.redirect(new URL(goTo, request.url), 307) : NextResponse.next()
  if (token && session?.found?.touched && session.options) response.cookies.set(store.storageKeys.staff, token, session.options)
  // A cookie whose session has ended (expired, signed out elsewhere, deactivated) is forgotten.
  if (token && session && !session.found) response.cookies.delete(store.storageKeys.staff)
  response.headers.set('X-Robots-Tag', 'noindex, nofollow')
  return response
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

export const config = {
  // Next's own files never reach the proxy. Nor do photograph uploads from the office (up to
  // 15 MB): the proxy would hold each body in memory, and cut it off at 10 MB. Their route
  // handlers check the staff session themselves (src/app/(admin)/admin/(office)/products/[slug]/photographs
  // and site/photographs/upload).
  matcher: ['/((?!_next/|admin/products/[^/]+/photographs|admin/site/photographs/upload).*)'],
}
