'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { isSitePath } from '@/content/text'
import type { Paise } from '@/lib/money'
import type { Side } from '@/theme/store'
import { Icon } from '@/ui/Icon'
import { Price } from '@/ui/Price'
import { Selvedge } from '@/ui/Selvedge'
import { isCurrentPath, useOnlySide, useShopPathname, useSide } from '@/ui/SideSwitch/side'
import { Typeset } from '@/ui/Typeset'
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
  /** The Sale item, in red. */
  sale?: boolean
  /** Opens a panel of categories and fabrics, with a product or a photograph beside them (Site, Menus and footer). */
  panel?: { feature: MegaMenuFeature | null } | { photo: MegaMenuPhoto }
}

/** A photograph beside a panel's lists, with a line and a link; the link is null when its page is off the shop. */
export interface MegaMenuPhoto {
  image: { src: string; width: number; height: number; alt: string; position?: string }
  text: string
  link: { label: string; href: string } | null
}

export interface MegaMenuProps {
  /** The menu of each side open (one side only while the shop sells one, spec/SIDES.md §4.3). */
  sides: Partial<Record<Side, { items: MegaMenuItem[]; categories: MegaMenuLink[] }>>
  fabrics: MegaMenuLink[]
}

const OPEN_DELAY = 180
const SWITCH_DELAY = 60
const CLOSE_DELAY = 260

/**
 * The desktop navigation row (from 1080 px) with the MegaMenu board's panels. Each category is a
 * link with a separate chevron button (a disclosure: aria-expanded, aria-controls). A panel opens
 * on hover after a short delay, or with a click, Enter or Space on the chevron; it closes with
 * Esc (focus returns to the chevron), when the pointer or focus leaves, or on a press on the page
 * behind. The current section carries aria-current="page" and the thread's underline; Sale is
 * in red. Uses the path, so render it inside <Suspense>.
 */
export function MegaMenu({ sides, fabrics }: MegaMenuProps) {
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
        {items.map((item, index) => {
          const current = isCurrentPath(item.href, pathname)
          const linkClass = [styles.link, item.sale ? styles.sale : null].filter(Boolean).join(' ')
          if (!item.panel) {
            return (
              <li key={index} className={styles.item}>
                <Link href={item.href} className={linkClass} aria-current={current ? 'page' : undefined}>
                  <Typeset text={item.label} />
                </Link>
              </li>
            )
          }

          // By its place: two links may lead to the same page.
          const id = `mega-${side}-${index + 1}`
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
            <li key={index} className={styles.item} onPointerEnter={onEnter} onPointerLeave={onLeave} onBlur={onBlur} onKeyDown={onKeyDown}>
              <span className={styles.trigger}>
                <Link href={item.href} className={linkClass} aria-current={current ? 'page' : undefined} data-open={open || undefined}>
                  <Typeset text={item.label} />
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
                  </div>
                  {'photo' in item.panel ? <Photo {...item.panel.photo} /> : item.panel.feature ? <Feature feature={item.panel.feature} /> : null}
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

function Column({ id, title, links }: { id: string; title: string; links: MegaMenuLink[] }) {
  if (!links.length) return null
  return (
    // A group, not a region: the page itself may have "Shop by category" and "Shop by fabric" sections.
    <div role="group" aria-labelledby={id} className={styles.column}>
      <h2 id={id} className={styles.columnTitle}>
        {title}
      </h2>
      <ul className={styles.links}>
        {links.map((link) => (
          <li key={link.href + link.label}>
            <Link href={link.href} className={styles.panelLink}>
              <span><Typeset text={link.label} /></span>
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

/** The owner's photograph in the product's place, in the same frame. */
function Photo({ image, text, link }: MegaMenuPhoto) {
  // A wide photograph fills the upright frame by its height, so it is fetched that much wider.
  const wider = Math.max(1, image.width / image.height / (4 / 5))
  const picture = (
    <Image
      src={image.src}
      alt={image.alt}
      width={image.width}
      height={image.height}
      sizes={`(min-width: 1280px) ${Math.ceil(232 * wider)}px, ${Math.ceil(160 * wider)}px`}
      style={image.position ? { objectPosition: image.position } : undefined}
    />
  )
  return (
    <div className={styles.feature}>
      {link ? (
        <PanelLink href={link.href} hidden className={styles.featureImage}>
          {picture}
        </PanelLink>
      ) : (
        <span className={styles.featureImage}>{picture}</span>
      )}
      <div className={styles.featureText}>
        <span className={styles.featureName}>
          <Typeset text={text} />
        </span>
        {link ? (
          <PanelLink href={link.href} className={styles.featureLink}>
            <Typeset text={link.label} />
          </PanelLink>
        ) : null}
      </div>
    </div>
  )
}

/** A page of the shop as <Link>, any other address as <a>; `hidden` for a picture whose link is written beside it. */
function PanelLink({ href, hidden = false, className, children }: { href: string; hidden?: boolean; className?: string; children: ReactNode }) {
  const props = { href, className, ...(hidden ? { tabIndex: -1, 'aria-hidden': true } : null) }
  return isSitePath(href) ? <Link {...props}>{children}</Link> : <a {...props}>{children}</a>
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
        <span className={styles.featureName}>
          <Typeset text={feature.name} />
        </span>
        <span className={styles.featureFabric}>
          <Typeset text={feature.fabricLine} />
        </span>
        <Price amount={feature.price} was={feature.was} className={styles.featurePrice} />
        <Link href={feature.href} className={styles.featureLink}>
          <Typeset text={`Shop ${short}`} />
        </Link>
      </div>
    </div>
  )
}
