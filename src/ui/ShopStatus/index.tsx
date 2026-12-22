'use client'

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { opensAgainLine, opensIn, type ShopStatus } from '@/lib/site/shop-status'
import { Notice } from '@/ui/Notice'
import { Typeset } from '@/ui/Typeset'

const ShopStatusContext = createContext<ShopStatus | null>(null)

/** Given by the page frame (its server parent reads `getShopStatus()`); null while the shop is open, so a message kept for later stays in the office. */
export function ShopStatusProvider({ status, children }: { status: ShopStatus | null; children: ReactNode }) {
  return <ShopStatusContext value={status}>{children}</ShopStatusContext>
}

/** The longest a browser timer can wait (about 24 days); a page left open longer is read again long before. */
const LONGEST_WAIT = 2 ** 31 - 1

/**
 * Why the shop is not taking orders, or null while it is. A page drawn before the time to open again
 * (kept by a cache, or left open in a tab) opens by itself when the time comes.
 */
export function useNotTakingOrders(): ShopStatus | null {
  const status = useContext(ShopStatusContext)
  const [opened, setOpened] = useState<ShopStatus | null>(null)
  useEffect(() => {
    const left = status ? opensIn(status, new Date()) : null
    if (left === null) return
    const timer = setTimeout(() => setOpened(status), Math.min(left, LONGEST_WAIT))
    return () => clearTimeout(timer)
  }, [status])
  if (!status || opened === status) return null
  return status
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
