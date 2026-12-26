'use client'

import { useEffect, useState, useSyncExternalStore } from 'react'
import { setWishlistAction } from '@/app/actions/wishlist'
import { wishlistKey } from '@/lib/wishlist'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { oldPage } from '@/ui/old-page'
import { inSentence } from '@/ui/ShopTheLook/words'
import { toast } from '@/ui/Toast'
import { withoutCookies } from '@/ui/without-cookies'
import { ask, knownState, seed, subscribe } from './record'
import styles from './WishlistButton.module.css'

export interface WishlistSyncProps {
  /** What is in the viewer's wishlist (from `getWishlist()`), each as its `wishlistKey`. */
  saved: readonly string[]
}

/**
 * Renders nothing. Put it once per page inside the Suspense boundary that reads the wishlist, so
 * hearts rendered in the static shell show the viewer's real state.
 */
export function WishlistSync({ saved }: WishlistSyncProps) {
  const keys = [...saved].sort().join(' ')
  useEffect(() => seed(keys ? keys.split(' ') : []), [keys])
  return null
}

export interface WishlistButtonProps {
  productId: number
  /** The product as it is named in the colour shown (`nameInColour`): "The Oxford Shirt in Pink". */
  productName: string
  /** Whether it was in the wishlist, in this colour, when the page was rendered. */
  initiallySaved: boolean
  /** The colour it is shown in, which the heart stands for, and the size chosen, saved with it for the wishlist to show. */
  choice: { colourId: number; size?: string | null }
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
 * The wishlist heart, for a product in the colour it is shown in: each colour is saved on its own.
 * Optimistic: the state changes as soon as it is pressed, then follows what the server says; a toast
 * confirms the change and offers Undo. A press asks for what the heart says ("Add", "Remove"), not for the
 * opposite of what the server holds, which another tab may have changed since the page was drawn.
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
  const key = wishlistKey({ productId, colourId: choice.colourId })
  const known = useSyncExternalStore(
    subscribe,
    () => knownState(key),
    () => undefined,
  )
  const isSaved = known ?? initiallySaved
  const [spoken, setSpoken] = useState('')

  async function change(wanted: boolean, chosenSize: string | null | undefined, undoing = false) {
    const blocked = withoutCookies('keep your wishlist')
    if (blocked) return tell(blocked)
    try {
      const answer = await ask(key, wanted, () => setWishlistAction(productId, { colourId: choice.colourId, size: chosenSize }, wanted))
      if (!answer) return
      // Refused: the piece cannot be ordered any more (its side was turned off, or it was archived, on a
      // page drawn before; spec/SIDES.md §18.4).
      if (!answer.ok) return tell(answer.message)
      const message = answer.saved ? 'Added to your wishlist' : 'Removed from your wishlist'
      if (!toastOnChange) return setSpoken(`${message}: ${productName}`)
      toast({
        message,
        detail: productName,
        image,
        // An undo is confirmed without offering to undo it again. One taken out goes back with the size it had.
        action: undoing ? undefined : { label: 'Undo', onClick: () => void change(!answer.saved, answer.saved ? null : answer.size, true) },
      })
    } catch (error) {
      tell(oldPage(error) ?? 'Your wishlist could not be updated. Please try again.')
    }
  }

  function tell(message: string) {
    if (toastOnChange) toast({ message, tone: 'info' })
    else setSpoken(message)
  }

  const press = () => void change(!isSaved, choice.size)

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
          onClick={press}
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
        onClick={press}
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
