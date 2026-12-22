import Link from 'next/link'
import { unstable_rethrow } from 'next/navigation'
import { cache, Suspense } from 'react'
import { getBagCount } from '@/server/cart'
import { getCategories, getFabrics, listProducts, type ProductCardData } from '@/server/catalog'
import { getSignedInUser } from '@/server/session'
import { searchesThatFind } from '@/server/listing'
import { getAnnouncement, getDocument, getSettings } from '@/server/site'
import { getShopScope } from '@/server/site/sides'
import { getStandingCollection } from '@/server/standing-collections'
import { getWishlist } from '@/server/wishlist'
import { editorialImage } from '@/lib/images'
import { sentenceName } from '@/lib/listing'
import { linksOn } from '@/lib/site/menus'
import { brandOf, derivedSettings, type MenuPanel, type SiteNavItem, type SiteSettings } from '@/lib/site/settings'
import type { ShopScope } from '@/lib/sides'
import type { Side } from '@/theme/store'
import { AccountButton } from '@/ui/AccountButton'
import { AnnouncementBar } from '@/ui/AnnouncementBar'
import { BagButton } from '@/ui/BagDrawer'
import { Icon } from '@/ui/Icon'
import { MegaMenu, type MegaMenuFeature, type MegaMenuItem, type MegaMenuLink } from '@/ui/MegaMenu'
import { MobileMenu, type MobileMenuEntry } from '@/ui/MobileMenu'
import { SearchButton, SearchDialog, type SearchCategory } from '@/ui/SearchDialog'
import { Selvedge } from '@/ui/Selvedge'
import { Wordmark } from '@/ui/Wordmark'
import { HomeSideSwitch, SideHomeLink, SideSwitch } from '@/ui/SideSwitch'
import { WishlistSync } from '@/ui/WishlistButton'
import { CurrentPageLink } from './CurrentPageLink'
import { MenuSignInLink } from './MenuSignInLink'
import styles from './SiteHeader.module.css'

/** "Track an order" goes where the footer's Customer care column sends it (Site, Menus and footer). */
function trackOrderHref(menus: SiteSettings['menus']): string {
  return menus.footer.columns.flatMap((column) => column.links).find((link) => link.label === 'Track an order')?.href ?? '/track'
}

function toFeature(card: ProductCardData | undefined): MegaMenuFeature | null {
  if (!card) return null
  return {
    href: card.href,
    name: card.name,
    fabricLine: card.fabricLine,
    price: card.price,
    was: card.priorPrice,
    image: card.image,
  }
}

/** The panel a link opens: as the owner set it; otherwise the automatic one for a category and none for any other link. */
function panelOf(item: SiteNavItem, isCategory: boolean): MenuPanel {
  return item.panel ?? { kind: isCategory ? 'auto' : 'none' }
}

/**
 * Everything the header shows that comes from the catalogue and the menus (Site, Menus and footer):
 * navigation with category counts, fabrics, a featured piece for each category's panel, and the
 * search dialog's suggestions. All cached reads, so the header is part of each page's static shell,
 * and a menu changed in the office shows at once (its tag expires the shell).
 */
async function headerData(menus: SiteSettings['menus'], scope: ShopScope) {
  // The catalogue in the shop's scope: the live one, or the proposed one in the office's preview of
  // a side turned off or on (spec/SIDES.md §20.8). Only the sides open are read and sent: a side that
  // is off has no menu, categories or search rows (§4.3, §4.6).
  const chosenSlugs = menus.nav.men.flatMap((item) => (item.panel?.kind === 'product' ? [item.panel.slug] : []))
  const newInCollection = await getStandingCollection('new-in')
  const [{ pictures }, chosen, fabrics, newIn, popular, ...sideData] = await Promise.all([
    getDocument('collections'),
    chosenSlugs.length ? listProducts({ slugs: chosenSlugs }, scope) : Promise.resolve([]),
    getFabrics(scope),
    newInCollection.hidden ? Promise.resolve([]) : listProducts({ isNew: true, limit: 3 }, scope),
    // Popular searches that find nothing in the shop as it is are not offered (§4.6). While both sides
    // are open the list is as the editor set it, as it always was.
    scope.only ? searchesThatFind(menus.popularSearches, scope) : Promise.resolve(menus.popularSearches),
    ...scope.open.map(async (side) => {
      const categories = await getCategories(side, scope)
      const [fallback, ...features] = await Promise.all([
        listProducts({ side, isNew: true, limit: 1 }, scope),
        ...categories.map((c) => (c.count > 0 ? listProducts({ side, category: c.slug, limit: 1 }, scope) : Promise.resolve([]))),
      ])
      return { side, categories, fallback: fallback[0], features: features.map((list) => list[0]) }
    }),
  ])

  const sides = {} as Partial<Record<Side, { items: MegaMenuItem[]; categories: MegaMenuLink[] }>>
  const sections = {} as Partial<Record<Side, MobileMenuEntry[]>>
  const searchCategories: SearchCategory[] = []
  /** The number of items beside a category, while the owner shows them. */
  const shownCount = (count: number | undefined) => (menus.itemCounts ? count : undefined)

  for (const { side, categories, fallback, features } of sideData) {
    const counts = new Map(categories.map((c) => [`/${side}/${c.slug}`, c.count]))
    const featureFor = new Map(categories.map((c, index) => [`/${side}/${c.slug}`, toFeature(features[index] ?? fallback)]))

    const names = new Map(categories.map((c) => [`/${side}/${c.slug}`, c]))

    // The collection's own picture (Site, Collections), or the product or photograph beside the panel's lists. A chosen product that is not on sale gives its place to the automatic one.
    const panelFor = (item: SiteNavItem): MegaMenuItem['panel'] => {
      const panel = panelOf(item, counts.has(item.href))
      if (panel.kind === 'none') return undefined
      if (panel.kind === 'photo') return { photo: { image: { ...panel.photo, ...editorialImage(panel.photo) }, text: panel.text, link: panel.link.href ? panel.link : null } }
      const picture = panel.kind === 'auto' ? pictures?.[item.href.slice(1)] : undefined
      if (picture) return { photo: { image: { ...picture, ...editorialImage(picture) }, text: names.get(item.href)?.name ?? item.label, link: { label: `Shop ${sentenceName(names.get(item.href) ?? { name: item.label })}`, href: item.href } } }
      const own = panel.kind === 'product' ? toFeature(chosen.find((card) => card.slug === panel.slug)) : null
      return { feature: own ?? featureFor.get(item.href) ?? toFeature(fallback) }
    }

    sides[side] = {
      // An empty category waits for its first product.
      categories: categories.filter((c) => c.count > 0).map((c) => ({ label: c.name, href: `/${side}/${c.slug}`, count: shownCount(c.count) })),
      items: linksOn('computers', menus.nav[side]).map((item) => ({
        label: item.label,
        href: item.href,
        sale: item.emphasis === 'sale',
        panel: panelFor(item),
      })),
    }

    sections[side] = linksOn('phones', menus.nav[side]).map((item) => ({
      label: item.label,
      href: item.href,
      sale: item.emphasis === 'sale',
      count: shownCount(counts.get(item.href)),
    }))

    // "Men’s linen shirts" while both sides are open; "Linen shirts" with one, where the side's
    // name only told the sides apart (§3).
    const owner = side === 'men' ? 'Men’s' : 'Women’s'
    for (const c of categories) {
      if (c.count > 0) {
        searchCategories.push({ label: scope.only ? c.name : `${owner} ${c.name.toLowerCase()}`, href: `/${side}/${c.slug}`, count: shownCount(c.count), searchWords: c.searchWords })
      }
    }
  }

  return {
    sides,
    sections,
    // None on the shop, no column (the Fabrics section hidden, or every fabric).
    fabrics: fabrics.length ? [...fabrics.map((f) => ({ label: f.name, href: `/fabrics/${f.slug}` })), { label: 'All fabrics', href: '/fabrics' }] : [],
    popularSearches: popular,
    search: {
      categories: searchCategories,
      fabrics: fabrics.map((f) => ({ name: f.name, href: `/fabrics/${f.slug}`, swatch: f.swatchImage })),
      newIn,
      newInName: newInCollection.name,
    },
  }
}

/**
 * The shop header from the boards. The selvedge, the announcement, then from 1080 px the header
 * row (Women / Men, the wordmark, Search, Account, Wishlist, Bag (n)) and the navigation row with
 * its panels; below 1080 px the phone header (Menu, wordmark, search, Bag (n)), with the Women /
 * Men switch under it on the two side home pages. The bag count, wishlist count and signed-in
 * state are request-time and stream in behind placeholders of exactly the same size.
 */
export async function SiteHeader({ scope: given, menus }: { scope?: ShopScope; menus?: SiteSettings['menus'] } = {}) {
  const [stored, announcement, live] = await Promise.all([getSettings(), getAnnouncement(), getShopScope()])
  const settings = menus ? { ...stored, menus } : stored
  const scope = given ?? live
  const data = await headerData(settings.menus, scope)
  // While the shop sells one side (spec/SIDES.md §4.2): no Women / Men switch, Search takes its place
  // at the start of the row (200 px), and the wordmark is a plain link to that side's home in the
  // static shell. With both open the header is exactly as built.
  const only = scope.only
  const shown: Side = only ?? 'men'
  const brand = brandOf(settings)
  const { whatsappHref, phoneHref } = derivedSettings(settings)
  const trackHref = trackOrderHref(settings.menus)
  const menuLinks: MobileMenuEntry[] = linksOn('phones', settings.menus.menuLinks).map(({ label, href }) => ({ label, href }))

  return (
    <header className={styles.header}>
      <Selvedge />
      <AnnouncementBar announcement={announcement} />

      <div className={styles.bar}>
        <div className={styles.start}>
          <div className={styles.desktopOnly}>
            {only ? (
              <SearchButton className={styles.startSearch} />
            ) : (
              <Suspense fallback={<SideSwitchPlaceholder />}>
                <SideSwitch />
              </Suspense>
            )}
          </div>
          <div className={styles.phoneOnly}>
            <Suspense fallback={<MenuButtonPlaceholder />}>
              <MobileMenu
                sections={data.sections}
                links={menuLinks}
                social={settings.menus.social}
                brand={brand}
                regionLine={settings.menus.footer.regionLine}
                bag={
                  <Suspense fallback={<BagButton count={null} mode="link" />}>
                    <BagCount mode="link" />
                  </Suspense>
                }
                account={
                  <Suspense fallback={<MenuAccountLinks signedIn={false} wishlistCount={0} trackHref={trackHref} />}>
                    <MenuAccount trackHref={trackHref} />
                  </Suspense>
                }
              />
            </Suspense>
          </div>
        </div>

        {only ? (
          <Link href="/" aria-label={`${brand.name}, home`} className={styles.wordmark}>
            <Wordmark brand={brand} />
          </Link>
        ) : (
          <Suspense
            fallback={
              <Link href="/" aria-label={`${brand.name}, home`} className={styles.wordmark}>
                <Wordmark brand={brand} />
              </Link>
            }
          >
            <SideHomeLink brand={brand} className={styles.wordmark} />
          </Suspense>
        )}

        <div className={styles.end}>
          {/* With one side, the field from 1080 px is at the start of the row; here, the icon below 1080 px only. */}
          {only ? (
            <div className={styles.phoneOnly}>
              <SearchButton />
            </div>
          ) : (
            <SearchButton />
          )}
          <div className={`${styles.desktopOnly} ${styles.textLinks}`}>
            <Suspense fallback={<Link href="/account">Account</Link>}>
              <Account />
            </Suspense>
            <Suspense fallback={<WishlistLink count={0} />}>
              <WishlistCount />
            </Suspense>
          </div>
          <Suspense fallback={<BagButton count={null} />}>
            <BagCount />
          </Suspense>
        </div>
      </div>

      <div className={styles.desktopOnly}>
        <Suspense fallback={<NavPlaceholder items={data.sides[shown]?.items ?? []} />}>
          <MegaMenu sides={data.sides} fabrics={data.fabrics} />
        </Suspense>
      </div>

      {/* The phone switch under the header on the two homes, while both sides are open (§4.4). */}
      {only ? null : (
        <Suspense fallback={null}>
          <HomeSideSwitch className={styles.homeSwitch} />
        </Suspense>
      )}

      <Suspense fallback={null}>
        <SearchDialog
          categories={data.search.categories}
          fabrics={data.search.fabrics}
          newIn={data.search.newIn}
          newInName={data.search.newInName}
          words={{ brand, popularSearches: data.popularSearches, hours: settings.contact.clientServices.hours, phone: settings.contact.clientServices.phone, phoneHref, whatsappHref }}
        />
      </Suspense>
    </header>
  )
}

/* ───────────── Request-time pieces (each inside its own Suspense boundary) ───────────── */

/* The header and the phone menu both show the bag count and the wishlist: one query each per request. */
const bagCount = cache(() => getBagCount())
const wishlist = cache(() => getWishlist())

/**
 * The header is on every page, so a read that fails (the database out of reach for a moment)
 * must not take the page down with it: each piece then shows the placeholder it streams in
 * behind, and the page itself carries on.
 */
async function settled<T>(read: Promise<T>): Promise<{ ok: true; value: T } | { ok: false }> {
  try {
    return { ok: true, value: await read }
  } catch (error) {
    // Next.js's own signals (a prerender ending before the cookies are known) are not failures.
    unstable_rethrow(error)
    console.error('[header] could not read the shopper’s bag, wishlist or account', error)
    return { ok: false }
  }
}

async function BagCount({ mode }: { mode?: 'auto' | 'link' }) {
  const count = await settled(bagCount())
  return <BagButton count={count.ok ? count.value : null} mode={mode} />
}

async function Account() {
  const user = await settled(getSignedInUser())
  if (!user.ok) return <Link href="/account">Account</Link>
  return <AccountButton signedIn={Boolean(user.value)} firstName={firstNameOf(user.value?.name)} />
}

/** The Wishlist link, and the viewer's saved products for every heart on the page (search results, cards). */
async function WishlistCount() {
  const items = await settled(wishlist())
  if (!items.ok) return <WishlistLink count={0} />
  return (
    <>
      <WishlistLink count={items.value.length} current />
      <WishlistSync productIds={items.value.map((item) => item.productId)} />
    </>
  )
}

async function MenuAccount({ trackHref }: { trackHref: string }) {
  const [user, saved] = await Promise.all([settled(getSignedInUser()), settled(wishlist())])
  if (!user.ok || !saved.ok) return <MenuAccountLinks signedIn={false} wishlistCount={0} trackHref={trackHref} />
  return <MenuAccountLinks signedIn={Boolean(user.value)} wishlistCount={saved.value.length} trackHref={trackHref} />
}

function firstNameOf(name: string | null | undefined): string | null {
  return name?.trim().split(/\s+/)[0] || null
}

/** `current`: inside the request-time boundary, the link is marked as the page when it is (Wishlist board). */
function WishlistLink({ count, current = false }: { count: number; current?: boolean }) {
  const label = count ? `Wishlist, ${count} ${count === 1 ? 'item' : 'items'}` : undefined
  if (current) {
    return (
      <CurrentPageLink href="/wishlist" aria-label={label}>
        Wishlist
      </CurrentPageLink>
    )
  }
  return (
    <Link href="/wishlist" aria-label={label}>
      Wishlist
    </Link>
  )
}

function MenuAccountLinks({ signedIn, wishlistCount, trackHref }: { signedIn: boolean; wishlistCount: number; trackHref: string }) {
  return (
    <div className={styles.menuAccount}>
      {signedIn ? <Link href="/account">Account</Link> : <MenuSignInLink />}
      <Link href="/wishlist">{wishlistCount ? `Wishlist (${wishlistCount})` : 'Wishlist'}</Link>
      <Link href={trackHref}>Track an order</Link>
    </div>
  )
}

/* ───────────── Placeholders with the same size as what replaces them ───────────── */

function SideSwitchPlaceholder() {
  return (
    <div role="group" aria-label="Shop for" className={styles.switchPlaceholder}>
      <Link href="/women">Women</Link>
      <Link href="/men">Men</Link>
    </div>
  )
}

function MenuButtonPlaceholder() {
  return (
    <span className={styles.menuPlaceholder} aria-hidden="true">
      <Icon name="menu" size={20} strokeWidth={1.4} />
      Menu
    </span>
  )
}

/** The navigation row without the current-section mark or panels, for the moment before the path is known. */
function NavPlaceholder({ items }: { items: MegaMenuItem[] }) {
  return (
    <nav aria-label="Shop" className={styles.navPlaceholder}>
      <ul>
        {items.map((item, index) => (
          <li key={index}>
            <Link href={item.href} className={item.sale ? styles.sale : undefined}>
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
