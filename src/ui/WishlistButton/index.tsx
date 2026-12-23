'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import { toggleWishlistAction } from '@/app/actions/wishlist'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { inSentence } from '@/ui/ShopTheLook/words'
import { toast } from '@/ui/Toast'
import styles from './WishlistButton.module.css'

/*
 * One shared record of what is in the wishlist, so that every heart for a product agrees: the
 * card in a rail, the buy box and the phone's sticky bar. `WishlistSync` seeds it with the
 * viewer's saved products (read at request time, inside Suspense); a press updates it at once.
 * Until it is seeded, each button shows the `initiallySaved` it was rendered with.
 */
let seeded: Set<number> | null = null
const overrides = new Map<number, boolean>()
const pending = new Set<number>()
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function knownState(productId: number): boolean | undefined {
  const override = overrides.get(productId)
  if (override !== undefined) return override
  return seeded ? seeded.has(productId) : undefined
}

function setKnown(productId: number, value: boolean) {
  overrides.set(productId, value)
  emit()
}

export interface WishlistSyncProps {
  /** Every product id in the viewer's wishlist (from `getWishlistProductIds()`). */
  productIds: number[]
}

/**
 * Renders nothing. Put it once per page inside the Suspense boundary that reads the wishlist, so
 * hearts rendered in the static shell show the viewer's real state.
 */
export function WishlistSync({ productIds }: WishlistSyncProps) {
  const key = [...productIds].sort((a, b) => a - b).join(',')
  useEffect(() => {
    seeded = new Set(key ? key.split(',').map(Number) : [])
    // Fresh data from the server wins, except for a press still on its way.
    for (const id of [...overrides.keys()]) if (!pending.has(id)) overrides.delete(id)
    emit()
  }, [key])
  return null
}

export interface WishlistButtonProps {
  productId: number
  /** As the product is named: "The Oxford Shirt". */
  productName: string
  /** Whether it was in the wishlist when the page was rendered. */
  initiallySaved: boolean
  /** The colour it is shown in and the size chosen, saved with it for the wishlist to show. Left out: its first colour, and no size. */
  choice?: { colourId?: number; size?: string | null }
  /**
   * `icon`: a 44 px heart over a photograph. `button`: the full-width "Add to wishlist" of the buy
   * box. `square`: a 52 px outlined heart beside Add to bag in the phone's sticky bar (MProduct board).
   */
  variant?: 'icon' | 'button' | 'square'
  /**
   * For `icon`: `md` a 44 px poplin plate (full cards), `sm` a 32 px plate inside the 44 px target
   * (compact cards), `auto` the small plate on phones and the full one from 768 px.
   */
  size?: 'md' | 'sm' | 'auto'
  /** A small photograph for the confirmation toast. */
  image?: { src: string }
  /**
   * Set to false inside a modal drawer, where a toast cannot be reached: the pressed state and
   * label still change, and a polite status message is spoken instead.
   */
  toastOnChange?: boolean
  className?: string
}

/**
 * The wishlist heart. Optimistic: the state changes as soon as it is pressed, then follows what
 * the server says; a toast confirms the change and offers Undo.
 */
export function WishlistButton({
  productId,
  productName,
  initiallySaved,
  choice,
  variant = 'icon',
  size = 'md',
  image,
  toastOnChange = true,
  className,
}: WishlistButtonProps) {
  const known = useSyncExternalStore(
    subscribe,
    () => knownState(productId),
    () => undefined,
  )
  const isSaved = known ?? initiallySaved
  const [spoken, setSpoken] = useState('')

  async function toggle(fromUndo = false) {
    // One change at a time for a product, whichever of its hearts was pressed.
    if (pending.has(productId)) return
    pending.add(productId)
    // Read the state now, not from this render: Undo runs from an earlier render's toast.
    const before = knownState(productId) ?? initiallySaved
    setKnown(productId, !before)
    try {
      const now = await toggleWishlistAction(productId, choice)
      setKnown(productId, now)
      if (!before && !now) {
        // Not saved: the piece cannot be ordered any more (its side was turned off, or it was
        // archived, on a page drawn before; spec/SIDES.md §18.4).
        const message = 'This item is no longer available.'
        if (toastOnChange) toast({ message, tone: 'info' })
        else setSpoken(message)
        return
      }
      confirm(now, fromUndo)
    } catch {
      setKnown(productId, before)
      const message = 'Your wishlist could not be updated. Please try again.'
      if (toastOnChange) toast({ message, tone: 'info' })
      else setSpoken(message)
    } finally {
      pending.delete(productId)
    }
  }

  function confirm(now: boolean, fromUndo: boolean) {
    const message = now ? 'Added to your wishlist' : 'Removed from your wishlist'
    if (!toastOnChange) {
      setSpoken(`${message}: ${productName}`)
      return
    }
    toast({
      message,
      detail: productName,
      image,
      // An undo is confirmed without offering to undo it again.
      action: fromUndo ? undefined : { label: 'Undo', onClick: () => void toggle(true) },
    })
  }

  const status = toastOnChange ? null : (
    <span role="status" className="visually-hidden">
      {spoken}
    </span>
  )

  if (variant === 'button') {
    return (
      <>
        <Button
          variant="secondary"
          size="lg"
          fullWidth
          aria-pressed={isSaved}
          icon={<Icon name={isSaved ? 'heart-filled' : 'heart'} size={18} strokeWidth={1.4} />}
          onClick={() => void toggle()}
          className={className}
        >
          {isSaved ? 'In your wishlist' : 'Add to wishlist'}
        </Button>
        {status}
      </>
    )
  }

  const label = isSaved ? `Remove ${inSentence(productName)} from your wishlist` : `Add ${inSentence(productName)} to your wishlist`
  return (
    <>
      <button
        type="button"
        aria-pressed={isSaved}
        aria-label={label}
        onClick={() => void toggle()}
        className={[
          variant === 'square' ? styles.square : styles.icon,
          variant === 'icon' && size !== 'md' ? styles[size] : null,
          className,
        ]
          .filter(Boolean)
          .join(' ')}
      >
        {variant === 'square' ? (
          <Icon name={isSaved ? 'heart-filled' : 'heart'} size={20} strokeWidth={1.4} />
        ) : (
          <span className={styles.plate}>
            <Icon name={isSaved ? 'heart-filled' : 'heart'} size={18} strokeWidth={1.4} />
          </span>
        )}
      </button>
      {status}
    </>
  )
}
