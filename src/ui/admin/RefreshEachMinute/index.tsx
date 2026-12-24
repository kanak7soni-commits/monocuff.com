'use client'

import { useEffect } from 'react'
import { useRefresh } from '@/ui/admin/useRefresh'

const MINUTE = 60_000

/**
 * Keeps a page's figures up to date while it is open: its data is read again each minute, without
 * a sign on the page, and at once on coming back to the tab after longer than that, or when a lost
 * connection is back. Nothing is read while the tab, or the page, is out of sight.
 */
export function RefreshEachMinute() {
  const refresh = useRefresh()
  useEffect(() => {
    let last = Date.now()
    let asking = false
    const read = async () => {
      if (asking || document.visibilityState !== 'visible' || Date.now() - last < MINUTE - 500) return
      asking = true
      if (await refresh()) last = Date.now()
      asking = false
    }
    const timer = window.setInterval(read, MINUTE)
    document.addEventListener('visibilitychange', read)
    window.addEventListener('online', read)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', read)
      window.removeEventListener('online', read)
    }
  }, [refresh])
  return null
}
