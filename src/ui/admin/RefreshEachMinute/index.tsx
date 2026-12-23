'use client'

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

const MINUTE = 60_000

/**
 * Keeps a page's figures up to date while it is open: its data is read again each minute, without
 * a sign on the page, and at once on coming back to the tab after longer than that. Nothing is read
 * while the tab, or the page, is out of sight.
 */
export function RefreshEachMinute() {
  const router = useRouter()
  useEffect(() => {
    let last = Date.now()
    const refresh = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < MINUTE - 500) return
      last = Date.now()
      router.refresh()
    }
    const timer = window.setInterval(refresh, MINUTE)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [router])
  return null
}
