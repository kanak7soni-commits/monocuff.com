'use client'

import Link from 'next/link'
import { createContext, useContext, useEffect, useRef, useState, useTransition, type RefObject } from 'react'
import { addToBagAction, setGiftAction } from '@/app/actions/bag'
import { checkPinAction } from '@/app/actions/checkout'
import { formatINR, type Paise } from '@/lib/money'
import type { Totals } from '@/lib/pricing'
import type { CartLineView, CartView } from '@/server/cart'
import type { Side } from '@/theme/store'
import { inSentence, type BagLineChange } from '@/ui/BagLine'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Checkbox'
import { Icon } from '@/ui/Icon'
import { readRememberedPin } from '@/ui/PinCheck'
import styles from './BagDrawer.module.css'

/*
 * Pieces shared by the bag drawer and the full-page bag (/bag): the change notice with Undo,
 * the gift wrap option, the checkout buttons and the empty state.
 */

/** What the bag promises, from the store's live settings (Settings, Policies): the return window and the UPI limit. */
export interface BagPromises {
  returnDays: number
  upiMaxPerTransaction: Paise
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
  setGift: (wrap: boolean) => void
  giftPending: boolean
}

/** State and actions around an editable bag. `setCart` replaces the bag with an action's result. */
export function useBagEditor(cart: CartView | null, setCart: (cart: CartView) => void): BagEditor {
  const [notice, setNotice] = useState<BagNoticeState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [undoPending, startUndo] = useTransition()
  const [giftPending, startGift] = useTransition()
  const noticeRef = useRef<HTMLDivElement>(null)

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
      setNotice({ text: `${change.line.name} is now in your wishlist.`, wishlist: true })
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
          setNotice({ text: `${line.name} is back in your bag.` })
        } else {
          setError(result.message)
        }
      } catch {
        setError('Something went wrong. Please try again.')
      }
    })
  }

  function setGift(wrap: boolean) {
    if (!cart || giftPending) return
    startGift(async () => {
      try {
        const result = await setGiftAction(wrap, cart.giftNote)
        if (result.ok) setCart(result.cart)
        else setError(result.message)
      } catch {
        setError('Something went wrong. Please try again.')
      }
    })
  }

  return { notice, error, noticeRef, onLineChange, undo, undoPending, setGift, giftPending }
}

/**
 * "Delivery, arrives Thursday 29 October" once the shopper has checked a PIN code (remembered by
 * the product page's delivery check); plain "Delivery" until then, rather than a date we cannot promise.
 */
export function useDeliveryLabel(active: boolean): string {
  const [label, setLabel] = useState('Delivery')
  useEffect(() => {
    if (!active) return
    const pin = readRememberedPin()
    if (!pin) return
    let current = true
    checkPinAction(pin).then(
      (result) => {
        if (current && result.ok && result.standardArrives) setLabel(`Delivery, arrives ${result.standardArrives}`)
      },
      () => {},
    )
    return () => {
      current = false
    }
  }, [active])
  return label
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
              aria-label={`Undo: put ${inSentence(notice.undo.name)} back in your bag`}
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

export function GiftWrapOption({ editor, checked, id, className }: { editor: BagEditor; checked: boolean; id: string; className?: string }) {
  return (
    <div className={className ? `${styles.gift} ${className}` : styles.gift} aria-busy={editor.giftPending || undefined}>
      <Checkbox
        id={id}
        checked={checked}
        onChange={(event) => editor.setGift(event.currentTarget.checked)}
        label={
          <>
            Wrap as a gift, with a handwritten card and no prices inside<span className="visually-hidden">. Free</span>
          </>
        }
        className={styles.giftCheck}
      />
      <span className={styles.giftPrice} aria-hidden="true">
        Free
      </span>
    </div>
  )
}

export function CheckoutActions({ totals }: { totals: Totals }) {
  const { returnDays, upiMaxPerTransaction } = useBagPromises()
  return (
    <div className={styles.actions}>
      <Button href="/checkout" size="lg" fullWidth icon={<Icon name="lock" size={16} />}>
        Go to checkout
      </Button>
      {totals.upiAvailable ? (
        <Button href="/checkout?pay=upi" variant="secondary" size="lg" fullWidth className={styles.inkOutline}>
          Pay with UPI
        </Button>
      ) : (
        <p className={styles.upiNote}>
          UPI is available on orders up to {formatINR(upiMaxPerTransaction)}. Pay by card, net banking or EMI.
        </p>
      )}
      <p className={styles.policy}>
        <Icon name="return" size={16} />
        Free returns within {returnDays} days, with doorstep pickup
      </p>
    </div>
  )
}

export function EmptyBag({ side, compact = false }: { side: Side; compact?: boolean }) {
  const { returnDays } = useBagPromises()
  return (
    <div className={compact ? `${styles.empty} ${styles.emptyCompact}` : styles.empty}>
      <div className={styles.emptyPanel}>
        <p className={styles.emptyTitle}>Your bag is empty.</p>
        <p className={styles.emptyText}>
          Standard delivery across India is free, and returns are free within {returnDays} days, with doorstep
          pickup.
        </p>
      </div>
      <Button href={`/${side}/new-in`} size="lg" fullWidth>
        {side === 'men' ? 'Shop men’s new in' : 'Shop women’s new in'}
      </Button>
      <Button href="/wishlist" variant="secondary" size="lg" fullWidth className={styles.inkOutline}>
        View your wishlist
      </Button>
    </div>
  )
}
