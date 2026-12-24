'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react'
import type { Brand, SocialLink } from '@/lib/site/settings'
import type { Side } from '@/theme/store'
import { Drawer } from '@/ui/Drawer'
import { Icon } from '@/ui/Icon'
import { SideSwitch } from '@/ui/SideSwitch'
import { isCurrentPath, useOnlySide, useShopPathname, useSide } from '@/ui/SideSwitch/side'
import { SocialLinks } from '@/ui/SocialLinks'
import { Typeset } from '@/ui/Typeset'
import { Wordmark } from '@/ui/Wordmark'
import styles from './MobileMenu.module.css'

export interface MobileMenuEntry {
  label: string
  href: string
  /** The Sale entry, in red. */
  sale?: boolean
  /** Items in the category, shown at the right when above zero. */
  count?: number
}

export interface MobileMenuProps {
  /** Each open side's sections, in navigation order (one side only while the shop sells one). */
  sections: Partial<Record<Side, MobileMenuEntry[]>>
  /** Smaller links under the sections (Journal, WhatsApp, help). */
  links: MobileMenuEntry[]
  /** The store's pages on social media, under the smaller links. */
  social: readonly SocialLink[]
  /** The Bag (n) control for the menu bar. Request-time: render it on the server inside <Suspense>. */
  bag: ReactNode
  /** Account or Sign in, Wishlist (n) and Track an order. Request-time, like `bag`. */
  account: ReactNode
  /** The store's name, wordmark and logo (Settings, Store details). */
  brand: Brand
  /** "We deliver across India. Prices are in ₹ and include GST." (Site, Menus and footer); empty shows none. */
  regionLine: string
  className?: string
}

/**
 * The phone and tablet menu (below 1080 px) from the MMenu board: a full-height drawer from the
 * left with Close, the wordmark and Bag (n); search; the Women / Men switch, which swaps the list
 * in place and remembers the choice; the side's sections with item counts; smaller links; the
 * store's pages on social media; and
 * Account (or Sign in), Wishlist and Track an order at the foot. Uses the path, so render it
 * inside <Suspense>.
 */
export function MobileMenu({ sections, links, social, bag, account, brand, regionLine, className }: MobileMenuProps) {
  const router = useRouter()
  const pathname = useShopPathname()
  const current = useSide()
  const only = useOnlySide()
  const [open, setOpen] = useState(false)
  const [chosen, setChosen] = useState<Side | null>(null)
  const lastPath = useRef(pathname)
  const side = only ?? chosen ?? current

  // Following any link in the menu closes it.
  useEffect(() => {
    if (lastPath.current === pathname) return
    lastPath.current = pathname
    setOpen(false)
  }, [pathname])

  /** Following any link in the menu closes it, also one to the page already shown or to a section of it. */
  function closeOnLink(event: MouseEvent<HTMLElement>) {
    if ((event.target as HTMLElement).closest('a[href]')) setOpen(false)
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const q = new FormData(event.currentTarget).get('q')?.toString().trim() ?? ''
    if (!q) return
    setOpen(false)
    router.push(`/search?q=${encodeURIComponent(q)}`)
  }

  const bar = (
    <div className={styles.bar} onClick={closeOnLink}>
      <button type="button" className={styles.close} onClick={() => setOpen(false)}>
        <Icon name="close" size={18} strokeWidth={1.4} />
        Close<span className="visually-hidden"> menu</span>
      </button>
      {/* The home page is at the bare address while the shop sells one side (STITCHFORD.md §3). */}
      <Link href={only ? '/' : `/${side}`} aria-label={`${brand.name}, home`} className={styles.wordmark}>
        <Wordmark brand={brand} />
      </Link>
      <div className={styles.barEnd}>{bag}</div>
    </div>
  )

  return (
    <>
      <button
        type="button"
        className={className ? `${styles.menuButton} ${className}` : styles.menuButton}
        aria-haspopup="dialog"
        onClick={() => {
          setChosen(null)
          setOpen(true)
        }}
      >
        <Icon name="menu" size={20} strokeWidth={1.4} />
        Menu
      </button>

      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        title="Menu"
        side="left"
        width={420}
        header={bar}
        bodyClassName={styles.body}
        footerClassName={styles.footer}
        footer={
          <>
            <div onClick={closeOnLink}>{account}</div>
            {regionLine ? <p className={styles.region}>{regionLine}</p> : null}
          </>
        }
      >
        <form role="search" action="/search" className={styles.search} onSubmit={search}>
          <Icon name="search" size={18} strokeWidth={1.4} />
          <label htmlFor="menu-search" className="visually-hidden">
            Search
          </label>
          <input id="menu-search" className={styles.searchInput} type="search" name="q" placeholder="Search" autoComplete="off" enterKeyHint="search" />
        </form>

        {/* The switch only while both sides are open; with one, the sections start where it began (§4.5). */}
        {only ? null : <SideSwitch variant="full" value={side} onChange={setChosen} className={styles.switch} />}

        <nav
          aria-label={only ? 'Shop' : side === 'men' ? 'Men’s shop' : 'Women’s shop'}
          className={only ? `${styles.sections} ${styles.sectionsAlone}` : styles.sections}
          onClick={closeOnLink}
        >
          <ul>
            {(sections[side] ?? []).map((entry, index) => (
              <li key={index}>
                <Link
                  href={entry.href}
                  className={entry.sale ? `${styles.section} ${styles.sale}` : styles.section}
                  aria-current={isCurrentPath(entry.href, pathname) ? 'page' : undefined}
                >
                  <span>
                    <Typeset text={entry.label} />
                  </span>
                  {entry.count ? (
                    <span className={styles.count}>
                      {entry.count} {entry.count === 1 ? 'item' : 'items'}
                    </span>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        {links.length ? (
          <ul className={styles.links} onClick={closeOnLink}>
            {links.map((entry, index) => (
              <li key={index}>
                {entry.href.startsWith('/') ? (
                  <Link href={entry.href} className={styles.smallLink}>
                    <Typeset text={entry.label} />
                  </Link>
                ) : (
                  <a href={entry.href} className={styles.smallLink}>
                    <Typeset text={entry.label} />
                  </a>
                )}
              </li>
            ))}
          </ul>
        ) : null}

        <SocialLinks links={social} className={styles.social} />
      </Drawer>
    </>
  )
}
