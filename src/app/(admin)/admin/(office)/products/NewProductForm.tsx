'use client'

import { useId, useState } from 'react'
import { createProductAction } from '@/app/actions/admin/products'
import { DEFAULT_SWATCH, parseRupees, sizeList, sizesFor, slugify, SWATCH_HINT, type ChartSizeNames } from '@/lib/admin-products'
import { swatchFor, type SwatchesUsed } from '@/lib/colours'
import type { SizeSystem } from '@/lib/sizes'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { LeaveGuard, useUnsavedChanges } from '@/ui/admin/DraftBar'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { useRouterHere } from '@/ui/admin/useRouterHere'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { OpeningStock } from './OpeningStock'
import { SizeSystemField, type SizeSystemOption } from './ProductFields'
import { priceOutcome } from './price-words'
import styles from './details.module.css'

export interface NewProductFormProps {
  /** The shop's categories, each with the size system a new product in it starts with. */
  categories: { id: number; name: string; hidden: boolean; sizeSystem: SizeSystem }[]
  /** The sizes of each live size chart (Catalogue, Size guide). */
  chartSizes: ChartSizeNames
  sizeSystems: readonly SizeSystemOption[]
  /** The swatches of the colours the shop has, which a new colour of the same name starts with. */
  swatches: SwatchesUsed
  /** The category to start with, when the page was opened from one. */
  categoryId?: number
}

/**
 * Add product: a name and a category are enough to save a draft. Its price and its first colour
 * with its sizes may be added at once; the product's own page then lists what is still to come.
 */
export function NewProductForm({ categories, chartSizes, sizeSystems, swatches, categoryId }: NewProductFormProps) {
  const id = useId()
  const router = useRouterHere()
  const [name, setName] = useState('')
  const [slug, setSlug] = useState<string | null>(null)
  const [category, setCategory] = useState(categoryId ? String(categoryId) : '')
  const [price, setPrice] = useState('')
  const [colour, setColour] = useState('')
  const [chosenSwatch, setChosenSwatch] = useState<string | null>(null)
  const [chosenSystem, setChosenSystem] = useState<SizeSystem | null>(null)
  const [typedSizes, setTypedSizes] = useState<string | null>(null)
  const [saves, setSaves] = useState(0)
  const formId = `${id}-form`
  const dirty = useUnsavedChanges(formId, saves)
  const form = useAdminForm(createProductAction, {
    onSuccess: (result) => {
      setSaves((n) => n + 1)
      if (result.message) toast({ message: result.message })
      if ('slug' in result && typeof result.slug === 'string') router.push(`/admin/products/${result.slug}`)
    },
  })
  const e = form.errors
  const address = slug ?? slugify(name)
  const system = chosenSystem ?? categories.find((c) => String(c.id) === category)?.sizeSystem ?? 'shirt'
  const sizes = typedSizes ?? sizesFor(system, chartSizes).join(', ')
  const full = parseRupees(price)

  return (
    <>
      <OfficeForm id={formId} onSubmit={form.onSubmit} noValidate className={styles.form} aria-label="New product">
        {/* Held while it is added: what was typed then would be left behind as the product's own page opens. */}
        <fieldset disabled={form.pending} className={styles.fieldset}>
          <legend className="visually-hidden">New product</legend>
          <section className={styles.section} aria-label="Name and category">
            <div className={styles.grid}>
              <Field id={`${id}-name`} label="Name" hint="For example The Oxford Shirt." error={e.name}>
                {(f) => <TextInput {...f} name="name" value={name} onChange={(event) => setName(event.currentTarget.value)} maxLength={80} autoComplete="off" />}
              </Field>
              <Field id={`${id}-category`} label="Category" hint="The collection the product is listed in. It also sets the product’s starting size system, HSN code and GST, with its fabric and care if they are set in Categories." error={e.categoryId}>
                {(f) => (
                  <Select {...f} name="categoryId" value={category} onChange={(event) => setCategory(event.currentTarget.value)}>
                    <option value="">Choose a category</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.hidden ? `${c.name} (hidden)` : c.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field id={`${id}-slug`} label="Web address" hint={`The product page: /products/${address || 'the-oxford-shirt'}. It can be changed later.`} error={e.slug}>
                {(f) => (
                  <TextInput {...f} name="slug" value={address} onChange={(event) => setSlug(event.currentTarget.value)} maxLength={80} autoComplete="off" autoCapitalize="none" spellCheck={false} />
                )}
              </Field>
              <Field id={`${id}-styleCode`} label="Style code" optional hint="Used to create the SKU of every size, for example OX-101. Leave blank to create it from the name." error={e.styleCode}>
                {(f) => <TextInput {...f} name="styleCode" maxLength={20} autoComplete="off" autoCapitalize="characters" spellCheck={false} />}
              </Field>
            </div>
            <div className={styles.newIn}>
              <Checkbox name="isNew" label="Show in New in" hint="Shown in the New in collection, on the home page and in search." defaultChecked />
            </div>
          </section>

          <section className={styles.section} aria-labelledby={`${id}-later`}>
            <h2 id={`${id}-later`} className={styles.sectionTitle}>
              Price and first colour
            </h2>
            <p className={styles.hint}>Optional. Each can be added or changed after saving.</p>
            <div className={styles.sectionBody}>
              <div className={styles.grid}>
                <Field id={`${id}-price`} label="Price" optional hint="The MRP in rupees, including GST." error={e.price}>
                  {(f) => <TextInput {...f} name="price" prefix="₹" inputMode="numeric" autoComplete="off" value={price} onChange={(event) => setPrice(event.currentTarget.value)} className="price" />}
                </Field>
                <Field id={`${id}-colourName`} label="Colour" optional hint="For example Sky. More colours can be added later." error={e.colourName}>
                  {(f) => <TextInput {...f} name="colourName" value={colour} onChange={(event) => setColour(event.currentTarget.value)} maxLength={30} autoComplete="off" />}
                </Field>
              </div>
              {full ? <p className={styles.hint}>{priceOutcome({ name: name.trim() || 'The product', price: full, salePrice: null, priorPrice: null, lowest: null, state: 'new' })}</p> : null}
              {colour.trim() ? (
                <div className={styles.grid}>
                  <Field id={`${id}-colourHex`} label="Swatch colour" hint={SWATCH_HINT} error={e.colourHex}>
                    {(f) => (
                      <input
                        {...f}
                        type="color"
                        name="colourHex"
                        value={(chosenSwatch ?? swatchFor(colour, swatches) ?? DEFAULT_SWATCH).toLowerCase()}
                        onChange={(event) => setChosenSwatch(event.currentTarget.value)}
                        className={styles.colourInput}
                      />
                    )}
                  </Field>
                  <SizeSystemField id={id} value={system} options={sizeSystems} error={e.sizeSystem} onChange={setChosenSystem} hint="Sets the size guide customers see." />
                  <Field id={`${id}-sizes`} label="Sizes" hint="In display order, separated by commas." error={e.sizes}>
                    {(f) => <TextInput {...f} name="sizes" value={sizes} onChange={(event) => setTypedSizes(event.currentTarget.value)} autoComplete="off" />}
                  </Field>
                </div>
              ) : null}
              {colour.trim() ? <OpeningStock id={id} items={sizeList(sizes).map((size) => ({ key: size, label: size }))} errors={e} disabled={form.pending} /> : null}
            </div>
          </section>
        </fieldset>

        <div className={styles.submit}>
          <FormAlert form={form} summary />
          <Button type="submit" size="lg" loading={form.pending} loadingLabel="Saving draft">
            Save draft
          </Button>
          <p className={styles.hint}>Not visible to customers until you publish it.</p>
        </div>
      </OfficeForm>
      <LeaveGuard active={dirty} />
    </>
  )
}
