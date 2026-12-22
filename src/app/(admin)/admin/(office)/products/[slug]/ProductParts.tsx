'use client'

import { useId, useState, useTransition } from 'react'
import {
  addColourAction,
  addSizeAction,
  moveColourAction,
  moveSizeAction,
  renameSizeAction,
  updateColourAction,
  updatePriceAction,
  updateSkuAction,
} from '@/app/actions/admin/products'
import { DEFAULT_SWATCH, parseRupees, rupeesForField } from '@/lib/admin-products'
import type { AdminResult } from '@/lib/admin-result'
import type { Paise } from '@/lib/money'
import { wasPriceIfSaved } from '@/lib/prior-price'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { priceOutcome } from '../price-words'
import styles from './product.module.css'

/* ───────────────────────── Price ───────────────────────── */

/**
 * The price and the sale price, typed in rupees (GST included, as customers see them). Says what
 * customers will see before it is saved: a sale price must be lower than the price, and shows a
 * "was" price only when it is below every price of the last 30 days (src/lib/prior-price.ts).
 */
export function PriceForm({
  slug,
  name,
  price,
  salePrice,
  priorPrice,
  lowest,
  inShop,
}: {
  slug: string
  name: string
  price: Paise
  salePrice: Paise | null
  /** The "was" price shown beside the sale price now, or once it is published. */
  priorPrice: Paise | null
  /** The lowest price it was offered at in the last 30 days; null when it was not published. */
  lowest: Paise | null
  inShop: boolean
}) {
  const id = useId()
  const form = useAdminForm(updatePriceAction)
  // A draft without a price yet starts with an empty field.
  const [priceText, setPriceText] = useState(price ? rupeesForField(price) : '')
  const [saleText, setSaleText] = useState(rupeesForField(salePrice))
  const full = parseRupees(priceText)
  const sale = saleText.trim() ? parseRupees(saleText) : null
  const before = { price: salePrice ?? price, onSale: salePrice != null, priorPrice }
  const preview =
    full == null || full < 100
      ? null
      : sale != null && sale >= full
        ? 'The sale price must be lower than the price.'
        : priceOutcome({
            name,
            price: full,
            salePrice: sale,
            priorPrice: wasPriceIfSaved(before, { price: sale ?? full, onSale: sale != null }, lowest),
            lowest,
            state: inShop ? 'shop' : 'draft',
            saved: inShop && sale === salePrice,
          })
  return (
    <form onSubmit={form.onSubmit} noValidate className={styles.stack} aria-label="Price">
      <input type="hidden" name="product" value={slug} />
      <div className={styles.pair}>
        <Field id={`${id}-price`} label="Price" hint="The MRP in rupees, including GST." error={form.errors.price}>
          {(field) => (
            <TextInput
              {...field}
              name="price"
              prefix="₹"
              inputMode="numeric"
              autoComplete="off"
              value={priceText}
              onChange={(e) => setPriceText(e.currentTarget.value)}
              disabled={form.pending}
              className="price"
            />
          )}
        </Field>
        <Field id={`${id}-sale`} label="Sale price" optional hint="Leave blank if the product is not on sale." error={form.errors.salePrice}>
          {(field) => (
            <TextInput
              {...field}
              name="salePrice"
              prefix="₹"
              inputMode="numeric"
              autoComplete="off"
              value={saleText}
              onChange={(e) => setSaleText(e.currentTarget.value)}
              disabled={form.pending}
              className="price"
            />
          )}
        </Field>
      </div>
      {preview && !form.errors.price && !form.errors.salePrice ? <p className={styles.preview}>{preview}</p> : null}
      <FormAlert form={form} />
      <div>
        <Button type="submit" variant="secondary" loading={form.pending} loadingLabel="Saving the price">
          Save price
        </Button>
      </div>
    </form>
  )
}

/* ───────────────────────── Moving up and down ───────────────────────── */

type MoveAction = (previous: AdminResult | null, form: FormData) => Promise<AdminResult>

/**
 * Earlier and Later for an item in an order (a colour, a size, a photograph): two 44 px buttons
 * named after the item ("Move Ink earlier"). The new place is confirmed in a toast.
 */
export function MoveButtons({
  action,
  fields,
  label,
  first,
  last,
  horizontal = false,
}: {
  action: MoveAction
  fields: Record<string, string>
  /** What moves, in the buttons' names: "Ink", "size M", "the photograph". */
  label: string
  first: boolean
  last: boolean
  /** Photographs move left and right; lists move up and down. */
  horizontal?: boolean
}) {
  const [pending, startTransition] = useTransition()
  function move(direction: 'up' | 'down') {
    const data = new FormData()
    for (const [name, value] of Object.entries(fields)) data.set(name, value)
    data.set('direction', direction)
    startTransition(async () => {
      let result: AdminResult
      try {
        result = await action(null, data)
      } catch {
        result = { ok: false, message: 'Your changes could not be saved. Please check your connection and try again.' }
      }
      if (result.message) toast({ message: result.message, tone: result.ok ? 'success' : 'info' })
    })
  }
  return (
    <span className={styles.move}>
      <button type="button" className={styles.iconButton} onClick={() => move('up')} disabled={first || pending} aria-label={`Move ${label} earlier`}>
        <Icon name={horizontal ? 'chevron-left' : 'chevron-down'} size={18} className={horizontal ? undefined : styles.up} />
      </button>
      <button type="button" className={styles.iconButton} onClick={() => move('down')} disabled={last || pending} aria-label={`Move ${label} later`}>
        <Icon name={horizontal ? 'chevron-right' : 'chevron-down'} size={18} />
      </button>
    </span>
  )
}

/* ───────────────────────── Colours ───────────────────────── */

export interface ColourItem {
  id: number
  name: string
  hex: string
}

/** The product's colours in order: edit (name and swatch colour) and move each. */
export function ColourList({ slug, colours, editable }: { slug: string; colours: ColourItem[]; editable: boolean }) {
  return (
    <ul className={styles.list} aria-label="Colours">
      {colours.map((colour, index) => (
        <ColourRow key={colour.id} slug={slug} colour={colour} editable={editable} first={index === 0} last={index === colours.length - 1} />
      ))}
    </ul>
  )
}

function ColourRow({ slug, colour, editable, first, last }: { slug: string; colour: ColourItem; editable: boolean; first: boolean; last: boolean }) {
  const [editing, setEditing] = useState(false)
  return (
    <li className={styles.row}>
      {editing ? (
        <ColourForm slug={slug} colour={colour} onDone={() => setEditing(false)} />
      ) : (
        <>
          <span className={styles.swatch} style={{ backgroundColor: colour.hex }} aria-hidden="true" />
          <span className={styles.rowName}>
            {colour.name} <span className={styles.muted}>{colour.hex}</span>
          </span>
          {editable ? (
            <span className={styles.rowActions}>
              <Button variant="text" onClick={() => setEditing(true)}>
                Edit<span className="visually-hidden"> {colour.name}</span>
              </Button>
              <MoveButtons action={moveColourAction} fields={{ product: slug, colourId: String(colour.id) }} label={colour.name} first={first} last={last} />
            </span>
          ) : null}
        </>
      )}
    </li>
  )
}

/**
 * A colour's name and swatch colour: adding one (no `colour`) or changing one. `firstSizes`: the
 * product has no sizes yet, so its first colour brings them, starting from these.
 */
export function ColourForm({ slug, colour, firstSizes, onDone }: { slug: string; colour?: ColourItem; firstSizes?: string; onDone?: () => void }) {
  const id = useId()
  const [hex, setHex] = useState(colour?.hex ?? DEFAULT_SWATCH)
  const form = useAdminForm(colour ? updateColourAction : addColourAction, {
    resetOnSuccess: !colour,
    onSuccess: (result) => {
      if (result.message) toast({ message: result.message })
      if (!colour) setHex(DEFAULT_SWATCH)
      onDone?.()
    },
  })
  return (
    <form onSubmit={form.onSubmit} noValidate className={styles.inlineForm} aria-label={colour ? `Edit ${colour.name}` : 'Add colour'}>
      <input type="hidden" name="product" value={slug} />
      {colour ? <input type="hidden" name="colourId" value={colour.id} /> : null}
      <Field id={`${id}-name`} label={colour ? 'Name' : 'New colour'} hint={colour ? undefined : firstSizes === undefined ? 'Added in every size, with 0 in stock.' : 'For example Sky.'} error={form.errors.name}>
        {(field) => <TextInput {...field} name="name" defaultValue={colour?.name} maxLength={30} autoComplete="off" disabled={form.pending} autoFocus={Boolean(colour)} />}
      </Field>
      <Field id={`${id}-hex`} label="Swatch colour" error={form.errors.hex}>
        {(field) => (
          <span className={styles.hexPair}>
            <input
              {...field}
              type="color"
              name="hex"
              value={hex.toLowerCase()}
              onChange={(e) => setHex(e.currentTarget.value.toUpperCase())}
              className={styles.colourInput}
              disabled={form.pending}
            />
            <span className={styles.muted}>{hex.toUpperCase()}</span>
          </span>
        )}
      </Field>
      {firstSizes === undefined ? null : (
        <Field id={`${id}-sizes`} label="Sizes" hint="In display order, separated by commas. Stock starts at 0." error={form.errors.sizes}>
          {(field) => <TextInput {...field} name="sizes" defaultValue={firstSizes} autoComplete="off" disabled={form.pending} />}
        </Field>
      )}
      <FormAlert form={form} />
      <span className={styles.formButtons}>
        <Button type="submit" variant="secondary" loading={form.pending} loadingLabel={colour ? 'Saving the colour' : 'Adding the colour'}>
          {colour ? 'Save colour' : 'Add colour'}
        </Button>
        {onDone && colour ? (
          <Button variant="text" onClick={onDone}>
            Cancel
          </Button>
        ) : null}
      </span>
    </form>
  )
}

/* ───────────────────────── Sizes ───────────────────────── */

/** The product's sizes in order (the same in every colour): rename and move each. */
export function SizeList({ slug, sizes, editable }: { slug: string; sizes: string[]; editable: boolean }) {
  return (
    <ul className={styles.list} aria-label="Sizes">
      {sizes.map((size, index) => (
        <SizeRow key={size} slug={slug} size={size} editable={editable} first={index === 0} last={index === sizes.length - 1} />
      ))}
    </ul>
  )
}

function SizeRow({ slug, size, editable, first, last }: { slug: string; size: string; editable: boolean; first: boolean; last: boolean }) {
  const [editing, setEditing] = useState(false)
  return (
    <li className={styles.row}>
      {editing ? (
        <SizeForm slug={slug} from={size} onDone={() => setEditing(false)} />
      ) : (
        <>
          <span className={styles.rowName}>{size === 'One size' ? size : `Size ${size}`}</span>
          {editable ? (
            <span className={styles.rowActions}>
              <Button variant="text" onClick={() => setEditing(true)}>
                Rename<span className="visually-hidden"> size {size}</span>
              </Button>
              <MoveButtons action={moveSizeAction} fields={{ product: slug, size }} label={`size ${size}`} first={first} last={last} />
            </span>
          ) : null}
        </>
      )}
    </li>
  )
}

/** Adding a size (no `from`) or renaming one in every colour. */
export function SizeForm({ slug, from, onDone }: { slug: string; from?: string; onDone?: () => void }) {
  const id = useId()
  const form = useAdminForm(from ? renameSizeAction : addSizeAction, {
    resetOnSuccess: !from,
    onSuccess: (result) => {
      if (result.message) toast({ message: result.message })
      onDone?.()
    },
  })
  return (
    <form onSubmit={form.onSubmit} noValidate className={styles.inlineForm} aria-label={from ? `Rename size ${from}` : 'Add size'}>
      <input type="hidden" name="product" value={slug} />
      {from ? <input type="hidden" name="from" value={from} /> : null}
      <Field
        id={`${id}-size`}
        label={from ? `New name for size ${from}` : 'New size'}
        hint={from ? 'Stock and Notify me requests are kept. Past orders keep the old name.' : 'Added in every colour, with 0 in stock. For example XXL or 48.'}
        error={form.errors.size}
      >
        {(field) => <TextInput {...field} name="size" defaultValue={from} maxLength={12} autoComplete="off" autoCapitalize="characters" disabled={form.pending} autoFocus={Boolean(from)} />}
      </Field>
      <FormAlert form={form} />
      <span className={styles.formButtons}>
        <Button type="submit" variant="secondary" loading={form.pending} loadingLabel={from ? 'Saving the size' : 'Adding the size'}>
          {from ? 'Save size' : 'Add size'}
        </Button>
        {from && onDone ? (
          <Button variant="text" onClick={onDone}>
            Cancel
          </Button>
        ) : null}
      </span>
    </form>
  )
}

/* ───────────────────────── SKUs ───────────────────────── */

/** One size's SKU in the sizes table, with Change to edit it in place (SKUs rarely change). */
export function SkuForm({ slug, variantId, sku, title }: { slug: string; variantId: number; sku: string; title: string }) {
  const id = useId()
  const [editing, setEditing] = useState(false)
  const form = useAdminForm(updateSkuAction, {
    onSuccess: (result) => {
      if (result.message) toast({ message: result.message })
      setEditing(false)
    },
  })
  if (!editing) {
    return (
      <span className={styles.skuText}>
        <span>{sku}</span>
        <Button variant="text" onClick={() => setEditing(true)} className={styles.skuChange}>
          Change<span className="visually-hidden"> the SKU of {title}</span>
        </Button>
      </span>
    )
  }
  return (
    <form onSubmit={form.onSubmit} noValidate className={styles.skuForm} aria-label={`SKU of ${title}`}>
      <input type="hidden" name="product" value={slug} />
      <input type="hidden" name="variantId" value={variantId} />
      <Field id={`${id}-sku`} label={<span className="visually-hidden">SKU of {title}</span>} error={form.errors.sku}>
        {(field) => (
          <TextInput
            {...field}
            name="sku"
            defaultValue={sku}
            maxLength={40}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            disabled={form.pending}
            className={styles.skuInput}
            autoFocus
          />
        )}
      </Field>
      <span className={styles.skuButtons}>
        <Button type="submit" variant="text" loading={form.pending} loadingLabel="Saving the SKU" className={styles.skuSave}>
          Save<span className="visually-hidden"> the SKU of {title}</span>
        </Button>
        <Button variant="text" onClick={() => setEditing(false)} className={styles.skuSave}>
          Cancel
        </Button>
      </span>
      <FormAlert form={form} className={styles.skuAlert} />
    </form>
  )
}
