'use client'

import { useId, useRef, useState } from 'react'
import {
  addColourAction,
  addSizeAction,
  deletePartAction,
  moveColourAction,
  moveSizeAction,
  renameSizeAction,
  setOfferedAction,
  updateColourAction,
  updatePriceAction,
  updateSkuAction,
} from '@/app/actions/admin/products'
import { asSeen, DEFAULT_SWATCH, parseRupees, rupeesForField, sizeList, SWATCH_HINT } from '@/lib/admin-products'
import type { AdminResult } from '@/lib/admin-result'
import { COLOUR_FAMILIES, swatchFor, type SwatchesUsed } from '@/lib/colours'
import type { Paise } from '@/lib/money'
import { wasPriceIfSaved } from '@/lib/prior-price'
import { FormAlert, useAdminForm, type AdminForm } from '@/ui/admin/AdminForm'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { ConflictNotice } from '@/ui/admin/DraftBar'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { Chip } from '@/ui/admin/StatusChip'
import { pageRead } from '@/ui/admin/PageRead'
import { useLateRefusal } from '@/ui/admin/useLateRefusal'
import { useSendOnce } from '@/ui/admin/useSendOnce'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { Select } from '@/ui/Select'
import { inSentence } from '@/ui/ShopTheLook/words'
import { stillIn } from '@/ui/still-there'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { useFocusOnceDrawn } from '@/ui/useFocusOnceDrawn'
import { useSending } from '@/ui/useSending'
import { OpeningStock } from '../OpeningStock'
import { priceOutcome, type PriceState } from '../price-words'
import styles from './product.module.css'

/* ───────────────────────── Price ───────────────────────── */

/**
 * The price and the sale price, typed in rupees (GST included, as customers see them). Says what
 * customers will see before it is saved: a sale price must be lower than the price, and shows a
 * "was" price only when it is below every price of the last 30 days (src/lib/prior-price.ts). A
 * price someone else saves meanwhile replaces what the fields show, unless something has been typed:
 * saving that is then refused, with who and when.
 */
export function PriceForm({
  slug,
  name,
  price,
  salePrice,
  until,
  priorPrice,
  lowest,
  state,
}: {
  slug: string
  name: string
  price: Paise
  salePrice: Paise | null
  /** When a sale begins or ends next, as an ISO time; blank when none is set. */
  until: string
  /** The "was" price shown beside the sale price now, or once it is published. */
  priorPrice: Paise | null
  /** The lowest price it was offered at in the last 30 days; null when it was not published. */
  lowest: Paise | null
  state: PriceState
}) {
  const id = useId()
  // A draft without a price yet starts with an empty field.
  const texts = { price: price ? rupeesForField(price) : '', sale: rupeesForField(salePrice) }
  const [priceText, setPriceText] = useState(texts.price)
  const [saleText, setSaleText] = useState(texts.sale)
  const stored = asSeen(price, salePrice)
  const [seen, setSeen] = useState({ prices: stored, until })
  const [edited, setEdited] = useState(false)
  if ((seen.prices !== stored || seen.until !== until) && !edited) {
    setSeen({ prices: stored, until })
    setPriceText(texts.price)
    setSaleText(texts.sale)
  }
  const form = useAdminForm(updatePriceAction, {
    onSuccess: (result) => {
      setEdited(false)
      if (result.message) toast({ message: result.message })
    },
  })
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
            state,
            saved: state !== 'draft' && sale === salePrice,
          })
  return (
    <OfficeForm onSubmit={form.onSubmit} noValidate className={styles.stack} aria-label="Price">
      <input type="hidden" name="product" value={slug} />
      <input type="hidden" name="seen" value={seen.prices} />
      <input type="hidden" name="seenUntil" value={seen.until} />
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
              onChange={(e) => {
                setEdited(true)
                setPriceText(e.currentTarget.value)
              }}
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
              onChange={(e) => {
                setEdited(true)
                setSaleText(e.currentTarget.value)
              }}
              disabled={form.pending}
              className="price"
            />
          )}
        </Field>
      </div>
      {preview && !form.errors.price && !form.errors.salePrice ? <p className={styles.preview}>{preview}</p> : null}
      <Refused form={form} />
      <div>
        <Button type="submit" variant="secondary" loading={form.pending} loadingLabel="Saving price">
          Save price
        </Button>
      </div>
    </OfficeForm>
  )
}

/** A form's refusal: who saved first and the button that opens their version, or what no field shows. */
export function Refused({ form }: { form: AdminForm<AdminResult & { conflict?: true }> }) {
  return form.result && !form.result.ok && form.result.conflict ? <ConflictNotice message={form.result.message} /> : <FormAlert form={form} />
}

/* ───────────────────────── Actions beside a row ───────────────────────── */

type RowAction = (previous: AdminResult | null, form: FormData) => Promise<AdminResult>

/**
 * A form that opens in place of its row: the button that opened it has the keyboard again once the form has
 * gone, whether it was saved or left. Whoever is at another form by then, as the answer took a while, stays there.
 */
export function useFormInPlace() {
  const [editing, setEditing] = useState(false)
  const openerRef = useRef<HTMLButtonElement>(null)
  const focus = useFocusOnceDrawn()
  const edit = () => setEditing(true)
  const done = () => {
    setEditing(false)
    focus(() => (stillIn() ? openerRef.current : null))
  }
  return { editing, openerRef, edit, done }
}

/**
 * Runs an action that needs no form or question, from a button beside a row, and says the outcome in a toast.
 * The button keeps the keyboard meanwhile, and another press does nothing.
 */
function useRowAction(action: RowAction) {
  const [pending, startSending] = useSending()
  const late = useLateRefusal()
  const send = useSendOnce(action, { opened: pageRead })
  function run(fields: Record<string, string>) {
    if (pending) return
    const data = new FormData()
    for (const [name, value] of Object.entries(fields)) data.set(name, value)
    const from = late.madeOn()
    startSending(async () => {
      const result = await send(null, data)
      if (!result.ok && late.tell(result, from)) return
      if (result.message) toast({ message: result.message, tone: result.ok ? 'success' : 'info' })
    })
  }
  return { pending, run }
}

/**
 * Hide or Show for a colour, a size in every colour, or one colour in one size (`part`:
 * `colourId`, `size` or `variantId`). Hidden, it is nowhere in the shop and keeps its stock here.
 */
export function ShowOrHide({ slug, part, name, hidden }: { slug: string; part: Record<string, string>; name: string; hidden: boolean }) {
  const { pending, run } = useRowAction(setOfferedAction)
  return (
    <Button variant="text" aria-disabled={pending || undefined} onClick={() => run({ product: slug, ...part, offered: hidden ? '1' : '0' })}>
      {hidden ? 'Show' : 'Hide'}
      <span className="visually-hidden"> {name}</span>
    </Button>
  )
}

/** Delete, with a confirmation, for a colour or a size never sold and with no stock. */
function DeletePart({ slug, part, name, children }: { slug: string; part: Record<string, string>; name: string; children: string }) {
  return (
    <ConfirmDialog
      trigger={{ label: 'Delete', variant: 'text', hiddenText: ` ${name}` }}
      title={`Delete ${name}?`}
      confirmLabel={`Delete ${name}`}
      pendingLabel="Deleting"
      hidden={{ product: slug, ...part }}
      action={deletePartAction}
    >
      <p>{children}</p>
    </ConfirmDialog>
  )
}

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
  action: RowAction
  fields: Record<string, string>
  /** What moves, in the buttons' names: "Ink", "size M", "the photograph". */
  label: string
  first: boolean
  last: boolean
  /** Photographs move left and right; lists move up and down. */
  horizontal?: boolean
}) {
  const { pending, run } = useRowAction(action)
  const move = (direction: 'up' | 'down') => run({ ...fields, direction })
  return (
    <span className={styles.move}>
      <button type="button" className={styles.iconButton} onClick={() => move('up')} disabled={first} aria-disabled={pending || undefined} aria-label={`Move ${label} earlier`}>
        <Icon name={horizontal ? 'chevron-left' : 'chevron-down'} size={18} className={horizontal ? undefined : styles.up} />
      </button>
      <button type="button" className={styles.iconButton} onClick={() => move('down')} disabled={last} aria-disabled={pending || undefined} aria-label={`Move ${label} later`}>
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
  /** What the shop's colour filter lists it under; null is its own name. */
  family: string | null
  hidden: boolean
  deletable: boolean
  /** Hidden, with photographs and stock of its own: ready to be shown. */
  ready: boolean
}

/** The product's colours in order: edit (name, swatch and filter colour), hide or show, delete and move each. */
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
  const { editing, openerRef, edit, done } = useFormInPlace()
  return (
    <li className={styles.row}>
      {editing ? (
        <ColourForm slug={slug} colour={colour} onDone={done} />
      ) : (
        <>
          <span className={styles.swatch} style={{ backgroundColor: colour.hex }} aria-hidden="true" />
          <span className={styles.rowName}>
            <span>
              {colour.name} <span className={styles.muted}>{colour.family && colour.family !== colour.name ? `Filtered as ${colour.family}` : colour.hex}</span>
            </span>
            {colour.hidden ? <Chip tone="neutral">Hidden</Chip> : null}
            {colour.ready ? <span className={styles.muted}>It has photographs and stock. Choose Show to offer it in the shop.</span> : null}
          </span>
          {editable ? (
            <span className={styles.rowActions}>
              <Button ref={openerRef} variant="text" onClick={edit}>
                Edit<span className="visually-hidden"> {colour.name}</span>
              </Button>
              <ShowOrHide slug={slug} part={{ colourId: String(colour.id) }} name={colour.name} hidden={colour.hidden} />
              {colour.deletable ? (
                <DeletePart slug={slug} part={{ colourId: String(colour.id) }} name={colour.name}>
                  Its sizes and photographs will also be deleted. This cannot be undone. It has never been sold and has no stock.
                </DeletePart>
              ) : null}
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
 * product has no sizes yet, so its first colour brings them, starting from these. A new colour takes
 * its opening stock with it, a box for each of `sizes`.
 */
export function ColourForm({
  slug,
  colour,
  sizes = [],
  firstSizes,
  swatches = {},
  inShop = false,
  onDone,
}: {
  slug: string
  colour?: ColourItem
  sizes?: string[]
  firstSizes?: string
  /** The swatches of the colours the shop has, which a new colour of the same name starts with. */
  swatches?: SwatchesUsed
  /** The product is published: a new colour starts hidden. */
  inShop?: boolean
  onDone?: () => void
}) {
  const id = useId()
  // What the colour was when the form was opened: a change someone else has saved since is not written over.
  const [opened] = useState(colour ? asSeen(colour.name, colour.hex, colour.family) : null)
  const [chosen, setChosen] = useState<string | null>(null)
  const [name, setName] = useState('')
  const hex = (chosen ?? colour?.hex ?? swatchFor(name, swatches) ?? DEFAULT_SWATCH).toUpperCase()
  const [typedSizes, setTypedSizes] = useState(firstSizes ?? '')
  const form = useAdminForm(colour ? updateColourAction : addColourAction, {
    resetOnSuccess: !colour,
    onSuccess: (result) => {
      if (result.message) toast({ message: result.message })
      if (!colour) {
        setChosen(null)
        setName('')
      }
      onDone?.()
    },
  })
  return (
    <OfficeForm onSubmit={form.onSubmit} noValidate className={styles.inlineForm} aria-label={colour ? `Edit ${colour.name}` : 'Add colour'}>
      <input type="hidden" name="product" value={slug} />
      {colour ? <input type="hidden" name="colourId" value={colour.id} /> : null}
      {opened ? <input type="hidden" name="seen" value={opened} /> : null}
      <Field id={`${id}-name`} label={colour ? 'Name' : 'New colour'} hint={colour ? undefined : inShop ? 'Added in every size and hidden from the shop until you choose Show.' : 'For example Sky.'} error={form.errors.name}>
        {(field) =>
          colour ? (
            <TextInput {...field} name="name" defaultValue={colour.name} maxLength={30} autoComplete="off" disabled={form.pending} autoFocus />
          ) : (
            <TextInput {...field} name="name" value={name} onChange={(e) => setName(e.currentTarget.value)} maxLength={30} autoComplete="off" disabled={form.pending} />
          )
        }
      </Field>
      <Field id={`${id}-hex`} label="Swatch colour" hint={SWATCH_HINT} error={form.errors.hex}>
        {(field) => (
          <span className={styles.hexPair}>
            <input
              {...field}
              type="color"
              name="hex"
              value={hex.toLowerCase()}
              onChange={(e) => setChosen(e.currentTarget.value)}
              className={styles.colourInput}
              disabled={form.pending}
            />
            <span className={styles.muted}>{hex}</span>
          </span>
        )}
      </Field>
      <Field id={`${id}-family`} label="Filter as" optional hint="The colour it is listed under in the shop’s colour filter." error={form.errors.family}>
        {(field) => (
          <Select {...field} name="family" defaultValue={colour?.family ?? ''} disabled={form.pending}>
            <option value="">Its own name</option>
            {COLOUR_FAMILIES.map((family) => (
              <option key={family.name} value={family.name}>
                {family.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {firstSizes === undefined ? null : (
        <Field id={`${id}-sizes`} label="Sizes" hint="In display order, separated by commas." error={form.errors.sizes}>
          {(field) => <TextInput {...field} name="sizes" value={typedSizes} onChange={(e) => setTypedSizes(e.currentTarget.value)} autoComplete="off" disabled={form.pending} />}
        </Field>
      )}
      {!colour && name.trim() ? (
        <OpeningStock id={id} items={(firstSizes === undefined ? sizes : sizeList(typedSizes)).map((size) => ({ key: size, label: size }))} errors={form.errors} disabled={form.pending} />
      ) : null}
      <Refused form={form} />
      <span className={styles.formButtons}>
        <Button type="submit" variant="secondary" loading={form.pending} loadingLabel={colour ? 'Saving colour' : 'Adding colour'}>
          {colour ? 'Save colour' : 'Add colour'}
        </Button>
        {onDone && colour ? (
          <Button variant="text" onClick={onDone}>
            Cancel
          </Button>
        ) : null}
      </span>
    </OfficeForm>
  )
}

/* ───────────────────────── Sizes ───────────────────────── */

export interface SizeItem {
  size: string
  hidden: boolean
  deletable: boolean
}

/** The product's sizes in order (the same in every colour): rename, hide or show, delete and move each. */
export function SizeList({ slug, sizes, editable }: { slug: string; sizes: SizeItem[]; editable: boolean }) {
  return (
    <ul className={styles.list} aria-label="Sizes">
      {sizes.map((item, index) => (
        <SizeRow key={item.size} slug={slug} item={item} editable={editable} first={index === 0} last={index === sizes.length - 1} />
      ))}
    </ul>
  )
}

function SizeRow({ slug, item, editable, first, last }: { slug: string; item: SizeItem; editable: boolean; first: boolean; last: boolean }) {
  const { size, hidden, deletable } = item
  const { editing, openerRef, edit, done } = useFormInPlace()
  return (
    <li className={styles.row}>
      {editing ? (
        <SizeForm slug={slug} from={size} onDone={done} />
      ) : (
        <>
          <span className={styles.rowName}>
            <span>{size === 'One size' ? size : `Size ${size}`}</span>
            {hidden ? <Chip tone="neutral">Hidden</Chip> : null}
          </span>
          {editable ? (
            <span className={styles.rowActions}>
              <Button ref={openerRef} variant="text" onClick={edit}>
                Rename<span className="visually-hidden"> size {size}</span>
              </Button>
              <ShowOrHide slug={slug} part={{ size }} name={`size ${size}`} hidden={hidden} />
              {deletable ? (
                <DeletePart slug={slug} part={{ size }} name={`size ${size}`}>
                  It will be deleted from every colour, with its garment measurements. This cannot be undone. It has never been sold and has no stock.
                </DeletePart>
              ) : null}
              <MoveButtons action={moveSizeAction} fields={{ product: slug, size }} label={`size ${size}`} first={first} last={last} />
            </span>
          ) : null}
        </>
      )}
    </li>
  )
}

/** Adding a size (no `from`), with its opening stock in each of `colours`, or renaming one in every colour. */
export function SizeForm({ slug, from, colours = [], onDone }: { slug: string; from?: string; colours?: { id: number; name: string }[]; onDone?: () => void }) {
  const id = useId()
  const [size, setSize] = useState(from ?? '')
  const form = useAdminForm(from ? renameSizeAction : addSizeAction, {
    resetOnSuccess: !from,
    onSuccess: (result) => {
      if (result.message) toast({ message: result.message })
      if (!from) setSize('')
      onDone?.()
    },
  })
  return (
    <OfficeForm onSubmit={form.onSubmit} noValidate className={styles.inlineForm} aria-label={from ? `Rename size ${from}` : 'Add size'}>
      <input type="hidden" name="product" value={slug} />
      {from ? <input type="hidden" name="from" value={from} /> : null}
      <Field
        id={`${id}-size`}
        label={from ? `New name for size ${from}` : 'New size'}
        hint={from ? 'Stock and Notify me requests are kept. Past orders keep the old name.' : 'Added in every colour. For example XXL or 48.'}
        error={form.errors.size}
      >
        {(field) => <TextInput {...field} name="size" value={size} onChange={(e) => setSize(e.currentTarget.value)} maxLength={12} autoComplete="off" autoCapitalize="characters" disabled={form.pending} autoFocus={Boolean(from)} />}
      </Field>
      {!from && size.trim() ? (
        <OpeningStock id={id} items={colours.map((c) => ({ key: String(c.id), label: colours.length > 1 ? c.name : size.trim() }))} errors={form.errors} disabled={form.pending} />
      ) : null}
      <FormAlert form={form} />
      <span className={styles.formButtons}>
        <Button type="submit" variant="secondary" loading={form.pending} loadingLabel={from ? 'Saving size' : 'Adding size'}>
          {from ? 'Save size' : 'Add size'}
        </Button>
        {from && onDone ? (
          <Button variant="text" onClick={onDone}>
            Cancel
          </Button>
        ) : null}
      </span>
    </OfficeForm>
  )
}

/* ───────────────────────── SKUs ───────────────────────── */

/** One size's SKU in the sizes table, with Change to edit it in place (SKUs rarely change). */
export function SkuForm({ slug, variantId, sku, title }: { slug: string; variantId: number; sku: string; title: string }) {
  const id = useId()
  const { editing, openerRef, edit, done } = useFormInPlace()
  const form = useAdminForm(updateSkuAction, {
    onSuccess: (result) => {
      if (result.message) toast({ message: result.message })
      done()
    },
  })
  if (!editing) {
    return (
      <span className={styles.skuText}>
        <span>{sku}</span>
        <Button ref={openerRef} variant="text" onClick={edit} className={styles.skuChange}>
          Change<span className="visually-hidden"> the SKU of {inSentence(title)}</span>
        </Button>
      </span>
    )
  }
  return (
    <OfficeForm onSubmit={form.onSubmit} noValidate className={styles.skuForm} aria-label={`SKU of ${inSentence(title)}`}>
      <input type="hidden" name="product" value={slug} />
      <input type="hidden" name="variantId" value={variantId} />
      <Field id={`${id}-sku`} label={<span className="visually-hidden">SKU of {inSentence(title)}</span>} error={form.errors.sku}>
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
        <Button type="submit" variant="text" loading={form.pending} loadingLabel="Saving" className={styles.skuSave}>
          Save<span className="visually-hidden"> the SKU of {inSentence(title)}</span>
        </Button>
        <Button variant="text" onClick={done} className={styles.skuSave}>
          Cancel
        </Button>
      </span>
      <FormAlert form={form} className={styles.skuAlert} />
    </OfficeForm>
  )
}
