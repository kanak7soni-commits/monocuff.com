'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useState } from 'react'
import { cropStyle } from '@/lib/images'
import { bagStockNote } from '@/lib/product-display'
import { itemReturnsNote } from '@/lib/return-terms'
import { moveToWishlistAction, removeLineAction, setQuantityAction } from '@/app/actions/bag'
import type { BagResult, CartLineView, CartView } from '@/server/cart'
import { Icon } from '@/ui/Icon'
import { oldPage } from '@/ui/old-page'
import { lineDetail } from '@/ui/OrderSummary'
import { Price } from '@/ui/Price'
import { QuantityStepper } from '@/ui/QuantityStepper'
import { sentFrom } from '@/ui/still-there'
import { Typeset } from '@/ui/Typeset'
import { useSending } from '@/ui/useSending'
import styles from './BagLine.module.css'

export interface BagLineChange {
  /** `gone`: refused, and no longer among the items that can be ordered (removed in another tab, or taken off the shop). */
  kind: 'quantity' | 'removed' | 'moved' | 'gone'
  /** The line as it was before the change (for "The Oxford Shirt has been removed" and Undo). */
  line: CartLineView
  /** Whether the customer is still where they pressed it, so that the focus may be moved (src/ui/still-there.ts). */
  there: () => boolean
}

export interface BagLineProps {
  line: CartLineView
  /** Called with the bag returned by the action, also with a refusal that brings one; the owner replaces its bag with it. */
  onChange: (cart: CartView, change?: BagLineChange) => void
  /** `drawer`: 64 × 96 image (Bag board). `page`: 96 × 144 image, actions under the row (MBag board). */
  variant?: 'drawer' | 'page'
}

/** "The Oxford Shirt" → "the Oxford Shirt", for use inside a sentence. */
export function inSentence(name: string): string {
  return name.replace(/^The /, 'the ')
}

/**
 * One editable bag row: image, name, fabric, colour and size, a quantity stepper, Move to
 * wishlist and Remove, and the line price. Each change calls its Server Action and hands the
 * returned bag to `onChange`; a refusal ("Only 2 left in M.") is announced under the row, or, where the
 * row says it by itself ("Size M is sold out. Please remove this item to continue."), there.
 */
export function BagLine({ line, onChange, variant = 'drawer' }: BagLineProps) {
  // Until the answer: the new quantity is shown at once, and is pressed on from there.
  const [, startSending, pending] = useSending()
  const [error, setError] = useState<string | null>(null)
  // With its colour when it comes in more than one: two of them can be in the bag.
  const name = inSentence(line.title)

  function run(kind: BagLineChange['kind'], action: () => Promise<BagResult>) {
    if (pending) return
    setError(null)
    const there = sentFrom()
    startSending(async () => {
      try {
        const result = await action()
        if (result.ok) return onChange(result.cart, { kind, line, there })
        if (result.cart) onChange(result.cart, result.cart.lines.some((l) => l.id === line.id) ? undefined : { kind: 'gone', line, there })
        setError(result.message)
      } catch (error) {
        setError(oldPage(error) ?? 'Something went wrong. Please try again.')
      }
    })
  }

  const stockNote = bagStockNote(line)

  // 4:5, as the product images are; on the bag page the photograph is 120 px wide from 768 px.
  const imageSize = variant === 'page' ? { width: 96, height: 120, sizes: '(min-width: 768px) 120px, 96px' } : { width: 64, height: 80, sizes: '64px' }

  return (
    <div className={`${styles.line} ${styles[variant]}`} aria-busy={pending || undefined} data-pending={pending || undefined}>
      <Link href={line.href} tabIndex={-1} aria-hidden="true" className={styles.imageLink}>
        <Image src={line.image.src} style={cropStyle(line.image)} alt="" {...imageSize} className={styles.image} />
      </Link>

      <div className={styles.text}>
        <Link href={line.href} className={styles.nameLink}>
          <span className={styles.name}>
            <Typeset text={line.name} />
          </span>
          <span className={styles.fabric}>{line.fabricLine}</span>
        </Link>
        <span className={styles.meta}>{lineDetail(line)}</span>
        {itemReturnsNote(line) ? <span className={styles.meta}>{itemReturnsNote(line)}</span> : null}
        {stockNote ? (
          <span role={stockNote === error ? 'alert' : undefined} className={styles.stock}>
            {stockNote}
          </span>
        ) : null}
        <QuantityStepper
          value={line.quantity}
          min={1}
          max={Math.max(line.quantity, line.maxQuantity)}
          label={`Quantity of ${name}`}
          onChange={(quantity) => run('quantity', () => setQuantityAction(line.id, quantity))}
          className={styles.stepper}
        />
      </div>

      <div className={styles.prices}>
        <Price amount={line.lineTotal} />
        {line.quantity > 1 ? (
          <span className={styles.each}>
            <Price amount={line.unitPrice} size="sm" className={styles.inline} /> each
          </span>
        ) : null}
      </div>

      <div className={styles.actions}>
        <button
          type="button"
          className={styles.textButton}
          aria-label={`Move to wishlist: ${name}`}
          aria-disabled={pending || undefined}
          onClick={() => run('moved', () => moveToWishlistAction(line.id))}
        >
          Move to wishlist
        </button>
        <button
          type="button"
          className={styles.textButton}
          aria-label={`Remove ${name}`}
          aria-disabled={pending || undefined}
          onClick={() => run('removed', () => removeLineAction(line.id))}
        >
          Remove
        </button>
      </div>

      {error && error !== stockNote ? (
        <p role="alert" className={styles.error}>
          <Icon name="alert" size={16} strokeWidth={1.4} />
          {error}
        </p>
      ) : null}
    </div>
  )
}
