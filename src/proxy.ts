import { NextResponse, type NextRequest } from 'next/server'
import { ADMIN_NO_ACCESS, ADMIN_PASSWORD, ADMIN_RECOVER, ADMIN_SIGN_IN, adminPageOf, adminSignInHref, isAdminPath, isInSection, safeAdminPath } from '@/lib/admin-paths'
import { ADMIN_SECTIONS, can, permissionForPath } from '@/server/admin/permissions'
import { catalogueChangedAt, pathsChangedAt } from '@/lib/catalogue-changes'
import { goodTime } from '@/lib/good-time'
import { hostKeepsPages } from '@/lib/hosting'
import { MEN_ONLY, scopeOf, type ProductSide, type ShopScope, type Side } from '@/lib/sides'
import { signInHref } from '@/lib/sign-in'
import { answersWhileClosed, retryAfterSeconds, statusAt, type StatusNow } from '@/lib/site/shop-status'
import { store } from '@/theme/store'

/**
 * Every first path segment the shop answers to. Anything else is answered with the 404 page here,
 * before rendering starts: once a page has begun streaming its static shell (as the /[side] route
 * does for an unknown value), the status is already 200 and can no longer become 404. The shop
 * sells men only (STITCHFORD.md §3), so /women and its addresses are ordinary unknown addresses.
 *
 * An address the owner sent on (Site, Old addresses) answers with a redirect instead of the 404.
 *
 * The pages of what Stitchford does not offer (STITCHFORD.md §8) answer 404 in the same way, never a
 * redirect of ours: /services (fittings, alterations and repairs) is no longer a section, and /about/atelier,
 * /about/careers and the fitting story are gone from the written pages, so the section check below
 * finds no page there. Stitchford never published them, so no link outside leads to them, and moving
 * someone looking for a fitting or a job to another page would show them something they did not
 * ask for.
 */
const KNOWN_FIRST_SEGMENTS = new Set([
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
  'unsubscribe',
  'fabrics',
  'journal',
  'help',
  'legal',
  'about',
  'credits',
  // Campaign pages (Site, Pages in the office).
  'offers',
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
  // The browser tab's icon (src/app/favicon.ico) and the manifest.
  'favicon.ico',
  'manifest.webmanifest',
  '_not-found',
])

/** What is asked of the database below, before any page or picture: it goes on with what is known when there is no answer for four seconds. */
const inTime = goodTime(4_000)

/*
 * Collections (/men/oxford-shirts, /men/new-in) are prerendered for every category. With partial
 * prefetching, the first request for any other second segment (/men/kids) would be served the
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
  return inTime(loading, () => collections?.slugs ?? null)
}

/*
 * Products (/products/the-oxford-shirt) are prerendered too, and an unknown one would likewise be
 * served the shared shell with a 200 first, so it is answered here from the products on sale,
 * kept for a minute in the same way. A change made in the office on this server (a product
 * published, archived or moved to draft) makes the list be read again at once
 * (src/lib/catalogue-changes.ts), so an archived product answers 404 straight away. A product
 * published on another server is not in the list yet, so an address missing from it is looked up
 * again (at most once a second, so a run of unknown addresses cannot keep the database busy).
 */
const RECHECK_MS = 1_000
/** Each active product's address with its side (a product of a side that is off answers 404). */
let products: { at: number; slugs: Map<string, ProductSide> } | null = null
let loadingProducts: Promise<Map<string, ProductSide> | null> | null = null

async function productSlugs(maxAge = COLLECTIONS_TTL_MS): Promise<Map<string, ProductSide> | null> {
  if (products && Date.now() - products.at < maxAge && products.at > catalogueChangedAt()) return products.slugs
  // The time the read starts: a change committed while it runs makes the next request read again.
  const startedAt = Date.now()
  loadingProducts ??= import('@/server/product-paths')
    .then(({ readProductPaths }) => readProductPaths())
    .then((found) => {
      const slugs = new Map(found.map((row) => [row.slug, row.side]))
      products = { at: startedAt, slugs }
      return slugs
    })
    .catch(() => products?.slugs ?? null)
    .finally(() => {
      loadingProducts = null
    })
  return inTime(loadingProducts, () => products?.slugs ?? null)
}

/*
 * The journal, the fabrics and the help, legal and house pages are prerendered too, and any other
 * address in those sections (/help/nothing-here, /about/kids) would likewise be served a shell
 * with a 200 first, so the whole path is checked here against the pages that exist (the written
 * pages and stories on the shop, src/server/site, and the catalogue's fabrics), kept for a minute
 * in the same way: read again at once after a change in the office on this server, and looked up
 * again (at most once a second) for an address missing from it.
 */
const EDITORIAL_SECTIONS = new Set(['journal', 'fabrics', 'help', 'legal', 'about', 'credits', 'offers'])
/** Each address with the side it belongs to (a story for one side, a fabric only one side's pieces use), or null. */
let editorial: { at: number; paths: Map<string, Side | null> } | null = null
let loadingEditorial: Promise<Map<string, Side | null> | null> | null = null

async function editorialPaths(maxAge = COLLECTIONS_TTL_MS): Promise<Map<string, Side | null> | null> {
  if (editorial && Date.now() - editorial.at < maxAge && editorial.at > pathsChangedAt('editorial')) return editorial.paths
  const startedAt = Date.now()
  loadingEditorial ??= import('@/server/editorial-paths')
    .then(({ readEditorialPathsWithSides }) => readEditorialPathsWithSides())
    .then((found) => {
      const paths = new Map(found.map((entry) => [entry.path, entry.side]))
      editorial = { at: startedAt, paths }
      return paths
    })
    .catch(() => editorial?.paths ?? null)
    .finally(() => {
      loadingEditorial = null
    })
  return inTime(loadingEditorial, () => editorial?.paths ?? null)
}

/*
 * The old addresses that send visitors on (Site, Old addresses: a page's, product's or collection's
 * address before it changed, a short address for a poster), each with where it leads now, kept for a
 * minute like the lists above. Asked only for an address nothing on the shop answers, so a page
 * always wins over a redirect; it is read again after any change to what the shop answers, since a
 * redirect works only while its page does.
 */
let redirects: { at: number; to: Map<string, string> } | null = null
let loadingRedirects: Promise<Map<string, string> | null> | null = null

async function redirectFor(path: string, closed: Side | null): Promise<string | null> {
  const from = (path.length > 1 ? path.replace(/\/+$/, '') : path).toLowerCase()
  const read = async (maxAge: number) => {
    const changedAt = Math.max(catalogueChangedAt(), ...(['collections', 'editorial', 'redirects'] as const).map(pathsChangedAt))
    if (redirects && Date.now() - redirects.at < maxAge && redirects.at > changedAt) return redirects.to
    const startedAt = Date.now()
    loadingRedirects ??= import('@/server/open-addresses')
      .then(({ readOldAddresses }) => readOldAddresses(closed))
      .then((to) => {
        redirects = { at: startedAt, to }
        return to
      })
      .catch(() => redirects?.to ?? null)
      .finally(() => {
        loadingRedirects = null
      })
    return inTime(loadingRedirects, () => redirects?.to ?? null)
  }
  return (await read(COLLECTIONS_TTL_MS))?.get(from) ?? (await read(RECHECK_MS))?.get(from) ?? null
}

/*
 * Which sides are open, read straight from the database and kept for a minute like the lists
 * above. The shop sells men only (STITCHFORD.md §3) and nothing in the office can open women, so this
 * is men only; if it cannot be read, the shop is men only all the same.
 */
let sides: { at: number; scope: ShopScope } | null = null
let loadingSides: Promise<ShopScope | null> | null = null

async function shopScope(): Promise<ShopScope | null> {
  if (sides && Date.now() - sides.at < COLLECTIONS_TTL_MS && sides.at > pathsChangedAt('collections')) return sides.scope
  const startedAt = Date.now()
  loadingSides ??= import('@/server/sides-paths')
    .then(({ readShopSides }) => readShopSides())
    .then((found) => {
      const scope = scopeOf(found)
      sides = { at: startedAt, scope }
      return scope
    })
    .catch(() => sides?.scope ?? null)
    .finally(() => {
      loadingSides = null
    })
  return inTime(loadingSides, () => sides?.scope ?? null)
}

/*
 * Whether the shop is open (Settings, Shop status), read straight from the database and kept for two
 * seconds, so closing the shop takes effect at once: immediately on this server, and within moments on
 * any other. The times it closes and opens by itself are judged on every request. If it cannot be read, the shop is as it
 * last was, and open to begin with.
 */
const STATUS_TTL_MS = 2_000
let shopStatus: { at: number; status: StatusNow } | null = null
let loadingStatus: Promise<StatusNow | null> | null = null

async function currentStatus(): Promise<StatusNow | null> {
  if (shopStatus && Date.now() - shopStatus.at < STATUS_TTL_MS && shopStatus.at > pathsChangedAt('status')) return shopStatus.status
  const startedAt = Date.now()
  loadingStatus ??= import('@/server/shop-status')
    .then(({ readShopStatus }) => readShopStatus())
    .then((status) => {
      shopStatus = { at: startedAt, status }
      return status
    })
    .catch(() => shopStatus?.status ?? null)
    .finally(() => {
      loadingStatus = null
    })
  return inTime(loadingStatus, () => shopStatus?.status ?? null)
}

/*
 * On a server of one's own, what has been published by another running copy of the shop, or before this one was started
 * (src/server/expired-tags.ts), so that no page of before a change is shown: heard of before the first page, and at most
 * every two seconds after it. If the database cannot be read, the pages kept are better than none.
 */
const HEARD_TTL_MS = 2_000
let heardAt = 0
let hearing: Promise<void> | null = null

async function hearPublished(): Promise<void> {
  if (hostKeepsPages() || Date.now() - heardAt < HEARD_TTL_MS) return
  const startedAt = Date.now()
  hearing ??= import('@/server/expired-tags')
    .then(({ hearExpired }) => hearExpired())
    .then(() => {
      heardAt = startedAt
    })
    .catch(() => {})
    .finally(() => {
      hearing = null
    })
  return inTime(hearing, () => {})
}

/** Whether the request carries a staff session: signed-in staff still see the shop while it is closed. */
async function fromStaff(request: NextRequest): Promise<boolean> {
  const token = request.cookies.get(store.storageKeys.staff)?.value
  if (!token) return false
  return import('@/server/admin/session')
    .then(async ({ staffForToken }) => (await staffForToken(token)) !== null)
    .catch(() => false)
}

/**
 * The closed page (src/app/(closed)) in answer to a page load while the shop is closed: 503 with
 * Retry-After, so search engines keep the shop's pages and come back, and never kept by a cache. Null
 * when the request is answered as usual: the shop is open, the address is one an order already placed
 * needs, or a member of staff is looking. Server Actions pass and refuse for themselves.
 */
async function closedResponse(request: NextRequest): Promise<NextResponse | null> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null
  if (answersWhileClosed(request.nextUrl.pathname)) return null
  const now = new Date()
  const stored = await currentStatus()
  const status = stored && statusAt(stored, now)
  if (status?.mode !== 'closed' || (await fromStaff(request))) return null
  return NextResponse.rewrite(new URL('/closed', request.url), {
    status: 503,
    headers: { 'Retry-After': String(retryAfterSeconds(status, now)), 'Cache-Control': 'private, no-store' },
  })
}

/**
 * While one side is off the side cookie means nothing (§17.3): it is neither read nor written, and
 * a request that still carries it has it deleted, so the cookie policy's "one cookie" is true.
 */
function forgetSideCookie(request: NextRequest, response: NextResponse, scope: ShopScope): NextResponse {
  if (scope.only && request.cookies.has(store.storageKeys.side)) response.cookies.set(store.storageKeys.side, '', { path: '/', maxAge: 0 })
  return response
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  if (!readable(pathname)) return NextResponse.rewrite(new URL('/_not-found', request.url))
  await hearPublished()
  const segments = pathname.split('/').filter(Boolean)
  const first = segments[0] ?? ''
  if (first === 'admin') return adminResponse(request)
  const closedPage = await closedResponse(request)
  if (closedPage) return closedPage
  const scope = (await shopScope()) ?? MEN_ONLY
  const answer = (response: NextResponse) => forgetSideCookie(request, response, scope)
  const closed = scope.closed
  /**
   * What answers an address with no page: where an old address leads, else the 404 page. Browsers ask
   * for the redirect again each time (no-cache), since one they kept would lead round in a circle once
   * the owner changes an address back; a search engine reads the 308 as permanent all the same.
   */
  const notFoundPage = async () => {
    const to = request.method === 'GET' || request.method === 'HEAD' ? await redirectFor(`/${segments.map(decodeSegment).join('/')}`, closed) : null
    if (!to) return NextResponse.rewrite(new URL('/_not-found', request.url))
    const target = new URL(to, request.url)
    if (!target.search) target.search = request.nextUrl.search
    return NextResponse.redirect(target, { status: 308, headers: { 'Cache-Control': 'no-cache' } })
  }

  // The bare address is the home page (STITCHFORD.md §3).
  if (pathname === '/') return answer(NextResponse.next())
  if (!KNOWN_FIRST_SEGMENTS.has(first)) return answer(await notFoundPage())

  // The men's home has one address, the bare one: /men moves there for good, keeping the query.
  if (first === 'men' && segments.length === 1) {
    const target = new URL('/', request.url)
    target.search = request.nextUrl.search
    return answer(NextResponse.redirect(target, 308))
  }

  // A product, a story or a fabric of the side that is off (a row stored before the shop sold men
  // only) is an unknown address, as /women is.
  if (first === 'men' && segments.length === 2) {
    const slug = decodeSegment(segments[1]!)
    let known = await collectionSlugs()
    if (known && !known.men.has(slug)) known = await collectionSlugs(RECHECK_MS)
    if (known && !known.men.has(slug)) {
      return answer(await notFoundPage())
    }
  }

  // Nothing is ever deeper than a collection or a product, and /products is no page of its own.
  if ((first === 'men' && segments.length > 2) || (first === 'products' && segments.length !== 2)) return answer(await notFoundPage())

  if (first === 'products') {
    const slug = decodeSegment(segments[1]!)
    let known = await productSlugs()
    if (known && !known.has(slug)) known = await productSlugs(RECHECK_MS)
    if (known && !known.has(slug)) {
      return answer(await notFoundPage())
    }
    if (closed && known?.get(slug) === closed) return answer(await notFoundPage())
  }

  if (EDITORIAL_SECTIONS.has(first)) {
    const path = `/${segments.map(decodeSegment).join('/')}`
    let known = await editorialPaths()
    if (known && !known.has(path)) known = await editorialPaths(RECHECK_MS)
    if (known && !known.has(path)) {
      return answer(await notFoundPage())
    }
    if (closed && (first === 'journal' || first === 'fabrics') && known?.get(path) === closed) return answer(await notFoundPage())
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
    if (verdict === 'sign-in') return answer(NextResponse.redirect(new URL(signInHref(pathname), request.url), 307))
    if (verdict === 'not-found') {
      // An invoice keeps the plain print frame ("We can't find that invoice"); the account, the shop's 404.
      return answer(NextResponse.rewrite(new URL(first === 'invoice' ? '/invoice/unavailable' : '/_not-found', request.url)))
    }
  }
  return answer(NextResponse.next())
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
  // The pages for someone not signed in: signing in, and a forgotten password.
  const signInPage = path === ADMIN_SIGN_IN || path === ADMIN_RECOVER
  const staff = session?.found?.staff ?? null
  let goTo: string | null = null
  if (pageLoad && session && !staff && !signInPage) goTo = adminSignInHref(adminPageOf(`${pathname}${search}`))
  if (pageLoad && staff) {
    if (signInPage) goTo = safeAdminPath(request.nextUrl.searchParams.get('next'))
    else if (staff.mustChangePassword && path !== ADMIN_PASSWORD) goTo = `${ADMIN_PASSWORD}?next=${encodeURIComponent(safeAdminPath(adminPageOf(`${pathname}${search}`)))}`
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
  // A cookie whose session has ended (expired, signed out elsewhere, deactivated) is forgotten with the
  // next page. Not with a form being sent: a cookie changed there has the page read again in the answer,
  // which leaves for the sign-in, and what was typed is lost. The form says it itself (authorizeStaff).
  if (pageLoad && token && session && !session.found) response.cookies.delete(store.storageKeys.staff)
  response.headers.set('X-Robots-Tag', 'noindex, nofollow')
  return response
}

/** Whether an address can be read: one with a broken percent sign, or a null character, which the database refuses, is no page's. */
function readable(pathname: string): boolean {
  try {
    return !decodeURIComponent(pathname).includes('\0')
  } catch {
    return false
  }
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
  // 15 MB), or of the store's logo and icon: the proxy would hold each body in memory, and cut it
  // off at 10 MB. Their route handlers check the staff session themselves
  // (src/app/(admin)/admin/(office)/products/[slug]/photographs, site/photographs/upload and
  // settings/store/upload). Each is anchored with `$`, so only those three addresses skip the
  // proxy: /admin/site/photographs/uploads, or a page added under either, still gets the sign-in
  // redirect and the noindex header (tests/unit/proxy-matcher.test.ts).
  matcher: ['/((?!_next/|admin/products/[^/]+/photographs$|admin/site/photographs/upload$|admin/settings/store/upload$).*)'],
}
