'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useState, useTransition } from 'react'
import { cropStyle } from '@/lib/images'
import { addToBagAction } from '@/app/actions/bag'
import { toggleWishlistAction } from '@/app/actions/wishlist'
import type { Paise } from '@/lib/money'
import type { CartView } from '@/server/cart'
import { BagNotice, CheckoutActions, EmptyBag, UnavailableLines, useBagEditor, useBagDelivery } from '@/ui/BagDrawer'
import { BagLine, inSentence } from '@/ui/BagLine'
import { DiscountCode } from '@/ui/DiscountCode'
import { Icon } from '@/ui/Icon'
import { OrderSummary } from '@/ui/OrderSummary'
import { Price } from '@/ui/Price'
import styles from './bag.module.css'

export interface BagWishlistItem {
  productId: number
  href: string
  name: string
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
  const delivery = useBagDelivery(true)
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
            offerProgress={shown.nextOffer}
            note={shown.discount?.ends}
            footer={<DiscountCode id="bag-page" code={shown.code} codes={shown.codes} onCart={setCart} />}
          />
          <div className={styles.checkout}>
            <CheckoutActions totals={cart.totals} lines={cart.lines} refusal={cart.refusal} />
          </div>
        </div>
      ) : null}

      <WishlistSection items={wishlist} onCart={setCart} />
    </div>
  )
}

function WishlistSection({ items, onCart }: { items: BagWishlistItem[]; onCart: (cart: CartView) => void }) {
  const [moved, setMoved] = useState<number[]>([])
  const shown = items.filter((item) => !moved.includes(item.productId))
  if (!shown.length) return null

  return (
    <section aria-labelledby="bag-wishlist" className={styles.wishlist}>
      <h2 id="bag-wishlist" className={styles.wishlistTitle}>
        Your wishlist ({shown.length})
      </h2>
      <ul aria-label="Items in your wishlist" className={styles.wishlistItems}>
        {shown.map((item) => (
          <li key={item.productId}>
            <WishlistRow
              item={item}
              onMoved={(cart) => {
                onCart(cart)
                setMoved((ids) => [...ids, item.productId])
              }}
            />
          </li>
        ))}
      </ul>
      <Link href="/wishlist" className={styles.wishlistLink}>
        View your wishlist
      </Link>
    </section>
  )
}

function WishlistRow({ item, onMoved }: { item: BagWishlistItem; onMoved: (cart: CartView) => void }) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const name = inSentence(item.name)

  function moveToBag() {
    if (pending || item.variantId === null) return
    const variantId = item.variantId
    setError(null)
    startTransition(async () => {
      try {
        const result = await addToBagAction(variantId)
        if (!result.ok) {
          setError(result.message)
          return
        }
        // It now sits in the bag, so it leaves the wishlist.
        const stillSaved = await toggleWishlistAction(item.productId)
        if (stillSaved) await toggleWishlistAction(item.productId)
        onMoved(result.cart)
      } catch {
        setError('Something went wrong. Please try again.')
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
          <span className={styles.name}>{item.name}</span>
          <span className={styles.fabric}>{item.fabricLine}</span>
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
