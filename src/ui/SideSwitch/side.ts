'use client'

import { usePathname } from 'next/navigation'
import { useSyncExternalStore } from 'react'
import type { Side } from '@/theme/store'

/*
 * Which side of the shop (Women or Men) the shopper is in. The path decides on side pages
 * (/women…, /men…); on neutral pages (bag, search, product pages, help) the side last browsed,
 * remembered in the tenter_side cookie, decides; Women by default.
 *
 * Calls usePathname, so a component using it must sit inside a <Suspense> boundary when it can
 * render under a route whose dynamic params are only known at request time.
 */

export const SIDE_COOKIE = 'tenter_side'
const ONE_YEAR = 365 * 86_400

export function sideFromPath(pathname: string | null | undefined): Side | null {
  const match = pathname ? /^\/(women|men)(?:\/|$)/.exec(pathname) : null
  return match ? (match[1] as Side) : null
}

/** True on the two side home pages, /women and /men. */
export function isSideHome(pathname: string | null | undefined): boolean {
  return pathname === '/women' || pathname === '/men'
}

const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function readRemembered(): Side | null {
  const match = /(?:^|;\s*)tenter_side=(women|men)(?:;|$)/.exec(document.cookie)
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

export function useSide(): Side {
  const pathname = usePathname()
  const remembered = useRememberedSide()
  return sideFromPath(pathname) ?? remembered ?? 'women'
}
