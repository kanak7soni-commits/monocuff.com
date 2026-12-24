'use client'

import Link from 'next/link'
import { createContext, useContext, useEffect, useRef, useState, type RefObject } from 'react'
import { addToBagAction, removeLineAction } from '@/app/actions/bag'
import { checkPinAction, type PinCheckResult } from '@/app/actions/checkout'
import { formatINR, type Paise } from '@/lib/money'
import { payOnlineInstead, type PayMethod } from '@/lib/pay-methods'
import { bagGroupSentence, goneItem, justUnavailable } from '@/lib/no-longer-available'
import type { Totals } from '@/lib/pricing'
import { returnsLine, type ReturnTerms } from '@/lib/return-terms'
import type { CartLineView, CartView } from '@/server/cart'
import type { HomeLink } from '@/lib/site/home'
import { inSentence, type BagLineChange } from '@/ui/BagLine'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { NoLongerAvailable, type UnavailableRow } from '@/ui/NoLongerAvailable'
import { Notice } from '@/ui/Notice'
import { lineDetail } from '@/ui/OrderSummary'
import { useDeliveryPin } from '@/ui/PinCheck/remembered'
import { ShopStatusNotice, useNotTakingOrders } from '@/ui/ShopStatus'
import { useWording } from '@/ui/Brand'
import { InlineText } from '@/ui/ContentPage/InlineText'
import { oldPage } from '@/ui/old-page'
import { sayAloud } from '@/ui/say-aloud'
import { sentFrom } from '@/ui/still-there'
import { Typeset } from '@/ui/Typeset'
import { useFocusOnceDrawn } from '@/ui/useFocusOnceDrawn'
import { useSending } from '@/ui/useSending'
import { useWhenHidden } from '@/ui/useWhenHidden'
import styles from './BagDrawer.module.css'

/*
 * Pieces shared by the bag drawer and the full-page bag (/bag): the change notice with Undo, the
 * checkout buttons, the empty state and the "No longer available" group.
 */

/** What the bag promises, from the store's live settings (Settings, Policies): the return window, the ways to pay and the UPI limit. */
export interface BagPromises {
  returnTerms: ReturnTerms
  /** The ways to pay offered, in order: without UPI, nothing about it. */
  payMethods: readonly PayMethod[]
  upiMaxPerTransaction: Paise
  /** Where an empty bag sends the customer (`shopLink`): "Shop new arrivals", while New in is on the shop. */
  shop: HomeLink
}

/** Given by BagProvider (its server parent, ShopFrame, reads the settings). */
export const BagPromisesContext = createContext<BagPromises | null>(null)

/** The shop’s promises for the bag, and for a look bought from a page (src/ui/ShopTheLook). */
export function useBagPromises(): BagPromises {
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
  /** An item of the wishlist shown under the bag has been moved to it, or had left the wishlist before it was pressed. */
  onMovedIn: (cart: CartView, title: string, moved: boolean, there: () => boolean) => void
  undo: () => void
  undoPending: boolean
  /** Removes a line of the "No longer available" group: the notice says so, without Undo (it cannot go back in). */
  removeUnavailable: (line: CartLineView) => Promise<string | null>
}

/** State and actions around an editable bag. `setCart` replaces the bag with an action's result. */
export function useBagEditor(cart: CartView | null, setCart: (cart: CartView) => void): BagEditor {
  const [notice, setNotice] = useState<BagNoticeState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [undoPending, startUndo] = useSending()
  const noticeRef = useRef<HTMLDivElement>(null)
  const focus = useFocusOnceDrawn()
  // Said once, on this visit to the bag.
  useWhenHidden(() => {
    setNotice(null)
    setError(null)
  })

  /**
   * Says what was done, and takes the focus there: what held it (the row, Undo) has gone, and a screen reader reads it
   * out. A customer who has gone on to another row, or to the discount code, keeps their place and hears it.
   */
  function say(done: BagNoticeState, there: () => boolean) {
    setError(null)
    setNotice(done)
    focus(() => {
      if (there()) return noticeRef.current
      sayAloud(done.text)
      return null
    })
  }

  /** A line that had left the bag, or the shop, before it was pressed. */
  const gone = (line: CartLineView, next: CartView, there: () => boolean) => {
    const off = next.unavailable.find((l) => l.id === line.id)
    say({ text: off ? justUnavailable(goneItem(off)) : `${line.title} is no longer in your bag.` }, there)
  }

  function onLineChange(next: CartView, change?: BagLineChange) {
    setCart(next)
    if (change?.kind === 'removed') say({ text: `${change.line.title} has been removed from your bag.`, undo: change.line }, change.there)
    else if (change?.kind === 'moved') say({ text: `${change.line.title} has been moved to your wishlist.`, wishlist: true }, change.there)
    else if (change?.kind === 'gone') gone(change.line, next, change.there)
    else {
      setError(null)
      setNotice(null)
    }
  }

  function onMovedIn(next: CartView, title: string, moved: boolean, there: () => boolean) {
    setCart(next)
    say({ text: moved ? `${title} has been moved to your bag.` : `${title} is no longer in your wishlist.` }, there)
  }

  function undo() {
    const line = notice?.undo
    if (!line || undoPending) return
    const there = sentFrom()
    startUndo(async () => {
      try {
        const result = await addToBagAction(line.variantId, line.quantity)
        if (result.ok) {
          setCart(result.cart)
          say({ text: `${line.title} has been added back to your bag.` }, there)
        } else {
          setError(result.message)
        }
      } catch (error) {
        setError(oldPage(error) ?? 'Something went wrong. Please try again.')
      }
    })
  }

  async function removeUnavailable(line: CartLineView): Promise<string | null> {
    const there = sentFrom()
    const result = await removeLineAction(line.id)
    if (result.ok) {
      setCart(result.cart)
      say({ text: `${line.title} has been removed from your bag.` }, there)
      return null
    }
    // Removed in another tab meanwhile: the bag as it is comes with the answer.
    if (!result.cart || result.cart.unavailable.some((l) => l.id === line.id)) return result.message
    setCart(result.cart)
    gone(line, result.cart, there)
    return null
  }

  return { notice, error, noticeRef, onLineChange, onMovedIn, undo, undoPending, removeUnavailable }
}

/**
 * The sentence said once when a line of the bag shown has just become unavailable (taken off the shop
 * while the bag was open, SIDES.md §13.1): "The Linen Shirt is no longer available, so it is not
 * included in your total." Null otherwise, and again after the next change.
 */
export function useJustUnavailable(cart: CartView | null): string | null {
  const [seen, setSeen] = useState(() => ({ cart, lines: new Set(cart?.lines.map((l) => l.id) ?? []), message: null as string | null }))
  if (cart !== seen.cart) {
    const moved = cart ? cart.unavailable.filter((line) => seen.lines.has(line.id)) : []
    setSeen({ cart, lines: new Set(cart?.lines.map((l) => l.id) ?? []), message: moved.length ? moved.map((line) => justUnavailable(goneItem(line))).join(' ') : null })
  }
  return seen.message
}

/** The bag's "No longer available" group (SIDES.md §13.1): after the items, under a hairline; nothing while every line can be ordered. */
export function UnavailableLines({ cart, editor, id, headingLevel = 2, className }: { cart: CartView | null; editor: BagEditor; id: string; headingLevel?: 2 | 3; className?: string }) {
  const announcement = useJustUnavailable(cart)
  const lines = cart?.unavailable ?? []
  const rows: UnavailableRow[] = lines.map((line) => ({ key: line.id, name: line.name, title: line.title, fabricLine: line.fabricLine, detail: lineDetail(line), image: line.image }))
  return (
    <NoLongerAvailable
      id={id}
      rows={rows}
      sentence={bagGroupSentence(lines.length)}
      headingLevel={headingLevel}
      // Not twice: the notice says it when the item pressed is the one that has gone.
      announcement={editor.notice?.text === announcement ? null : announcement}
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
  /** A remote PIN code, so the bag shows the totals with its delivery fee (`cart.remote`). */
  remote: boolean
}

const NOT_CHECKED: BagDelivery = { label: 'Delivery', remote: false }

/**
 * "Delivery, arrives Thursday 29 October" and whether its delivery fee is the remote one, for the PIN code
 * the product page's delivery check goes by too: the one checked last, else the one of a signed-in
 * customer's saved address (`cart.savedPin`). Plain "Delivery" without either, rather than a date we
 * cannot promise.
 */
export function useBagDelivery(savedPin: string | null | undefined): BagDelivery {
  const pin = useDeliveryPin(savedPin)
  const [found, setFound] = useState<PinCheckResult | null>(null)
  useEffect(() => {
    if (!pin) return
    let current = true
    checkPinAction(pin).then(
      (result) => {
        if (current) setFound(result)
      },
      () => {},
    )
    return () => {
      current = false
    }
  }, [pin])
  if (!found?.ok || found.pin !== pin || found.notServed) return NOT_CHECKED
  return { label: found.standardArrives ? `Delivery, arrives ${found.standardArrives}` : NOT_CHECKED.label, remote: Boolean(found.remote) }
}

/** What has just been done to the bag, or could not be. `placed` is the number of an order just placed, named while nothing else is. */
export function BagNotice({ editor, placed = null }: { editor: BagEditor; placed?: string | null }) {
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
              aria-label={`Undo: add ${inSentence(notice.undo.title)} back to your bag`}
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
      ) : placed ? (
        <div className={styles.notice}>
          <span>
            Your order <span className="unbroken" translate="no">{placed}</span> has been placed.
          </span>
          <Link href={`/order/${placed}`} className={styles.noticeAction}>
            View order
          </Link>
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
  const { returnTerms, payMethods, upiMaxPerTransaction } = useBagPromises()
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
        <span>
          <Typeset text={returnsLine(returnTerms, lines)} />
        </span>
      </p>
    </div>
  )
}

/** The empty bag, in the drawer and on its page: the owner's words (Site, Standard wording) and the ways on. */
export function EmptyBag({ compact = false }: { compact?: boolean }) {
  const words = useWording().bag
  const { shop } = useBagPromises()
  return (
    <div className={compact ? `${styles.empty} ${styles.emptyCompact}` : styles.empty}>
      <div className={styles.emptyPanel}>
        <p className={styles.emptyTitle}>
          <Typeset text={words.heading} />
        </p>
        {words.text ? (
          <p className={styles.emptyText}>
            <InlineText text={words.text} />
          </p>
        ) : null}
      </div>
      <Button href={shop.href} size="lg" fullWidth>
        {shop.label}
      </Button>
      <Button href="/wishlist" variant="secondary" size="lg" fullWidth className={styles.inkOutline}>
        View your wishlist
      </Button>
    </div>
  )
}
