'use client'

import { useRouter } from 'next/navigation'
import { useId, useMemo, useState, type ReactNode } from 'react'
import { createProductAction, updateDetailsAction } from '@/app/actions/admin/products'
import {
  CARE_SYMBOLS,
  DEFAULT_SWATCH,
  LOOK_SLOTS,
  MEASUREMENT_ROWS,
  PRODUCT_LABELS,
  SIZE_SYSTEMS,
  parseRupees,
  sizeList,
  sizesFor,
  slugify,
  type CareSymbolKey,
  type ChartSizeNames,
} from '@/lib/admin-products'
import { APPAREL_THRESHOLD } from '@/lib/gst'
import { formatINR } from '@/lib/money'
import type { SizeSystem } from '@/lib/sizes'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { LeaveGuard, useUnsavedChanges } from '@/ui/admin/DraftBar'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { Textarea } from '@/ui/Textarea'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { priceOutcome } from './price-words'
import styles from './details.module.css'

/** Every field as the form starts with it (strings, as they are typed). */
export interface ProductFormValues {
  name: string
  fabricLine: string
  slug: string
  categoryId: string
  fabricId: string
  summary: string
  /** Separated by commas. */
  searchWords: string
  /** Paragraphs separated by an empty line. */
  description: string
  /** One a line. */
  features: string
  composition: string
  outer: string
  lining: string
  care: { symbol: CareSymbolKey; label: string }[]
  careNote: string
  countryOfOrigin: string
  manufactureMonth: string
  importMonth: string
  styleCode: string
  sizeSystem: SizeSystem
  fit: string
  guideNote: string
  modelHeight: string
  modelSize: string
  modelNote: string
  measurements: { label: string; point: string; bySize: Record<string, string> }[]
  hsn: string
  gstKind: 'apparel' | 'fixed'
  gstRate: string
  label: string
  isNew: boolean
  look: string[]
}

export interface ProductFormOptions {
  /** The shop's categories. `hidden`: hidden from the shop in Catalogue, Categories (its collection answers “not found”; the product stays on sale). */
  categories: { id: number; name: string; hidden?: boolean }[]
  fabrics: { id: number; name: string }[]
  products: { slug: string; name: string; fabricLine: string; status: 'draft' | 'active' | 'archived' }[]
  /** The sizes of each live size chart (Catalogue, Size guide), which a new product starts with. */
  chartSizes: ChartSizeNames
}

export type ProductDetailsFormProps =
  | {
      mode: 'new'
      initial: ProductFormValues
      options: ProductFormOptions
    }
  | {
      mode: 'edit'
      initial: ProductFormValues
      options: ProductFormOptions
      /** The product's address now. */
      slug: string
      /** The product's sizes, for the measurements and the model's size. */
      sizes: string[]
      /** Only while the product has never been published. */
      slugEditable: boolean
    }

/**
 * The product's words and settings (ADMIN.md, screen 5): adding a product (with its price, first
 * colour and sizes, saved as a draft) and editing one. Every field is labelled, with its problem
 * beside it after saving; what was typed stays after a refusal.
 */
export function ProductDetailsForm(props: ProductDetailsFormProps) {
  const { mode, initial, options } = props
  const id = useId()
  const router = useRouter()
  const isNew = mode === 'new'
  const currentSlug = mode === 'edit' ? props.slug : null

  const [name, setName] = useState(initial.name)
  const [slug, setSlug] = useState(initial.slug)
  const [slugTouched, setSlugTouched] = useState(!isNew)
  const [sizeSystem, setSizeSystem] = useState<SizeSystem>(initial.sizeSystem)
  const [sizesText, setSizesText] = useState(() => sizesFor(initial.sizeSystem, options.chartSizes).join(', '))
  const [sizesTouched, setSizesTouched] = useState(false)
  const [gstKind, setGstKind] = useState(initial.gstKind)
  const [price, setPrice] = useState('')
  const [salePrice, setSalePrice] = useState('')
  const [care, setCare] = useState<Record<string, boolean>>(() => Object.fromEntries(initial.care.map((c) => [c.symbol, true])))
  // Each save: what is on screen is what is stored (the guard stops asking before leaving).
  const [saves, setSaves] = useState(0)
  const formId = `${id}-form`
  const dirty = useUnsavedChanges(formId, saves)

  const form = useAdminForm(isNew ? createProductAction : updateDetailsAction, {
    onSuccess: (result) => {
      setSaves((n) => n + 1)
      if (result.message) toast({ message: result.message })
      const next = 'slug' in result && typeof result.slug === 'string' ? result.slug : (currentSlug ?? slug)
      router.push(`/admin/products/${next}`)
    },
  })
  const e = form.errors

  const sizes = useMemo(() => (mode === 'edit' ? props.sizes : sizeList(sizesText)), [mode, props, sizesText])
  const looks = options.products.filter((p) => p.slug !== currentSlug && p.status !== 'archived')

  return (
    <>
      <form id={formId} onSubmit={form.onSubmit} noValidate className={styles.form} aria-label={isNew ? 'New product' : 'Product details'}>
        {currentSlug ? <input type="hidden" name="product" value={currentSlug} /> : null}

        <Section title="Name and category">
          <div className={styles.grid}>
            <Field id={`${id}-name`} label="Name" hint="For example The Oxford Shirt." error={e.name}>
              {(f) => (
                <TextInput
                  {...f}
                  name="name"
                  value={name}
                  onChange={(event) => {
                    setName(event.currentTarget.value)
                    if (!slugTouched) setSlug(slugify(event.currentTarget.value))
                  }}
                  maxLength={80}
                  autoComplete="off"
                />
              )}
            </Field>
            <Field id={`${id}-fabricLine`} label="Fabric line" hint="Shown under the name, for example in Oxford cotton." error={e.fabricLine}>
              {(f) => <TextInput {...f} name="fabricLine" defaultValue={initial.fabricLine} maxLength={80} autoComplete="off" />}
            </Field>
            {isNew || (mode === 'edit' && props.slugEditable) ? (
              <Field
                id={`${id}-slug`}
                label="Web address"
                hint={`The product page: /products/${slug || 'the-oxford-shirt'}. It cannot be changed once the product has been published.`}
                error={e.slug}
              >
                {(f) => (
                  <TextInput
                    {...f}
                    name="slug"
                    value={slug}
                    onChange={(event) => {
                      setSlug(event.currentTarget.value)
                      setSlugTouched(true)
                    }}
                    maxLength={80}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                  />
                )}
              </Field>
            ) : (
              <div className={styles.fixed}>
                <p className={styles.fixedLabel}>Web address</p>
                <p>/products/{currentSlug}</p>
                <p className={styles.hint}>The web address cannot be changed once a product has been published.</p>
              </div>
            )}
          </div>
          <div className={styles.grid}>
            <Field id={`${id}-category`} label="Category" hint="The collection the product is listed in." error={e.categoryId}>
              {(f) => (
                <Select {...f} name="categoryId" defaultValue={initial.categoryId}>
                  <option value="">Choose a category</option>
                  {options.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.hidden ? `${c.name} (hidden)` : c.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field id={`${id}-fabric`} label="Fabric" optional hint="Links the product to its fabric page." error={e.fabricId}>
              {(f) => (
                <Select {...f} name="fabricId" defaultValue={initial.fabricId}>
                  <option value="">None</option>
                  {options.fabrics.map((fabric) => (
                    <option key={fabric.id} value={fabric.id}>
                      {fabric.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field id={`${id}-label`} label="Badge" optional hint="Shown on product cards. Sale and Low stock badges are added automatically." error={e.label}>
              {(f) => (
                <Select {...f} name="label" defaultValue={initial.label}>
                  <option value="">None</option>
                  {PRODUCT_LABELS.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          <Checkbox name="isNew" label="Show in New in" hint="Shown in the New in collection, on the home page and in search." defaultChecked={initial.isNew} />
        </Section>

        {isNew ? (
          <Section title="Price" description="Enter prices in rupees, including GST. The price is shown as the MRP on the product page.">
            <div className={styles.grid}>
              <Field id={`${id}-price`} label="Price" error={e.price}>
                {(f) => <TextInput {...f} name="price" prefix="₹" inputMode="numeric" autoComplete="off" value={price} onChange={(event) => setPrice(event.currentTarget.value)} className="price" />}
              </Field>
              <Field id={`${id}-salePrice`} label="Sale price" optional error={e.salePrice}>
                {(f) => (
                  <TextInput {...f} name="salePrice" prefix="₹" inputMode="numeric" autoComplete="off" value={salePrice} onChange={(event) => setSalePrice(event.currentTarget.value)} className="price" />
                )}
              </Field>
            </div>
            <PricePreview name={name.trim() || 'The product'} price={price} salePrice={salePrice} />
          </Section>
        ) : null}

        {isNew ? (
          <Section title="First colour and sizes" description="More colours and sizes can be added after saving. Stock starts at 0 for every size.">
            <div className={styles.grid}>
              <Field id={`${id}-colourName`} label="Colour" hint="For example Sky." error={e.colourName}>
                {(f) => <TextInput {...f} name="colourName" maxLength={30} autoComplete="off" />}
              </Field>
              <Field id={`${id}-colourHex`} label="Swatch colour" error={e.colourHex}>
                {(f) => <input {...f} type="color" name="colourHex" defaultValue={DEFAULT_SWATCH.toLowerCase()} className={styles.colourInput} />}
              </Field>
            </div>
            <div className={styles.grid}>
              <SizeSystemField id={id} value={sizeSystem} error={e.sizeSystem} onChange={(next) => {
                setSizeSystem(next)
                if (!sizesTouched) setSizesText(sizesFor(next, options.chartSizes).join(', '))
              }} />
              <Field id={`${id}-sizes`} label="Sizes" hint="In display order, separated by commas." error={e.sizes}>
                {(f) => (
                  <TextInput
                    {...f}
                    name="sizes"
                    value={sizesText}
                    onChange={(event) => {
                      setSizesText(event.currentTarget.value)
                      setSizesTouched(true)
                    }}
                    autoComplete="off"
                  />
                )}
              </Field>
            </div>
          </Section>
        ) : null}

        <Section title="Description">
          <Field id={`${id}-summary`} label="Summary" hint="One or two sentences, for search engines and shared links." error={e.summary}>
            {(f) => <Textarea {...f} name="summary" defaultValue={initial.summary} maxLength={300} rows={3} />}
          </Field>
          <Field
            id={`${id}-searchWords`}
            label="Search words"
            optional
            hint="Other words customers may type for this product, separated by commas, for example kurta, collarless. The name, colours, fabric and category are always searched. Not shown to customers."
            error={e.searchWords}
          >
            {(f) => <TextInput {...f} name="searchWords" defaultValue={initial.searchWords} maxLength={200} autoComplete="off" />}
          </Field>
          <Field id={`${id}-description`} label="Description" hint="Separate paragraphs with a blank line." error={e.description}>
            {(f) => <Textarea {...f} name="description" defaultValue={initial.description} rows={7} />}
          </Field>
          <Field id={`${id}-features`} label="Features" optional hint="One per line, listed below the description, for example Button-down collar." error={e.features}>
            {(f) => <Textarea {...f} name="features" defaultValue={initial.features} rows={4} />}
          </Field>
        </Section>

        <Section title="Fabric and care">
          <div className={styles.grid}>
            <Field id={`${id}-composition`} label="Composition" hint="For example 100% cotton, 140 g per square metre." error={e.composition}>
              {(f) => <TextInput {...f} name="composition" defaultValue={initial.composition} maxLength={200} autoComplete="off" />}
            </Field>
            <Field id={`${id}-lining`} label="Lining" optional error={e.lining}>
              {(f) => <TextInput {...f} name="lining" defaultValue={initial.lining} maxLength={120} autoComplete="off" />}
            </Field>
          </div>
          <Field id={`${id}-outer`} label="Fabric details" optional hint="Shown in Fabric & care, with the origin and weight." error={e.outer}>
            {(f) => <TextInput {...f} name="outer" defaultValue={initial.outer} maxLength={200} autoComplete="off" />}
          </Field>
          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>Care instructions</legend>
            <p className={styles.hint}>Choose the care symbols that apply and edit the wording if needed.</p>
            <ul className={styles.careList}>
              {CARE_SYMBOLS.map((symbol) => {
                const saved = initial.care.find((c) => c.symbol === symbol.symbol)
                const error = e[`careLabel.${symbol.symbol}`]
                return (
                  <li key={symbol.symbol} className={styles.careRow}>
                    <Checkbox
                      name={`care.${symbol.symbol}`}
                      label={symbol.label}
                      checked={Boolean(care[symbol.symbol])}
                      onChange={(event) => setCare((now) => ({ ...now, [symbol.symbol]: event.currentTarget.checked }))}
                    />
                    {care[symbol.symbol] ? (
                      <Field id={`${id}-care-${symbol.symbol}`} label={<span className="visually-hidden">Instruction for {symbol.label}</span>} error={error}>
                        {(f) => <TextInput {...f} name={`careLabel.${symbol.symbol}`} defaultValue={saved?.label ?? symbol.label} maxLength={80} autoComplete="off" />}
                      </Field>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          </fieldset>
          <Field id={`${id}-careNote`} label="Care note" optional hint="Additional care advice, shown in Fabric & care." error={e.careNote}>
            {(f) => <Textarea {...f} name="careNote" defaultValue={initial.careNote} maxLength={400} rows={2} />}
          </Field>
        </Section>

        <Section title="Size and fit">
          {isNew ? null : (
            <SizeSystemField id={id} value={sizeSystem} error={e.sizeSystem} onChange={setSizeSystem} hint="Sets the size guide customers see. Edit the sizes on the product’s page." />
          )}
          <div className={styles.grid}>
            <Field id={`${id}-fit`} label="Fit" optional hint="Shown below the sizes, for example Regular fit. We recommend your usual size." error={e.fit}>
              {(f) => <Textarea {...f} name="fit" defaultValue={initial.fit} maxLength={300} rows={2} />}
            </Field>
            <Field id={`${id}-guideNote`} label="Size guide note" optional hint="Shown in the size guide, for example About 10 cm of room at the chest." error={e.guideNote}>
              {(f) => <Textarea {...f} name="guideNote" defaultValue={initial.guideNote} maxLength={300} rows={2} />}
            </Field>
          </div>
          <div className={styles.grid}>
            <Field id={`${id}-modelHeight`} label="Model’s height" optional hint="In centimetres, for example 177." error={e.modelHeight}>
              {(f) => <TextInput {...f} name="modelHeight" defaultValue={initial.modelHeight} inputMode="numeric" maxLength={3} autoComplete="off" className={styles.short} />}
            </Field>
            <Field id={`${id}-modelSize`} label="Model’s size" optional error={e.modelSize}>
              {(f) => (
                <Select {...f} name="modelSize" defaultValue={initial.modelSize}>
                  <option value="">None</option>
                  {sizes.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          <Field id={`${id}-modelNote`} label="Fit on the model" optional hint="For example The shirt ends at the hips." error={e.modelNote}>
            {(f) => <TextInput {...f} name="modelNote" defaultValue={initial.modelNote} maxLength={200} autoComplete="off" />}
          </Field>
          {isNew ? (
            <p className={styles.hint}>Garment measurements can be added after saving.</p>
          ) : (
            <Measurements id={id} sizes={sizes} rows={initial.measurements} errors={e} />
          )}
        </Section>

        <Section title="Legal and tax" description="Shown in Product details on the product page and on the GST invoice.">
          <div className={styles.grid}>
            <Field id={`${id}-countryOfOrigin`} label="Country of origin" error={e.countryOfOrigin}>
              {(f) => <TextInput {...f} name="countryOfOrigin" defaultValue={initial.countryOfOrigin} maxLength={60} autoComplete="off" />}
            </Field>
            <Field id={`${id}-manufactureMonth`} label="Month of manufacture" optional hint="For goods made in India, for example September 2026." error={e.manufactureMonth}>
              {(f) => <TextInput {...f} name="manufactureMonth" defaultValue={initial.manufactureMonth} maxLength={20} autoComplete="off" />}
            </Field>
            <Field id={`${id}-importMonth`} label="Month of import" optional hint="For imported goods only, for example September 2026." error={e.importMonth}>
              {(f) => <TextInput {...f} name="importMonth" defaultValue={initial.importMonth} maxLength={20} autoComplete="off" />}
            </Field>
            <Field id={`${id}-styleCode`} label="Style code" hint="For example OX-101. Used to create SKUs for new sizes." error={e.styleCode}>
              {(f) => <TextInput {...f} name="styleCode" defaultValue={initial.styleCode} maxLength={20} autoComplete="off" autoCapitalize="characters" spellCheck={false} />}
            </Field>
            <Field id={`${id}-hsn`} label="HSN code" hint="4, 6 or 8 digits, for example 62052000 for cotton shirts." error={e.hsn}>
              {(f) => <TextInput {...f} name="hsn" defaultValue={initial.hsn} inputMode="numeric" maxLength={8} autoComplete="off" className={styles.short} />}
            </Field>
          </div>
          <div className={styles.grid}>
            <Field
              id={`${id}-gstKind`}
              label="GST"
              hint={gstKind === 'apparel' ? `5% on items priced up to ${formatINR(APPAREL_THRESHOLD)} before tax, and 18% above that.` : undefined}
              error={e.gstKind}
            >
              {(f) => (
                <Select {...f} name="gstKind" value={gstKind} onChange={(event) => setGstKind(event.currentTarget.value as 'apparel' | 'fixed')}>
                  <option value="apparel">Clothing rate (5% or 18%)</option>
                  <option value="fixed">Fixed rate</option>
                </Select>
              )}
            </Field>
            {gstKind === 'fixed' ? (
              <Field id={`${id}-gstRate`} label="GST rate (%)" hint="For example 18." error={e.gstRate}>
                {(f) => <TextInput {...f} name="gstRate" defaultValue={initial.gstRate} inputMode="numeric" maxLength={2} autoComplete="off" className={styles.short} />}
              </Field>
            ) : null}
          </div>
        </Section>

        <Section title="Complete the look" description="Choose two to four products to show on the product page, in this order.">
          <div className={styles.grid}>
            {Array.from({ length: LOOK_SLOTS }, (_, index) => (
              <Field key={index} id={`${id}-look-${index}`} label={`Product ${index + 1}`} optional error={e[`look.${index}`]}>
                {(f) => (
                  <Select {...f} name={`look.${index}`} defaultValue={initial.look[index] ?? ''}>
                    <option value="">None</option>
                    {looks.map((p) => (
                      <option key={p.slug} value={p.slug}>
                        {p.name} {p.fabricLine}
                        {p.status === 'draft' ? ' (draft)' : ''}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            ))}
          </div>
        </Section>

        <div className={styles.submit}>
          <FormAlert form={form} summary />
          <Button type="submit" size="lg" loading={form.pending} loadingLabel={isNew ? 'Saving the draft' : 'Saving the changes'}>
            {isNew ? 'Save draft' : 'Save changes'}
          </Button>
          {isNew ? <p className={styles.hint}>To publish the product, add a main photograph and stock.</p> : null}
        </div>
      </form>
      <LeaveGuard active={dirty} />
    </>
  )
}

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  const id = useId()
  return (
    <section className={styles.section} aria-labelledby={id}>
      <h2 id={id} className={styles.sectionTitle}>
        {title}
      </h2>
      {description ? <p className={styles.hint}>{description}</p> : null}
      <div className={styles.sectionBody}>{children}</div>
    </section>
  )
}

function SizeSystemField({ id, value, error, onChange, hint }: { id: string; value: SizeSystem; error?: string; onChange: (next: SizeSystem) => void; hint?: string }) {
  return (
    <Field id={`${id}-sizeSystem`} label="Size system" hint={hint} error={error}>
      {(f) => (
        <Select {...f} name="sizeSystem" value={value} onChange={(event) => onChange(event.currentTarget.value as SizeSystem)}>
          {SIZE_SYSTEMS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </Select>
      )}
    </Field>
  )
}

/** Garment measurements for the size guide: what is measured, its letter on the drawing, and centimetres by size. */
function Measurements({ id, sizes, rows, errors }: { id: string; sizes: string[]; rows: ProductFormValues['measurements']; errors: Record<string, string> }) {
  const [count, setCount] = useState(Math.min(MEASUREMENT_ROWS, Math.max(rows.length, 1)))
  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>Garment measurements</legend>
      <p className={styles.hint}>In centimetres, laid flat, with the letter shown on the technical drawing. Clear a row to remove it.</p>
      <div className={styles.measureWrap}>
        <table className={styles.measureTable}>
          <thead>
            <tr>
              <th scope="col">Measurement</th>
              <th scope="col">Letter</th>
              {sizes.map((size) => (
                <th key={size} scope="col">
                  {size}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: count }, (_, index) => {
              const row = rows[index]
              // The row's first problem, under its name; a size's problem says which size.
              const sizeError = sizes
                .map((s) => (errors[`measurements.${index}.size.${s}`] ? `${s === 'One size' ? s : `Size ${s}`}: ${errors[`measurements.${index}.size.${s}`]}` : null))
                .find(Boolean)
              const rowError = errors[`measurements.${index}.label`] ?? errors[`measurements.${index}.point`] ?? sizeError
              const errorId = rowError ? `${id}-m-${index}-error` : undefined
              return (
                <tr key={index}>
                  <td>
                    <label htmlFor={`${id}-m-${index}-label`} className="visually-hidden">
                      Measurement {index + 1}
                    </label>
                    <input
                      id={`${id}-m-${index}-label`}
                      name={`measurements.${index}.label`}
                      defaultValue={row?.label}
                      className={styles.cellInput}
                      maxLength={60}
                      autoComplete="off"
                      aria-invalid={errors[`measurements.${index}.label`] ? true : undefined}
                      aria-describedby={errorId}
                    />
                    {rowError ? (
                      <span id={`${id}-m-${index}-error`} role="alert" className={styles.cellError}>
                        {rowError}
                      </span>
                    ) : null}
                  </td>
                  <td>
                    <label htmlFor={`${id}-m-${index}-point`} className="visually-hidden">
                      Letter on the technical drawing for measurement {index + 1}
                    </label>
                    <input
                      id={`${id}-m-${index}-point`}
                      name={`measurements.${index}.point`}
                      defaultValue={row?.point}
                      className={`${styles.cellInput} ${styles.pointInput}`}
                      maxLength={1}
                      autoComplete="off"
                      autoCapitalize="characters"
                      aria-invalid={errors[`measurements.${index}.point`] ? true : undefined}
                      aria-describedby={errors[`measurements.${index}.point`] ? errorId : undefined}
                    />
                  </td>
                  {sizes.map((size) => (
                    <td key={size}>
                      <label htmlFor={`${id}-m-${index}-${size}`} className="visually-hidden">
                        Measurement {index + 1} in size {size}, in centimetres
                      </label>
                      <input
                        id={`${id}-m-${index}-${size}`}
                        name={`measurements.${index}.size.${size}`}
                        defaultValue={row?.bySize[size]}
                        className={`${styles.cellInput} num`}
                        inputMode="decimal"
                        maxLength={5}
                        autoComplete="off"
                        aria-invalid={errors[`measurements.${index}.size.${size}`] ? true : undefined}
                        aria-describedby={errors[`measurements.${index}.size.${size}`] ? errorId : undefined}
                      />
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {count < MEASUREMENT_ROWS ? (
        <Button variant="text" onClick={() => setCount((n) => Math.min(MEASUREMENT_ROWS, n + 1))}>
          Add measurement
        </Button>
      ) : null}
    </fieldset>
  )
}

/** What customers will pay, as typed: the sale price when it is lower than the price (a new product has no "was" price yet). */
function PricePreview({ name, price, salePrice }: { name: string; price: string; salePrice: string }) {
  const full = parseRupees(price)
  const sale = salePrice.trim() ? parseRupees(salePrice) : null
  if (!full) return null
  if (sale != null && sale >= full) return <p className={styles.hint}>The sale price must be lower than the price.</p>
  return <p className={styles.hint}>{priceOutcome({ name, price: full, salePrice: sale, priorPrice: null, lowest: null, state: 'new' })}</p>
}
