'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useId, useRef, useState, useSyncExternalStore } from 'react'
import { cropStyle } from '@/lib/images'
import { addToBagAction } from '@/app/actions/bag'
import { lookStockAction } from '@/app/actions/editorial'
import { formatINR, sum } from '@/lib/money'
import { returnsSentence } from '@/lib/return-terms'
import { startingSize } from '@/lib/sizes'
import { useBagPromises } from '@/ui/BagDrawer/parts'
import { useAdded } from '@/ui/BagDrawer/useAdded'
import { Button } from '@/ui/Button'
import { ColourPicker } from '@/ui/ColourPicker'
import { Drawer } from '@/ui/Drawer'
import { Icon } from '@/ui/Icon'
import { Notice } from '@/ui/Notice'
import { oldPage } from '@/ui/old-page'
import { Price } from '@/ui/Price'
import { SizePicker, type SizePickerHandle } from '@/ui/SizePicker'
import { Skeleton } from '@/ui/Skeleton'
import { useShopChoices } from '@/ui/ShopChoices'
import { sentFrom } from '@/ui/still-there'
import { Typeset } from '@/ui/Typeset'
import { withoutCookies } from '@/ui/without-cookies'
import type { LookPiece } from './types'
import { addAllLabel, inSentence, pieceList } from './words'
import styles from './ShopTheLook.module.css'

export type { LookPiece } from './types'

export interface ShopTheLookProps {
  pieces: LookPiece[]
  /** The panel's heading: "Shop the look", "Shop the story". */
  title: string
  /** The words on the control that opens the panel: "Shop the look (2 items)", "Shop both, ₹2,048". */
  label: string
  /** `text`: an underlined text link (a caption). `primary`: the filled button (the story's one action). */
  appearance?: 'text' | 'primary'
  /** Where the control leads before the page is interactive, and without JavaScript (the first piece). */
  fallbackHref: string
  className?: string
}

const subscribe = () => () => {}

type Cart = Extract<Awaited<ReturnType<typeof addToBagAction>>, { ok: true }>['cart']

interface PieceState {
  colourId: number
  size: string | null
  error: string | null
  added: boolean
}

type StockState = { status: 'idle' | 'loading' } | { status: 'ready'; stock: Record<number, number> } | { status: 'error'; message: string }

/**
 * "Shop the look" and "Shop the story": a panel listing each piece of a look with its colours and
 * sizes, so the whole look can go into the bag at once. Nothing is added until a size is chosen
 * for every piece; the sizes show live stock, read when the panel opens. Each piece also links to
 * its own page. When everything is in the bag, the panel gives way to the bag drawer.
 */
export function ShopTheLook({ pieces, title, label, appearance = 'text', fallbackHref, className }: ShopTheLookProps) {
  const interactive = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  )
  const { notify } = useShopChoices()
  const [open, setOpen] = useState(false)
  const [stock, setStock] = useState<StockState>({ status: 'idle' })
  const [state, setState] = useState<Record<number, PieceState>>(() => initialState(pieces))
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const pickers = useRef(new Map<number, SizePickerHandle>())
  const added = useAdded()
  const { returnTerms: returns } = useBagPromises()
  // A page can hold the same look twice (the collection's desktop row and its phone row), so the
  // pieces' heading ids are scoped to this panel.
  const idPrefix = useId()

  const variant = appearance === 'primary' ? 'primary' : 'text'

  if (!interactive) {
    return (
      <Button href={fallbackHref} variant={variant} className={className}>
        {label}
      </Button>
    )
  }

  async function loadStock() {
    setStock({ status: 'loading' })
    const result = await lookStockAction(pieces.map((p) => p.id)).catch((error: unknown) => ({
      ok: false as const,
      message: oldPage(error) ?? 'We could not load the available sizes. Please try again.',
    }))
    if (result.ok) {
      setStock({ status: 'ready', stock: result.stock })
      // Start each piece on a colour that can still be bought.
      setState((current) => {
        const next = { ...current }
        for (const piece of pieces) {
          const chosen = next[piece.id]
          if (!chosen || chosen.size || chosen.added) continue
          const inStock = piece.colours.find((c) => piece.variants.some((v) => v.colourId === c.id && (result.stock[v.id] ?? 0) > 0))
          if (inStock && inStock.id !== chosen.colourId) next[piece.id] = { ...chosen, colourId: inStock.id }
        }
        return next
      })
    } else {
      setStock({ status: 'error', message: result.message })
    }
  }

  function openPanel() {
    setOpen(true)
    setNotice(null)
    if (stock.status !== 'ready' && stock.status !== 'loading') void loadStock()
  }

  const stockOf = (variantId: number) => (stock.status === 'ready' ? (stock.stock[variantId] ?? 0) : 0)
  const soldOut = (piece: LookPiece) => stock.status === 'ready' && piece.variants.every((v) => stockOf(v.id) <= 0)
  const pending = pieces.filter((p) => !state[p.id]?.added && !soldOut(p))
  const pendingTotal = sum(pending.map((p) => p.price))
  /** The size chosen for a piece; one that comes in one size has it from the start. */
  const sizeOf = (piece: LookPiece) => {
    const chosen = state[piece.id]
    return chosen?.size ?? startingSize(piece.variants.filter((v) => v.colourId === chosen?.colourId), piece.sizeSystem)
  }

  function update(id: number, patch: Partial<PieceState>) {
    setState((current) => ({ ...current, [id]: { ...current[id]!, ...patch } }))
  }

  async function addAll() {
    if (busy || stock.status !== 'ready') return
    setNotice(null)
    const missing = pending.filter((p) => !sizeOf(p))
    if (missing.length) {
      setState((current) => {
        const next = { ...current }
        for (const p of missing) next[p.id] = { ...next[p.id]!, error: `Please choose a size for ${inSentence(p.name)}.` }
        return next
      })
      pickers.current.get(missing[0]!.id)?.focus()
      return
    }

    const blocked = withoutCookies('keep your bag')
    if (blocked) return setNotice(blocked)
    setBusy(true)
    const there = sentFrom()
    let cart: Cart | null = null
    const inBag: number[] = []
    const failed: string[] = []
    for (const piece of pending) {
      const chosen = state[piece.id]!
      const variant = piece.variants.find((v) => v.colourId === chosen.colourId && v.size === sizeOf(piece))
      if (!variant) continue
      const result = await addToBagAction(variant.id).catch((error: unknown) => ({
        ok: false as const,
        message: oldPage(error) ?? 'We could not add this item to your bag. Please try again.',
      }))
      if (result.ok) {
        cart = result.cart
        inBag.push(variant.id)
        update(piece.id, { added: true, error: null })
      } else {
        failed.push(piece.name)
        update(piece.id, { error: result.message })
      }
    }
    setBusy(false)

    if (failed.length === 0 && cart) {
      setOpen(false)
      added(cart, inBag, there)
      return
    }
    if (cart) setNotice(`Your bag has been updated, but ${inSentence(pieceList(failed))} could not be added. Please see the message beside ${failed.length > 1 ? 'each item' : 'the item'}.`)
    void loadStock()
  }

  const names = pieceList(pieces.map((p) => p.name))

  return (
    <>
      <Button variant={variant} className={className} aria-haspopup="dialog" aria-expanded={open} onClick={openPanel}>
        {label}
      </Button>
      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        title={title}
        subtitle={names}
        side="bottom"
        width={520}
        footer={
          pending.length > 0 ? (
            <div className={styles.footer}>
              <p className={styles.total}>
                <span>{pending.length === 1 ? '1 item' : `${pending.length} items`}</span>
                <span className="price">{formatINR(pendingTotal)}</span>
              </p>
              <Button fullWidth loading={busy} loadingLabel="Adding to your bag" onClick={addAll} disabled={stock.status !== 'ready'}>
                {addAllLabel(pending, pieces.length)}
              </Button>
              <p className={styles.promise}><Typeset text={`${returnsSentence(returns)} Prices include GST.`} /></p>
            </div>
          ) : null
        }
      >
        {notice ? (
          <Notice tone="error" className={styles.notice}>
            {notice}
          </Notice>
        ) : null}
        {stock.status === 'error' ? (
          <div className={styles.notice}>
            <Notice tone="error">{stock.message}</Notice>
            <Button variant="secondary" onClick={() => void loadStock()} className={styles.retry}>
              Try again
            </Button>
          </div>
        ) : null}
        <ul className={styles.list} aria-busy={stock.status === 'loading' || undefined}>
          {pieces.map((piece) => {
            const chosen = state[piece.id]!
            const sizes = piece.variants
              .filter((v) => v.colourId === chosen.colourId)
              .map((v) => ({ size: v.size, variantId: v.id, stock: stockOf(v.id) }))
            const colours = piece.colours.map((c) => ({
              ...c,
              soldOut: stock.status === 'ready' && piece.variants.filter((v) => v.colourId === c.id).every((v) => stockOf(v.id) <= 0),
            }))
            const headingId = `${idPrefix}look-${piece.id}`
            return (
              <li key={piece.id} className={styles.piece} aria-labelledby={headingId}>
                <div className={styles.summary}>
                  <Link href={piece.href} className={styles.thumb} tabIndex={-1} aria-hidden="true">
                    <Image src={piece.image.src} style={cropStyle(piece.image)} width={piece.image.width} height={piece.image.height} alt="" sizes="96px" quality={75} />
                  </Link>
                  <div className={styles.words}>
                    <h3 id={headingId} className={styles.name}>
                      <Link href={piece.href}>
                        <Typeset text={piece.name} />
                      </Link>
                    </h3>
                    <span className={styles.fabric}>
                      <Typeset text={piece.fabricLine} />
                    </span>
                    <Price amount={piece.price} was={piece.priorPrice} />
                  </div>
                </div>

                {chosen.added ? (
                  <p className={styles.added} role="status">
                    <Icon name="check-circle" size={18} />
                    In your bag
                  </p>
                ) : soldOut(piece) ? (
                  <p className={styles.soldOut}>
                    Sold out.
                    {notify ? (
                      <>
                        {' '}
                        <Link href={piece.href}>
                          Notify me<span className="visually-hidden"> <Typeset text={`when ${inSentence(piece.name)} is back in stock`} /></span>
                        </Link>
                      </>
                    ) : null}
                  </p>
                ) : (
                  <div className={styles.choices}>
                    {piece.colours.length > 1 ? (
                      <ColourPicker
                        colours={colours}
                        value={chosen.colourId}
                        swatchImage={piece.swatchImage}
                        onChange={(colourId) => update(piece.id, { colourId, size: null, error: null })}
                      />
                    ) : null}
                    {stock.status === 'ready' ? (
                      <SizePicker
                        ref={(handle) => {
                          if (handle) pickers.current.set(piece.id, handle)
                          else pickers.current.delete(piece.id)
                        }}
                        sizes={sizes}
                        system={piece.sizeSystem}
                        value={sizeOf(piece)}
                        error={chosen.error}
                        onChange={(size) => update(piece.id, { size, error: null })}
                        guideHref="/help/size-guide"
                      />
                    ) : stock.status === 'loading' ? (
                      <div className={styles.loading}>
                        <Skeleton width={120} height={14} />
                        <Skeleton height={48} />
                      </div>
                    ) : null}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </Drawer>
    </>
  )
}

function initialState(pieces: LookPiece[]): Record<number, PieceState> {
  return Object.fromEntries(
    pieces.map((p) => [p.id, { colourId: p.colours[0]?.id ?? 0, size: null, error: null, added: false } satisfies PieceState]),
  )
}
