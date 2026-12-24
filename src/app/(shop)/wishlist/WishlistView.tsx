'use client'

import Image from 'next/image'
import Link from 'next/link'
import { startTransition, useId, useOptimistic, useRef, useState, type CSSProperties } from 'react'
import { cropStyle } from '@/lib/images'
import { addToBagAction } from '@/app/actions/bag'
import { setWishlistAction, setWishlistSizeAction } from '@/app/actions/wishlist'
import type { Paise } from '@/lib/money'
import { wishlistGroupSentence } from '@/lib/no-longer-available'
import { cardImageSizes, sizeStockNote } from '@/lib/product-display'
import { ONE_SIZE, startingSize } from '@/lib/sizes'
import { wishlistKey } from '@/lib/wishlist'
import { useAdded } from '@/ui/BagDrawer/useAdded'
import { useNotAdded } from '@/ui/BagDrawer/useNotAdded'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { unlessLeft } from '@/ui/leaving'
import { NoLongerAvailable, type UnavailableRow } from '@/ui/NoLongerAvailable'
import { NotifyMe } from '@/ui/NotifyMe'
import { useShopChoices } from '@/ui/ShopChoices'
import { Price } from '@/ui/Price'
import { SignInLink } from '@/ui/SignInDrawer/SignInLink'
import { useWording } from '@/ui/Brand'
import { InlineText } from '@/ui/ContentPage/InlineText'
import { oldPage } from '@/ui/old-page'
import { sayAloud } from '@/ui/say-aloud'
import { sentFrom } from '@/ui/still-there'
import { Typeset } from '@/ui/Typeset'
import { useFocusOnceDrawn } from '@/ui/useFocusOnceDrawn'
import { useWhenHidden } from '@/ui/useWhenHidden'
import styles from './wishlist.module.css'

/** A saved piece, as the wishlist shows it (the shape of `getWishlistView()`'s pieces). */
export interface WishlistCardData {
  productId: number
  slug: string
  href: string
  name: string
  /** The name with its colour, when it comes in more than one: "The Oxford Shirt in Pink". */
  title: string
  fabricLine: string
  price: Paise
  priorPrice: Paise | null
  image: { src: string; width: number; height: number; alt: string; position?: string }
  colour: { id: number; name: string; hex: string }
  /** `indian`: the size's number in the live size chart, the chest in inches it is named for. */
  sizes: { size: string; indian: number | null; variantId: number; stock: number }[]
  size: string | null
}

/** A saved piece that cannot be ordered (taken off the shop): the shape of `getWishlistView()`'s `unavailable`. */
export interface WishlistUnavailableData {
  productId: number
  colourId: number | null
  name: string
  title: string
  fabricLine: string
  colourName: string | null
  image: { src: string; width: number; height: number; alt: string; position?: string }
}

export interface WishlistViewProps {
  pieces: WishlistCardData[]
  /** Saved pieces no longer available (SIDES.md §14), shown apart below the grid with Remove only. */
  unavailable?: WishlistUnavailableData[]
  signedIn: boolean
  /** Where "Continue shopping" leads: the side last browsed. */
  shopHref: string
}

/** "4 items", "1 item" */
function itemCount(count: number): string {
  return count === 1 ? '1 item' : `${count} items`
}

/** "the Oxford Shirt", for sentences. */
function shortName(name: string): string {
  return name.replace(/^The /, 'the ')
}

/** "The Oxford Shirt in Pink has"; a product whose name ends in s "have" */
function hasOrHave({ name, title }: { name: string; title: string }): string {
  return `${title} ${/s$/.test(name) ? 'have' : 'has'}`
}

/** What tells a piece shown from another colour of the same product. */
const keyOf = (piece: WishlistCardData) => wishlistKey({ productId: piece.productId, colourId: piece.colour.id })

/** The heading row of the Wishlist board: the title, the count, and that nothing is reserved. */
export function WishlistHead({ count }: { count: number | null }) {
  return (
    <div className={styles.head}>
      <div className={styles.titleBlock}>
        <h1 id="wishlist-title" className={styles.title}>
          Wishlist
        </h1>
        <p className={styles.count}>{count === null ? <span className={styles.countGhost} /> : itemCount(count)}</p>
      </div>
      {/* Nothing to reserve in an empty wishlist; the empty state says what it is for. */}
      {count === 0 ? null : <p className={styles.reserved}>Items in your wishlist are not reserved.</p>}
    </div>
  )
}

type Notice = { kind: 'removed'; piece: WishlistCardData; size: string | null; text: string } | { kind: 'info'; text: string }

/**
 * The saved pieces (Wishlist board): each with its colour, a size to choose (sold-out sizes dashed
 * and struck through, low ones said in words), Add to bag, or Notify me for a sold-out size, and
 * the filled heart that removes it, with Undo.
 */
export function WishlistView({ pieces, unavailable = [], signedIn, shopHref }: WishlistViewProps) {
  const words = useWording().wishlist
  // A piece being taken out leaves the page at once, and is back by itself if that fails: `pieces` says what is saved.
  const [leaving, leave] = useOptimistic<string[], string>([], (keys, key) => [...keys, key])
  const [notice, setNotice] = useState<Notice | null>(null)
  const noticeRef = useRef<HTMLParagraphElement>(null)
  const focus = useFocusOnceDrawn()
  useWhenHidden(() => setNotice(null))
  const shown = pieces.filter((p) => !leaving.includes(keyOf(p)))
  const unavailableRows: UnavailableRow[] = unavailable.map((p) => ({ key: wishlistKey(p), name: p.name, title: p.title, fabricLine: p.fabricLine, detail: p.colourName, image: p.image }))
  // Anything saved here, on sale or not: a guest's sign-in line then keeps its "saved" wording (§14).
  const anythingSaved = shown.length + unavailable.length > 0

  /** Says what was done, and keeps the shopper's place there: the card, or the Undo, that was pressed has gone. One who is at another card by then stays there, and hears it. */
  function say(done: Notice, there: () => boolean) {
    setNotice(done)
    focus(() => {
      if (there()) return noticeRef.current
      sayAloud(done.text)
      return null
    })
  }

  /** Removes a piece of the "No longer available" group. It cannot be saved again while it is off the shop, so there is no Undo. */
  async function removeUnavailable(row: UnavailableRow): Promise<string | null> {
    const piece = unavailable.find((p) => wishlistKey(p) === row.key)
    if (!piece) return null
    const there = sentFrom()
    await setWishlistAction(piece.productId, { colourId: piece.colourId }, false)
    say({ kind: 'info', text: `${hasOrHave(piece)} been removed from your wishlist.` }, there)
    return null
  }

  async function takeOut(piece: WishlistCardData, size: string | null) {
    const there = sentFrom()
    leave(keyOf(piece))
    try {
      await setWishlistAction(piece.productId, { colourId: piece.colour.id }, false)
      say({ kind: 'removed', piece, size, text: `${hasOrHave(piece)} been removed from your wishlist.` }, there)
    } catch (error) {
      say({ kind: 'info', text: oldPage(error) ?? 'Your wishlist could not be updated. Please try again.' }, there)
    }
  }

  function remove(piece: WishlistCardData, size: string | null) {
    startTransition(() => unlessLeft(takeOut(piece, size)))
  }

  async function undo(piece: WishlistCardData, size: string | null) {
    const there = sentFrom()
    try {
      // Back with its colour and size in one step, so the redrawn wishlist shows the size chosen.
      const result = await setWishlistAction(piece.productId, { colourId: piece.colour.id, size }, true)
      say({ kind: 'info', text: result.ok ? `${hasOrHave(piece)} been added back to your wishlist.` : result.message }, there)
    } catch (error) {
      say({ kind: 'info', text: oldPage(error) ?? 'Your wishlist could not be updated. Please try again.' }, there)
    }
  }

  return (
    <>
      <WishlistHead count={shown.length} />

      <p ref={noticeRef} tabIndex={-1} className={notice ? styles.notice : styles.noticeEmpty}>
        {notice ? (
          <>
            <span>
              <Typeset text={notice.text} />
            </span>
            {notice.kind === 'removed' ? (
              <button type="button" className={styles.textButton} onClick={() => void undo(notice.piece, notice.size)}>
                Undo
                <span className="visually-hidden">
                  <Typeset text={`: add ${shortName(notice.piece.title)} back to your wishlist`} />
                </span>
              </button>
            ) : null}
          </>
        ) : null}
      </p>

      {!signedIn ? (
        <p className={styles.signIn}>
          {anythingSaved ? 'Your wishlist is saved on this device. ' : 'Already have a wishlist? '}
          <SignInLink next="/wishlist" />
          {anythingSaved ? ' to access it on any device.' : ' to view it.'}
        </p>
      ) : null}

      {shown.length === 0 ? (
        <div className={styles.empty}>
          <p className={styles.emptyText}>
            <Typeset text={words.heading} />
          </p>
          {words.text ? (
            <p className={styles.emptyHint}>
              <InlineText text={words.text} />
            </p>
          ) : null}
          <Link href={shopHref} className={styles.textLink}>
            Continue shopping
          </Link>
        </div>
      ) : (
        <ul role="list" className={styles.grid} aria-label="Items in your wishlist">
          {shown.map((piece, index) => (
            <li key={keyOf(piece)} className={styles.cell}>
              <WishlistCard piece={piece} priority={index < 2} onRemove={(size) => remove(piece, size)} />
            </li>
          ))}
        </ul>
      )}

      {/* Below the grid and above You may also like: kept until removed, back in the grid when it is on the shop again. */}
      <NoLongerAvailable
        id="wishlist-unavailable"
        rows={unavailableRows}
        sentence={wishlistGroupSentence(unavailableRows.length)}
        layout="grid"
        onRemove={removeUnavailable}
        className={styles.unavailable}
      />
    </>
  )
}

function WishlistCard({
  piece,
  priority,
  onRemove,
}: {
  piece: WishlistCardData
  priority: boolean
  onRemove: (size: string | null) => void
}) {
  const id = useId()
  const added = useAdded()
  const { low, notify: notifyOffered } = useShopChoices()
  const [picked, setPicked] = useState<string | null>(piece.size)
  // A size saved elsewhere since (moved here from the bag in another) replaces the one shown.
  const [savedSize, setSavedSize] = useState(piece.size)
  if (piece.size !== savedSize) {
    setSavedSize(piece.size)
    setPicked(piece.size)
  }
  const size = picked ?? startingSize(piece.sizes)
  const [error, setError] = useState<string | null>(null)
  const notAdded = useNotAdded(setError)
  const [notify, setNotify] = useState(false)
  const [adding, setAdding] = useState(false)
  const buttons = useRef(new Map<string, HTMLButtonElement>())
  const chosen = piece.sizes.find((s) => s.size === size) ?? null
  const soldOut = chosen !== null && chosen.stock <= 0
  const allGone = piece.sizes.every((s) => s.stock <= 0)
  const groupLabel = `Size, ${shortName(piece.title)}`
  const lowNote = chosen && !soldOut ? sizeStockNote(chosen.stock, low) : null

  function choose(next: string) {
    setPicked(next)
    setError(null)
    setNotify(false)
    // Remembered with the piece, so the bag page and the next visit start from it.
    void setWishlistSizeAction(piece.productId, piece.colour.id, next).catch(() => {})
  }

  async function act() {
    if (!chosen) {
      setError('Please choose a size.')
      const first = piece.sizes.find((s) => s.stock > 0) ?? piece.sizes[0]
      if (first) buttons.current.get(first.size)?.focus()
      return
    }
    if (soldOut) {
      setNotify(true)
      return
    }
    setError(null)
    setAdding(true)
    const there = sentFrom()
    try {
      const result = await addToBagAction(chosen.variantId)
      if (result.ok) added(result.cart, [chosen.variantId], there)
      else notAdded(piece, result.message)
    } catch (error) {
      notAdded(piece, oldPage(error))
    } finally {
      setAdding(false)
    }
  }

  return (
    <article className={styles.card} aria-labelledby={`${id}-name`}>
      <div className={styles.media}>
        <Image
          src={piece.image.src} style={cropStyle(piece.image)}
          width={piece.image.width}
          height={piece.image.height}
          alt={piece.image.alt}
          sizes={cardImageSizes({ phone: 2, tablet: 2, desktop: 4 })}
          className={styles.image}
          {...(priority ? { loading: 'eager' as const, fetchPriority: 'high' as const } : { loading: 'lazy' as const })}
        />
        {/* The photograph opens the piece too, for a pointer; the name is the link a keyboard or a
            screen reader uses, so the photograph keeps its description outside any link. */}
        <Link href={piece.href} tabIndex={-1} aria-hidden="true" className={styles.imageLink} />
        <button
          type="button"
          aria-pressed="true"
          aria-label={`Remove ${shortName(piece.title)} from your wishlist`}
          onClick={() => onRemove(size)}
          className={styles.heart}
        >
          <span className={styles.plate}>
            <Icon name="heart-filled" size={18} strokeWidth={1.4} />
          </span>
        </button>
      </div>

      <div className={styles.words}>
        <Link id={`${id}-name`} href={piece.href} className={styles.name}>
          <Typeset text={piece.name} />
        </Link>
        <span className={styles.fabric}>
          <Typeset text={piece.fabricLine} />
        </span>
      </div>

      <div className={styles.meta}>
        <Price amount={piece.price} was={piece.priorPrice} />
        <span className={styles.colour}>
          <span className={styles.chip} style={{ backgroundColor: piece.colour.hex }} aria-hidden="true" />
          <Typeset text={piece.colour.name} />
        </span>
      </div>

      <p aria-live="polite" className={lowNote ? `${styles.stock} ${styles.low}` : styles.stock}>
        {allGone
          ? piece.sizes.length > 1
            ? 'Sold out in all sizes'
            : 'Sold out'
          : soldOut && chosen
            ? `Size ${chosen.size} is sold out`
            : lowNote && chosen
              ? `${lowNote}${chosen.size === ONE_SIZE ? '' : ` in ${chosen.size}`}`
              : ''}
      </p>

      <div
        role="group"
        aria-label={groupLabel}
        className={[styles.sizes, piece.sizes.some((option) => option.size.length > 3) ? styles.sizesNamed : null, error && !chosen ? styles.invalid : null].filter(Boolean).join(' ')}
        style={{ '--size-cols': `repeat(${Math.min(piece.sizes.length, 6)}, minmax(0, 1fr))` } as CSSProperties}
      >
        {piece.sizes.map((option) => {
          const note = sizeStockNote(option.stock, low)
          const pressed = option.size === size
          return (
            <button
              key={option.variantId}
              ref={(element) => {
                if (element) buttons.current.set(option.size, element)
                else buttons.current.delete(option.size)
              }}
              type="button"
              aria-pressed={pressed}
              aria-label={[option.size, option.indian ? `Indian size ${option.indian}` : null, note?.toLowerCase()]
                .filter(Boolean)
                .join(', ')}
              onClick={() => choose(option.size)}
              className={[styles.size, note === 'Sold out' ? styles.sizeOut : note ? styles.sizeLow : null].filter(Boolean).join(' ')}
            >
              <span className={/^\d+$/.test(option.size) ? 'num' : undefined}>{option.size}</span>
            </button>
          )
        })}
      </div>

      <Button variant="secondary" fullWidth loading={adding} loadingLabel="Adding to your bag" disabled={soldOut && !notifyOffered} onClick={() => void act()}>
        {soldOut ? (notifyOffered ? 'Notify me' : 'Sold out') : 'Add to bag'}
      </Button>

      {error ? (
        <p role="alert" className={styles.error}>
          <Icon name="alert" size={16} strokeWidth={1.4} />
          {error}
        </p>
      ) : null}

      {notify && chosen && soldOut ? <NotifyMe key={chosen.variantId} variantId={chosen.variantId} size={chosen.size} autoFocus /> : null}
    </article>
  )
}
