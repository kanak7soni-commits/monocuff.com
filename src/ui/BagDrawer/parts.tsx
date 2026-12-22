'use client'

import Link from 'next/link'
import { createContext, useContext, useEffect, useRef, useState, useTransition, type RefObject } from 'react'
import { addToBagAction, removeLineAction } from '@/app/actions/bag'
import { checkPinAction } from '@/app/actions/checkout'
import { formatINR, type Paise } from '@/lib/money'
import { payOnlineInstead, type PayMethod } from '@/lib/pay-methods'
import { bagGroupSentence, justUnavailable } from '@/lib/no-longer-available'
import type { Totals } from '@/lib/pricing'
import { returnsLine } from '@/lib/refunds'
import type { CartLineView, CartView } from '@/server/cart'
import type { Side } from '@/theme/store'
import { inSentence, type BagLineChange } from '@/ui/BagLine'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { NoLongerAvailable, type UnavailableRow } from '@/ui/NoLongerAvailable'
import { Notice } from '@/ui/Notice'
import { lineDetail } from '@/ui/OrderSummary'
import { readRememberedPin } from '@/ui/PinCheck'
import { ShopStatusNotice, useNotTakingOrders } from '@/ui/ShopStatus'
import { useOnlySide } from '@/ui/SideSwitch/side'
import { Typeset } from '@/ui/Typeset'
import { useWhenHidden } from '@/ui/useWhenHidden'
import styles from './BagDrawer.module.css'

/*
 * Pieces shared by the bag drawer and the full-page bag (/bag): the change notice with Undo, the
 * checkout buttons, the empty state and the "No longer available" group.
 */

/** What the bag promises, from the store's live settings (Settings, Policies): the return window, the ways to pay, the UPI limit and free delivery. */
export interface BagPromises {
  returnDays: number
  /** The ways to pay offered, in order: without UPI, nothing about it. */
  payMethods: readonly PayMethod[]
  upiMaxPerTransaction: Paise
  /** Standard delivery is free from this much in goods, and costs `standardFee` below it. */
  freeDeliveryFrom: Paise
  standardFee: Paise
}

/** Given by BagProvider (its server parent, ShopFrame, reads the settings). */
export const BagPromisesContext = createContext<BagPromises | null>(null)

function useBagPromises(): BagPromises {
  const promises = useContext(BagPromisesContext)
  if (!promises) throw new Error('The bag’s pieces render inside BagProvider.')
  return promises
}

export interface BagNoticeState {
  text: string
  /** Removed lines can be put back. */
  undo?: CartLineView
  /** Lines moved to the wishlist offer a link to it instead. */
  wishlist?: boolean
}

export interface BagEditor {
  notice: BagNoticeState | null
  error: string | null
  noticeRef: RefObject<HTMLDivElement | null>
  /** Hand to BagLine's onChange. */
  onLineChange: (cart: CartView, change?: BagLineChange) => void
  undo: () => void
  undoPending: boolean
  /** Removes a line of the "No longer available" group: the notice says so, without Undo (it cannot go back in). */
  removeUnavailable: (line: CartLineView) => Promise<string | null>
}

/** State and actions around an editable bag. `setCart` replaces the bag with an action's result. */
export function useBagEditor(cart: CartView | null, setCart: (cart: CartView) => void): BagEditor {
  const [notice, setNotice] = useState<BagNoticeState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [undoPending, startUndo] = useTransition()
  const noticeRef = useRef<HTMLDivElement>(null)
  // Said once, on this visit to the bag.
  useWhenHidden(() => {
    setNotice(null)
    setError(null)
  })

  function focusNotice() {
    // The row that held focus has gone; keep keyboard and screen reader users in place.
    requestAnimationFrame(() => noticeRef.current?.focus({ preventScroll: false }))
  }

  function onLineChange(next: CartView, change?: BagLineChange) {
    setCart(next)
    setError(null)
    if (change?.kind === 'removed') {
      setNotice({ text: `${change.line.name} has been removed from your bag.`, undo: change.line })
      focusNotice()
    } else if (change?.kind === 'moved') {
      setNotice({ text: `${change.line.name} has been moved to your wishlist.`, wishlist: true })
      focusNotice()
    } else {
      setNotice(null)
    }
  }

  function undo() {
    const line = notice?.undo
    if (!line || undoPending) return
    startUndo(async () => {
      try {
        const result = await addToBagAction(line.variantId, line.quantity)
        if (result.ok) {
          setCart(result.cart)
          setNotice({ text: `${line.name} has been added back to your bag.` })
        } else {
          setError(result.message)
        }
      } catch {
        setError('Something went wrong. Please try again.')
      }
    })
  }


  async function removeUnavailable(line: CartLineView): Promise<string | null> {
    const result = await removeLineAction(line.id)
    if (!result.ok) return result.message
    setCart(result.cart)
    setError(null)
    setNotice({ text: `${line.name} has been removed from your bag.` })
    focusNotice()
    return null
  }

  return { notice, error, noticeRef, onLineChange, undo, undoPending, removeUnavailable }
}

/**
 * The sentence said once when a line of the bag shown has just become unavailable (its side turned
 * off while the bag was open, SIDES.md §13.1): "The Linen Shirt is no longer available, so it is not
 * included in your total." Null otherwise, and again after the next change.
 */
export function useJustUnavailable(cart: CartView | null): string | null {
  const [seen, setSeen] = useState(() => ({ cart, lines: new Set(cart?.lines.map((l) => l.id) ?? []), message: null as string | null }))
  if (cart !== seen.cart) {
    const moved = cart ? cart.unavailable.filter((line) => seen.lines.has(line.id)) : []
    setSeen({ cart, lines: new Set(cart?.lines.map((l) => l.id) ?? []), message: moved.length ? moved.map((line) => justUnavailable(line.name)).join(' ') : null })
  }
  return seen.message
}

/** The bag's "No longer available" group (SIDES.md §13.1): after the items, under a hairline; nothing while every line can be ordered. */
export function UnavailableLines({ cart, editor, id, headingLevel = 2, className }: { cart: CartView | null; editor: BagEditor; id: string; headingLevel?: 2 | 3; className?: string }) {
  const announcement = useJustUnavailable(cart)
  const lines = cart?.unavailable ?? []
  const rows: UnavailableRow[] = lines.map((line) => ({ key: line.id, name: line.name, fabricLine: line.fabricLine, detail: lineDetail(line), image: line.image }))
  return (
    <NoLongerAvailable
      id={id}
      rows={rows}
      sentence={bagGroupSentence(lines.length)}
      headingLevel={headingLevel}
      announcement={announcement}
      className={className}
      onRemove={(row) => {
        const line = lines.find((l) => l.id === row.key)
        return line ? editor.removeUnavailable(line) : Promise.resolve(null)
      }}
    />
  )
}

export interface BagDelivery {
  label: string
  /** A remote PIN code, so the bag shows the totals with its delivery fee (`cart.remoteTotals`). */
  remote: boolean
}

const NOT_CHECKED: BagDelivery = { label: 'Delivery', remote: false }

/**
 * "Delivery, arrives Thursday 29 October" once the shopper has checked a PIN code (remembered by
 * the product page's delivery check), and whether its delivery fee is the remote one; plain
 * "Delivery" until then, rather than a date we cannot promise.
 */
export function useBagDelivery(active: boolean): BagDelivery {
  const [delivery, setDelivery] = useState(NOT_CHECKED)
  useEffect(() => {
    if (!active) return
    const pin = readRememberedPin()
    if (!pin) return
    let current = true
    checkPinAction(pin).then(
      (result) => {
        if (!current || !result.ok || result.notServed) return
        setDelivery({ label: result.standardArrives ? `Delivery, arrives ${result.standardArrives}` : NOT_CHECKED.label, remote: Boolean(result.remote) })
      },
      () => {},
    )
    return () => {
      current = false
    }
  }, [active])
  return delivery
}

export function BagNotice({ editor }: { editor: BagEditor }) {
  const { notice, error, noticeRef } = editor
  return (
    <>
      {error ? (
        <p role="alert" className={styles.error}>
          <Icon name="alert" size={16} strokeWidth={1.4} />
          {error}
        </p>
      ) : null}
      {notice ? (
        <div ref={noticeRef} tabIndex={-1} className={styles.notice}>
          <span>{notice.text}</span>
          {notice.undo ? (
            <button
              type="button"
              className={styles.noticeAction}
              aria-label={`Undo: add ${inSentence(notice.undo.name)} back to your bag`}
              aria-disabled={editor.undoPending || undefined}
              onClick={editor.undo}
            >
              Undo
            </button>
          ) : notice.wishlist ? (
            <Link href="/wishlist" className={styles.noticeAction}>
              View wishlist
            </Link>
          ) : null}
        </div>
      ) : null}
    </>
  )
}


/**
 * The way to checkout. In its place: the shop's message while it is not taking orders (Settings, Shop
 * status), or what to change while the bag is past a limit of an order (Settings, Policies).
 */
export function CheckoutActions({ totals, lines, refusal }: { totals: Totals; lines: CartView['lines']; refusal: string | null }) {
  const { returnDays, payMethods, upiMaxPerTransaction } = useBagPromises()
  const notTaking = useNotTakingOrders()
  if (notTaking) return <ShopStatusNotice status={notTaking} />
  if (refusal) {
    return (
      <Notice tone="info">
        <Typeset text={refusal} />
      </Notice>
    )
  }
  return (
    <div className={styles.actions}>
      <Button href="/checkout" size="lg" fullWidth icon={<Icon name="lock" size={16} />}>
        Go to checkout
      </Button>
      {!payMethods.includes('upi') ? null : totals.upiAvailable ? (
        <Button href="/checkout?pay=upi" variant="secondary" size="lg" fullWidth className={styles.inkOutline}>
          Pay with UPI
        </Button>
      ) : (
        <p className={styles.upiNote}>
          UPI is available on orders up to {formatINR(upiMaxPerTransaction)}. {payOnlineInstead(payMethods)}
        </p>
      )}
      <p className={styles.policy}>
        <Icon name="return" size={16} />
        {returnsLine(returnDays, lines)}
      </p>
    </div>
  )
}

export function EmptyBag({ side, compact = false }: { side: Side; compact?: boolean }) {
  const { freeDeliveryFrom, standardFee } = useBagPromises()
  // "Shop new arrivals" while the shop sells one side: the side's name only told the sides apart (SIDES.md §3, §13.1).
  const only = useOnlySide()
  return (
    <div className={compact ? `${styles.empty} ${styles.emptyCompact}` : styles.empty}>
      <div className={styles.emptyPanel}>
        <p className={styles.emptyTitle}>Your bag is empty</p>
        <p className={styles.emptyText}>
          {freeDeliveryFrom > 0 && standardFee > 0 ? (
            <>
              Explore our new arrivals, with free delivery on orders of <span className="price">{formatINR(freeDeliveryFrom)}</span> or
              more.
            </>
          ) : (
            'Explore our new arrivals, with free delivery across India.'
          )}
        </p>
      </div>
      <Button href={`/${side}/new-in`} size="lg" fullWidth>
        {only ? 'Shop new arrivals' : side === 'men' ? 'Shop men’s new arrivals' : 'Shop women’s new arrivals'}
      </Button>
      <Button href="/wishlist" variant="secondary" size="lg" fullWidth className={styles.inkOutline}>
        View your wishlist
      </Button>
    </div>
  )
}
