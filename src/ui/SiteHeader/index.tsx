import Link from 'next/link'
import { unstable_rethrow } from 'next/navigation'
import { cache, Suspense } from 'react'
import { getBagCount } from '@/server/cart'
import { getCategories, getFabrics, listProducts, type ProductCardData } from '@/server/catalog'
import { getSignedInUser } from '@/server/session'
import { getWishlist } from '@/server/wishlist'
import { store, type Side } from '@/theme/store'
import { AccountButton } from '@/ui/AccountButton'
import { BagButton } from '@/ui/BagDrawer'
import { Icon } from '@/ui/Icon'
import { MegaMenu, type MegaMenuFeature, type MegaMenuItem, type MegaMenuLink } from '@/ui/MegaMenu'
import { MobileMenu, type MobileMenuEntry } from '@/ui/MobileMenu'
import { SearchButton, SearchDialog, type SearchCategory } from '@/ui/SearchDialog'
import { Selvedge } from '@/ui/Selvedge'
import { HomeSideSwitch, SideHomeLink, SideSwitch } from '@/ui/SideSwitch'
import { WishlistSync } from '@/ui/WishlistButton'
import { CurrentPageLink } from './CurrentPageLink'
import { MenuSignInLink } from './MenuSignInLink'
import styles from './SiteHeader.module.css'

const SIDES: Side[] = ['women', 'men']

const SERVICES: MegaMenuLink[] = [
  { label: 'Complimentary sleeve and hem alterations', href: '/services/fittings#alterations' },
  { label: 'Book a fitting', href: '/services/fittings#book' },
  { label: 'Repairs', href: '/services/fittings#repairs' },
]

/** "Track an order" goes where the footer's Client services column sends it (store.ts). */
const FOOTER_LINKS: readonly { label: string; href: string }[] = store.footer.columns.flatMap(
  (column): readonly { label: string; href: string }[] => column.links,
)
const TRACK_ORDER_HREF = FOOTER_LINKS.find((link) => link.label === 'Track an order')?.href ?? '/track'

const MENU_LINKS: MobileMenuEntry[] = [
  { label: 'Journal', href: '/journal' },
  { label: 'Gift cards', href: '/gift-cards' },
  { label: 'Book a fitting', href: '/services/fittings#book' },
  { label: 'Chat on WhatsApp', href: store.clientServices.whatsappHref },
  { label: 'Contact us', href: '/help/contact' },
  { label: 'Returns & exchanges', href: '/help/returns' },
]

function toFeature(card: ProductCardData | undefined): MegaMenuFeature | null {
  if (!card) return null
  return {
    href: card.href,
    name: card.name,
    fabricLine: card.fabricLine,
    price: card.price,
    was: card.compareAtPrice,
    image: card.image,
  }
}

/**
 * Everything the header shows that comes from the catalogue: navigation with category counts,
 * fabrics, a featured piece for each category's panel, and the search dialog's suggestions.
 * All cached reads, so the header is part of each page's static shell.
 */
async function headerData() {
  const [fabrics, newIn, ...sideData] = await Promise.all([
    getFabrics(),
    listProducts({ isNew: true, limit: 3 }),
    ...SIDES.map(async (side) => {
      const categories = await getCategories(side)
      const [fallback, ...features] = await Promise.all([
        listProducts({ side, isNew: true, limit: 1 }),
        ...categories.map((c) => (c.count > 0 ? listProducts({ side, category: c.slug, limit: 1 }) : Promise.resolve([]))),
      ])
      return { side, categories, fallback: fallback[0], features: features.map((list) => list[0]) }
    }),
  ])

  const sides = {} as Record<Side, { items: MegaMenuItem[]; categories: MegaMenuLink[] }>
  const sections = {} as Record<Side, MobileMenuEntry[]>
  const searchCategories: SearchCategory[] = []

  for (const { side, categories, fallback, features } of sideData) {
    const counts = new Map(categories.map((c) => [`/${side}/${c.slug}`, c.count]))
    const featureFor = new Map(categories.map((c, index) => [`/${side}/${c.slug}`, toFeature(features[index] ?? fallback)]))

    sides[side] = {
      categories: categories.map((c) => ({ label: c.name, href: `/${side}/${c.slug}`, count: c.count })),
      items: store.nav[side].map((item) => ({
        label: item.label,
        href: item.href,
        sale: 'emphasis' in item && item.emphasis === 'sale',
        panel: counts.has(item.href) ? { feature: featureFor.get(item.href) ?? null } : undefined,
      })),
    }

    sections[side] = store.nav[side]
      .filter((item) => item.href !== '/journal')
      .map((item) => ({
        label: item.label,
        href: item.href,
        sale: 'emphasis' in item && item.emphasis === 'sale',
        count: counts.get(item.href),
      }))

    const owner = side === 'men' ? 'Men’s' : 'Women’s'
    for (const c of categories) {
      if (c.count > 0) searchCategories.push({ label: `${owner} ${c.name.toLowerCase()}`, href: `/${side}/${c.slug}`, count: c.count })
    }
  }

  return {
    sides,
    sections,
    fabrics: [
      ...fabrics.map((f) => ({ label: f.name, href: `/fabrics/${f.slug}` })),
      { label: 'All fabrics', href: '/fabrics' },
    ],
    search: {
      categories: searchCategories,
      fabrics: fabrics.map((f) => ({ name: f.name, href: `/fabrics/${f.slug}`, swatch: f.swatchImage })),
      newIn,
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
export async function SiteHeader() {
  const data = await headerData()

  return (
    <header className={styles.header}>
      <Selvedge />
      <div className={styles.announcement}>
        <p className={styles.announceLong}>
          <span>{store.announcement.text}</span>
          <Link href={store.announcement.link.href}>{store.announcement.link.label}</Link>
        </p>
        <p className={styles.announceShort}>{store.announcement.shortText}</p>
      </div>

      <div className={styles.bar}>
        <div className={styles.start}>
          <div className={styles.desktopOnly}>
            <Suspense fallback={<SideSwitchPlaceholder />}>
              <SideSwitch />
            </Suspense>
          </div>
          <div className={styles.phoneOnly}>
            <Suspense fallback={<MenuButtonPlaceholder />}>
              <MobileMenu
                sections={data.sections}
                links={MENU_LINKS}
                bag={
                  <Suspense fallback={<BagButton count={null} mode="link" />}>
                    <BagCount mode="link" />
                  </Suspense>
                }
                account={
                  <Suspense fallback={<MenuAccountLinks signedIn={false} wishlistCount={0} />}>
                    <MenuAccount />
                  </Suspense>
                }
              />
            </Suspense>
          </div>
        </div>

        <Suspense
          fallback={
            <Link href="/" aria-label={`${store.name}, home`} className={styles.wordmark}>
              {store.wordmark}
            </Link>
          }
        >
          <SideHomeLink className={styles.wordmark} />
        </Suspense>

        <div className={styles.end}>
          <SearchButton />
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
        <Suspense fallback={<NavPlaceholder items={data.sides.women.items} />}>
          <MegaMenu sides={data.sides} fabrics={data.fabrics} services={SERVICES} />
        </Suspense>
      </div>

      <Suspense fallback={null}>
        <HomeSideSwitch className={styles.homeSwitch} />
      </Suspense>

      <Suspense fallback={null}>
        <SearchDialog categories={data.search.categories} fabrics={data.search.fabrics} newIn={data.search.newIn} />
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

async function MenuAccount() {
  const [user, saved] = await Promise.all([settled(getSignedInUser()), settled(wishlist())])
  if (!user.ok || !saved.ok) return <MenuAccountLinks signedIn={false} wishlistCount={0} />
  return <MenuAccountLinks signedIn={Boolean(user.value)} wishlistCount={saved.value.length} />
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

function MenuAccountLinks({ signedIn, wishlistCount }: { signedIn: boolean; wishlistCount: number }) {
  return (
    <div className={styles.menuAccount}>
      {signedIn ? <Link href="/account">Account</Link> : <MenuSignInLink />}
      <Link href="/wishlist">{wishlistCount ? `Wishlist (${wishlistCount})` : 'Wishlist'}</Link>
      <Link href={TRACK_ORDER_HREF}>Track an order</Link>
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
        {items.map((item) => (
          <li key={item.href}>
            <Link href={item.href} className={item.sale ? styles.sale : undefined}>
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
