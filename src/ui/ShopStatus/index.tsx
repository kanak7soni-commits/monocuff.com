'use client'

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { changesIn, opensAgainLine, statusAt, type ShopStatus, type StatusNow } from '@/lib/site/shop-status'
import { Notice } from '@/ui/Notice'
import { Typeset } from '@/ui/Typeset'

const ShopStatusContext = createContext<StatusNow | null>(null)

/** Given by the page frame (its server parent reads `getShopStatus()`); null while the shop is open with no closing planned, so a message kept for later stays in the office. */
export function ShopStatusProvider({ status, children }: { status: StatusNow | null; children: ReactNode }) {
  return <ShopStatusContext value={status}>{children}</ShopStatusContext>
}

/** The longest a browser timer can wait (about 24 days); a page left open longer is read again long before. */
const LONGEST_WAIT = 2 ** 31 - 1

/**
 * Why the shop is not taking orders, or null while it is. A page drawn before a planned closing begins,
 * or before the time to open again (kept by a cache, or left open in a tab), follows by itself when
 * the time comes.
 */
export function useNotTakingOrders(): ShopStatus | null {
  const drawn = useContext(ShopStatusContext)
  const [later, setLater] = useState<{ drawn: StatusNow; status: StatusNow } | null>(null)
  // What the page was drawn with, until a moment has passed since.
  const status = later && later.drawn === drawn ? later.status : drawn
  useEffect(() => {
    if (!drawn || !status) return
    const now = new Date()
    // Kept by a cache past the moment itself: put right at once.
    const left = statusAt(status, now).mode === status.mode ? changesIn(status, now) : 0
    if (left === null) return
    const timer = setTimeout(() => setLater({ drawn, status: statusAt(status, new Date()) }), Math.min(left, LONGEST_WAIT))
    return () => clearTimeout(timer)
  }, [drawn, status])
  return status && status.mode !== 'open' ? status : null
}

/** The message, and when the shop opens again: in place of the checkout and payment buttons. */
export function ShopStatusNotice({ status, className }: { status: ShopStatus; className?: string }) {
  const again = opensAgainLine(status)
  return (
    <Notice tone="info" className={className}>
      <Typeset text={status.message} />
      {again ? <> {again}</> : null}
    </Notice>
  )
}
