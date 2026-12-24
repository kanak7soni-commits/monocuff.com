'use client'

import { useEffect, useEffectEvent, useRef } from 'react'

/**
 * For a window of the header (the bag, the menu, the search): runs `then` once another page is behind it, `pathname`
 * being the page's. Back and Forward count too where the path stays the same, as between two searches or two filters
 * of one list: a phone's customers put a window away with Back.
 */
export function useWhenMoved(pathname: string | null, then: () => void): void {
  const last = useRef(pathname)
  const moved = useEffectEvent(then)
  useEffect(() => {
    if (last.current === pathname) return
    last.current = pathname
    moved()
  }, [pathname])
  useEffect(() => {
    const popped = () => moved()
    addEventListener('popstate', popped)
    return () => removeEventListener('popstate', popped)
  }, [])
}
