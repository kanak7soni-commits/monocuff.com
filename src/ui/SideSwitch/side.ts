'use client'

import { usePathname } from 'next/navigation'
import { createContext, createElement, useContext, useSyncExternalStore, type ReactNode } from 'react'
import { store, type Side } from '@/theme/store'

/*
 * Which side of the shop (Women or Men) the shopper is in. The path decides on side pages
 * (/women…, /men…); on neutral pages (bag, search, product pages, help) the side last browsed,
 * remembered in the side cookie (store.storageKeys.side), decides; Women by default.
 *
 * Calls usePathname, so a component using it must sit inside a <Suspense> boundary when it can
 * render under a route whose dynamic params are only known at request time.
 */

export const SIDE_COOKIE = store.storageKeys.side
const ONE_YEAR = 365 * 86_400

export function sideFromPath(pathname: string | null | undefined): Side | null {
  const match = pathname ? /^\/(women|men)(?:\/|$)/.exec(pathname) : null
  return match ? (match[1] as Side) : null
}

/** True on the two side home pages, /women and /men. */
export function isSideHome(pathname: string | null | undefined): boolean {
  return pathname === '/women' || pathname === '/men'
}

/** True when the path is the navigation item's page or below it (the desktop row and the phone menu agree). */
export function isCurrentPath(href: string, pathname: string | null | undefined): boolean {
  if (!pathname) return false
  return pathname === href || pathname.startsWith(`${href}/`)
}

const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function readRemembered(): Side | null {
  const match = new RegExp(`(?:^|;\\s*)${SIDE_COOKIE}=(women|men)(?:;|$)`).exec(document.cookie)
  return match ? (match[1] as Side) : null
}

/** Writes the cookie in the browser too, so the header follows at once (setSideAction also sets it). */
export function rememberSide(side: Side) {
  if (readRemembered() === side) return
  document.cookie = `${SIDE_COOKIE}=${side}; path=/; max-age=${ONE_YEAR}; samesite=lax`
  for (const listener of listeners) listener()
}

/** The side remembered in this browser, or null before hydration and when none is set. */
export function useRememberedSide(): Side | null {
  return useSyncExternalStore(subscribe, readRemembered, () => null)
}

/*
 * The 404 page is one page served at every unknown address, so its HTML cannot know the address
 * it is shown at. Inside <DeferPath> the header renders as on a neutral page first (on the server
 * and while the page hydrates, so the two agree) and then follows the address in the browser.
 * Without this, attributes such as aria-pressed and aria-current would keep whatever the cached
 * HTML said, because hydration does not correct attributes.
 */
const DeferPathContext = createContext(false)

export function DeferPath({ children }: { children: ReactNode }) {
  return createElement(DeferPathContext.Provider, { value: true }, children)
}

const subscribeNothing = () => () => {}

/** usePathname(), or null inside <DeferPath> until the page has hydrated. */
export function useShopPathname(): string | null {
  const pathname = usePathname()
  const defer = useContext(DeferPathContext)
  const hydrated = useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  )
  return defer && !hydrated ? null : pathname
}

export function useSide(): Side {
  const pathname = useShopPathname()
  const remembered = useRememberedSide()
  return sideFromPath(pathname) ?? remembered ?? 'women'
}
