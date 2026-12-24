'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useState } from 'react'
import { cropStyle } from '@/lib/images'
import { moveToBagAction } from '@/app/actions/bag'
import type { Paise } from '@/lib/money'
import { wishlistKey } from '@/lib/wishlist'
import type { CartView } from '@/server/cart'
import { BagNotice, CheckoutActions, EmptyBag, UnavailableLines, useBagEditor, useBagDelivery } from '@/ui/BagDrawer'
import { useNotAdded } from '@/ui/BagDrawer/useNotAdded'
import { BagLine, inSentence } from '@/ui/BagLine'
import { DiscountCode } from '@/ui/DiscountCode'
import { Icon } from '@/ui/Icon'
import { oldPage } from '@/ui/old-page'
import { OrderSummary } from '@/ui/OrderSummary'
import { Price } from '@/ui/Price'
import { sentFrom } from '@/ui/still-there'
import { Typeset } from '@/ui/Typeset'
import { useSending } from '@/ui/useSending'
import styles from './bag.module.css'

export interface BagWishlistItem {
  productId: number
  colourId: number
  href: string
  name: string
  /** The name with its colour, when it comes in more than one: "The Oxford Shirt in Pink". */
  title: string
  fabricLine: string
  /** "Ink, size M", or the colour alone when no size was saved. */
  detail: string
  price: Paise
  was: Paise | null
  image: { src: string; width: number; height: number; alt: string; position?: string }
  /** The saved colour and size, when one was saved; otherwise the size is chosen on the product page. */
  variantId: number | null
  soldOut: boolean
}

/** The editable bag page: items, the order summary and checkout, then the wishlist. `placed` is the number of an order just placed, named while the bag is empty. */
export function BagView({ initialCart, wishlist, placed }: { initialCart: CartView; wishlist: BagWishlistItem[]; placed: string | null }) {
  const [cart, setCart] = useState(initialCart)
  // A fresh bag from the server (after any action's refresh) replaces the one shown.
  const [fromServer, setFromServer] = useState(initialCart)
  if (initialCart !== fromServer) {
    setFromServer(initialCart)
    setCart(initialCart)
  }
  const editor = useBagEditor(cart, setCart)
  const delivery = useBagDelivery(cart.savedPin)
  const hasItems = cart.lines.length > 0
  const count = cart.totals.itemCount
  const shown = (delivery.remote && cart.remote) || cart

  return (
    <div className={styles.layout}>
      <div className={styles.primary}>
        <h1 className={styles.title}>
          {/* The count in the house face's own figures, as on the MBag board. */}
          Your bag
          {hasItems ? ` (${count})` : null}
        </h1>

        <div className={styles.notices}>
          <BagNotice editor={editor} placed={hasItems ? null : placed} />
        </div>

        {hasItems ? (
          <ul aria-label="Items in your bag" className={styles.lines}>
            {cart.lines.map((line) => (
              <li key={line.id} className={styles.lineItem}>
                <BagLine line={line} onChange={editor.onLineChange} variant="page" />
              </li>
            ))}
          </ul>
        ) : (
          <div className={styles.empty}>
            <EmptyBag />
          </div>
        )}
        {/* After the items and before the wishlist, in the lines column (SIDES.md §13.1). */}
        <UnavailableLines cart={cart} editor={editor} id="bag-page-unavailable" className={styles.unavailable} />
      </div>

      {hasItems ? (
        <div className={styles.secondary}>
          <OrderSummary
            id="bag-page-summary"
            lines={[]}
            totals={shown.totals}
            discountLabel={shown.discount?.label}
            deliveryLabel={delivery.label}
            freeDeliveryProgress
            freeDeliveryEnds={shown.freeDeliveryEnds}
            offerProgress={shown.nextOffer}
            note={shown.discount?.ends}
            footer={<DiscountCode id="bag-page" code={shown.code} codes={shown.codes} onCart={setCart} />}
          />
          <div className={styles.checkout}>
            <CheckoutActions totals={cart.totals} lines={cart.lines} refusal={cart.refusal} />
          </div>
        </div>
      ) : null}

      <WishlistSection items={wishlist} onMoved={editor.onMovedIn} />
    </div>
  )
}

type OnMoved = (cart: CartView, title: string, moved: boolean, there: () => boolean) => void

function WishlistSection({ items, onMoved }: { items: BagWishlistItem[]; onMoved: OnMoved }) {
  if (!items.length) return null

  return (
    <section aria-labelledby="bag-wishlist" className={styles.wishlist}>
      <h2 id="bag-wishlist" className={styles.wishlistTitle}>
        Your wishlist ({items.length})
      </h2>
      <ul aria-label="Items in your wishlist" className={styles.wishlistItems}>
        {items.map((item) => (
          <li key={wishlistKey(item)}>
            <WishlistRow item={item} onMoved={onMoved} />
          </li>
        ))}
      </ul>
      <Link href="/wishlist" className={styles.wishlistLink}>
        View your wishlist
      </Link>
    </section>
  )
}

function WishlistRow({ item, onMoved }: { item: BagWishlistItem; onMoved: OnMoved }) {
  const [pending, startSending] = useSending()
  const [error, setError] = useState<string | null>(null)
  const notAdded = useNotAdded(setError)
  const name = inSentence(item.title)

  function moveToBag() {
    if (pending || item.variantId === null) return
    const variantId = item.variantId
    const there = sentFrom()
    setError(null)
    startSending(async () => {
      try {
        // It then sits in the bag, so it leaves the wishlist: the page is drawn again without this row, busy until then.
        const result = await moveToBagAction(variantId, item.productId, item.colourId)
        if (result.cart) onMoved(result.cart, item.title, result.ok, there)
        else if (!result.ok) notAdded(item, result.message)
      } catch (error) {
        notAdded(item, oldPage(error))
      }
    })
  }

  return (
    <div className={styles.wishRow} aria-busy={pending || undefined}>
      <Link href={item.href} tabIndex={-1} aria-hidden="true" className={styles.wishImage}>
        <Image src={item.image.src} style={cropStyle(item.image)} alt="" width={64} height={80} sizes="64px" />
      </Link>
      <div className={styles.wishText}>
        <Link href={item.href} className={styles.wishName}>
          <span className={styles.name}>
            <Typeset text={item.name} />
          </span>
          <span className={styles.fabric}>
            <Typeset text={item.fabricLine} />
          </span>
        </Link>
        {item.detail ? <span className={styles.meta}>{item.detail}</span> : null}
      </div>
      <Price amount={item.price} was={item.was} />
      <div className={styles.wishAction}>
        {item.soldOut ? (
          <span className={styles.meta}>Sold out in this size</span>
        ) : item.variantId === null ? (
          <Link href={item.href} className={styles.chooseSize} aria-label={`Choose a size: ${name}`}>
            Choose a size
          </Link>
        ) : (
          <button type="button" className={styles.moveButton} aria-label={`Move to bag: ${name}`} aria-disabled={pending || undefined} onClick={moveToBag}>
            Move to bag
          </button>
        )}
        {error ? (
          <p role="alert" className={styles.error}>
            <Icon name="alert" size={16} strokeWidth={1.4} />
            {error}
          </p>
        ) : null}
      </div>
    </div>
  )
}
