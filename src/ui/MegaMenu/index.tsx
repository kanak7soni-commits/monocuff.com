'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent } from 'react'
import type { Paise } from '@/lib/money'
import type { Side } from '@/theme/store'
import { Icon } from '@/ui/Icon'
import { Price } from '@/ui/Price'
import { Selvedge } from '@/ui/Selvedge'
import { isCurrentPath, useOnlySide, useShopPathname, useSide } from '@/ui/SideSwitch/side'
import styles from './MegaMenu.module.css'

export { isCurrentPath } from '@/ui/SideSwitch/side'

export interface MegaMenuLink {
  label: string
  href: string
  /** Items in the category, shown after the label when above zero. */
  count?: number
}

export interface MegaMenuFeature {
  href: string
  name: string
  fabricLine: string
  price: Paise
  was: Paise | null
  image: { src: string; width: number; height: number; alt: string }
}

export interface MegaMenuItem {
  label: string
  href: string
  /** The Sale item, in madder. */
  sale?: boolean
  /** Category items open a panel; its feature tile shows a piece from that category. */
  panel?: { feature: MegaMenuFeature | null }
}

export interface MegaMenuProps {
  /** The menu of each side open (one side only while the shop sells one, spec/SIDES.md §4.3). */
  sides: Partial<Record<Side, { items: MegaMenuItem[]; categories: MegaMenuLink[] }>>
  fabrics: MegaMenuLink[]
  services: MegaMenuLink[]
}

const OPEN_DELAY = 180
const SWITCH_DELAY = 60
const CLOSE_DELAY = 260

/**
 * The desktop navigation row (from 1080 px) with the MegaMenu board's panels. Each category is a
 * link with a separate chevron button (a disclosure: aria-expanded, aria-controls). A panel opens
 * on hover after a short delay, or with a click, Enter or Space on the chevron; it closes with
 * Esc (focus returns to the chevron), when the pointer or focus leaves, or on a press on the page
 * behind. The current section carries aria-current="page" and a madder underline; Sale is in
 * madder. Uses the path, so render it inside <Suspense>.
 */
export function MegaMenu({ sides, fabrics, services }: MegaMenuProps) {
  const side = useSide()
  const only = useOnlySide()
  const pathname = useShopPathname()
  const [openId, setOpenId] = useState<string | null>(null)
  const openRef = useRef<string | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const navRef = useRef<HTMLElement>(null)
  const lastPath = useRef(pathname)
  const { items, categories } = sides[side] ?? { items: [], categories: [] }

  function setOpen(id: string | null) {
    openRef.current = id
    setOpenId(id)
  }

  /** Closes the panel only if it is still the one given (a later hover may have moved on). */
  function closeIf(id: string) {
    if (openRef.current === id) setOpen(null)
  }

  function later(fn: () => void, ms: number) {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(fn, ms)
  }

  function close() {
    window.clearTimeout(timer.current)
    setOpen(null)
  }

  // A new page, or the other side, closes the panel.
  useEffect(() => {
    if (lastPath.current === pathname) return
    lastPath.current = pathname
    window.clearTimeout(timer.current)
    openRef.current = null
    setOpenId(null)
  }, [pathname])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  // Esc closes a panel opened by hover too, wherever focus is.
  useEffect(() => {
    if (!openId) return
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape') return
      const button = navRef.current?.querySelector<HTMLButtonElement>(`[aria-controls="${openId}"]`)
      const focusInside = button?.closest('li')?.contains(document.activeElement)
      window.clearTimeout(timer.current)
      openRef.current = null
      setOpenId(null)
      if (focusInside) button?.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [openId])

  return (
    // "Shop" while the shop sells one side: the side's name only told the sides apart (§3).
    <nav ref={navRef} aria-label={only ? 'Shop' : side === 'men' ? 'Men’s shop' : 'Women’s shop'} className={styles.nav}>
      <ul className={styles.list}>
        {items.map((item) => {
          const current = isCurrentPath(item.href, pathname)
          const linkClass = [styles.link, item.sale ? styles.sale : null].filter(Boolean).join(' ')
          if (!item.panel) {
            return (
              <li key={item.href} className={styles.item}>
                <Link href={item.href} className={linkClass} aria-current={current ? 'page' : undefined}>
                  {item.label}
                </Link>
              </li>
            )
          }

          const id = `mega-${side}-${item.href.split('/').pop()}`
          const open = openId === id

          const onEnter = (event: PointerEvent) => {
            if (event.pointerType !== 'mouse') return
            later(() => setOpen(id), openRef.current ? SWITCH_DELAY : OPEN_DELAY)
          }
          const onLeave = (event: PointerEvent) => {
            if (event.pointerType !== 'mouse') return
            later(() => closeIf(id), CLOSE_DELAY)
          }
          const onBlur = (event: FocusEvent<HTMLLIElement>) => {
            if (!event.currentTarget.contains(event.relatedTarget)) closeIf(id)
          }
          const onKeyDown = (event: KeyboardEvent<HTMLLIElement>) => {
            if (event.key !== 'Escape' || !open) return
            event.stopPropagation()
            close()
            event.currentTarget.querySelector<HTMLButtonElement>('button[aria-controls]')?.focus()
          }

          return (
            <li key={item.href} className={styles.item} onPointerEnter={onEnter} onPointerLeave={onLeave} onBlur={onBlur} onKeyDown={onKeyDown}>
              <span className={styles.trigger}>
                <Link href={item.href} className={linkClass} aria-current={current ? 'page' : undefined} data-open={open || undefined}>
                  {item.label}
                </Link>
                <button
                  type="button"
                  className={styles.chevron}
                  aria-expanded={open}
                  aria-controls={id}
                  aria-label={`${item.label} menu`}
                  onClick={() => {
                    window.clearTimeout(timer.current)
                    setOpen(open ? null : id)
                  }}
                >
                  <Icon name="chevron-down" size={11} strokeWidth={1.4} className={styles.chevronIcon} />
                </button>
              </span>
              <div id={id} className={styles.panel} hidden={!open}>
                <Selvedge />
                <div className={styles.panelInner}>
                  <div className={styles.columns}>
                    <Column id={`${id}-categories`} title="Shop by category" links={categories} />
                    <Column id={`${id}-fabrics`} title="Shop by fabric" links={fabrics} />
                    <Column id={`${id}-services`} title="Services" links={services} nowrap />
                  </div>
                  {item.panel.feature ? <Feature feature={item.panel.feature} /> : null}
                </div>
              </div>
            </li>
          )
        })}
      </ul>
      {openId ? <div className={styles.scrim} aria-hidden="true" onClick={close} /> : null}
    </nav>
  )
}

function Column({ id, title, links, nowrap = false }: { id: string; title: string; links: MegaMenuLink[]; nowrap?: boolean }) {
  return (
    // A group, not a region: the page itself may have "Shop by category" and "Shop by fabric" sections.
    <div role="group" aria-labelledby={id} className={nowrap ? `${styles.column} ${styles.fixed}` : styles.column}>
      <h2 id={id} className={styles.columnTitle}>
        {title}
      </h2>
      <ul className={styles.links}>
        {links.map((link) => (
          <li key={link.href + link.label}>
            <Link href={link.href} className={styles.panelLink}>
              <span>{link.label}</span>
              {link.count ? (
                <span className={`num ${styles.count}`}>
                  {link.count}
                  <span className="visually-hidden"> {link.count === 1 ? 'item' : 'items'}</span>
                </span>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Feature({ feature }: { feature: MegaMenuFeature }) {
  const short = feature.name.replace(/^The /, 'the ')
  return (
    <div className={styles.feature}>
      <Link href={feature.href} tabIndex={-1} aria-hidden="true" className={styles.featureImage}>
        <Image
          src={feature.image.src}
          alt={feature.image.alt}
          width={feature.image.width}
          height={feature.image.height}
          sizes="(min-width: 1280px) 232px, 160px"
        />
      </Link>
      <div className={styles.featureText}>
        <span className={styles.featureName}>{feature.name}</span>
        <span className={styles.featureFabric}>{feature.fabricLine}</span>
        <Price amount={feature.price} was={feature.was} className={styles.featurePrice} />
        <Link href={feature.href} className={styles.featureLink}>
          See {short}
        </Link>
      </div>
    </div>
  )
}
