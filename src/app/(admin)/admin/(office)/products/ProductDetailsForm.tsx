'use client'

import { useId, useState, type ReactNode } from 'react'
import { previewDetailsAction, updateDetailsAction } from '@/app/actions/admin/products'
import { DETAILS_FORM, LABEL_LENGTH, PRODUCT_RETURNS, type CareSymbolKey, type ProductReturns } from '@/lib/admin-products'
import type { BodyCharts } from '@/lib/size-chart'
import type { SizeSystem } from '@/lib/sizes'
import type { PickedProduct } from '@/server/admin/site/products'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { ConflictNotice, LeaveGuard, useUnsavedChanges } from '@/ui/admin/DraftBar'
import { noAnswer } from '@/ui/admin/no-answer'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { useRouterHere } from '@/ui/admin/useRouterHere'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Notice } from '@/ui/Notice'
import { Select } from '@/ui/Select'
import { Textarea } from '@/ui/Textarea'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { Measurements, type MeasuredProduct, type MeasurementRow } from './Measurements'
import { Facts, RelatedProducts } from './ProductExtras'
import { CareFields, GstFields, SizeSystemField, type SizeSystemOption } from './ProductFields'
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
  measurements: MeasurementRow[]
  hsn: string
  gstKind: 'apparel' | 'fixed'
  gstRate: string
  genericName: string
  label: string
  isNew: boolean
  facts: { label: string; text: string }[]
  makerName: string
  makerAddress: string
  piecesInPack: string
  returns: ProductReturns
  shareTitle: string
  shareDescription: string
  shareImageId: string
}

export interface ProductFormOptions {
  /** The shop's categories. `hidden`: hidden from the shop in Catalogue, Categories, with its collection and its products. */
  categories: { id: number; name: string; hidden?: boolean }[]
  fabrics: { id: number; name: string }[]
  products: MeasuredProduct[]
  /** The badges in use, suggested as one is typed. */
  labels: string[]
  /** The live size charts (Catalogue, Size guide), to fill the measurements from. */
  charts: BodyCharts
  /** The size systems to choose from, the charts the owner added among them. */
  sizeSystems: readonly SizeSystemOption[]
}

export interface ProductDetailsFormProps {
  initial: ProductFormValues
  options: ProductFormOptions
  /** The product's address now. */
  slug: string
  /** The version the form was opened at: one saved since refuses it. */
  version: number
  /** The product's sizes, for the measurements and the model's size. */
  sizes: string[]
  /** Its photographs, for the picture of shared links. */
  images: { id: number; alt: string }[]
  /** The products chosen for the two rails, in order. */
  look: PickedProduct[]
  alsoLike: PickedProduct[]
  /** Only while the product has never been published. */
  slugEditable: boolean
}

/**
 * The product's words and settings (ADMIN.md, screen 5). Every field is labelled, with its problem
 * beside it after saving; what was typed stays after a refusal. A draft may be saved half done: its
 * page lists what is missing, each line a link to its field here (#product-summary).
 */
export function ProductDetailsForm({ initial, options, slug: currentSlug, version, sizes, images, look, alsoLike, slugEditable }: ProductDetailsFormProps) {
  const id = DETAILS_FORM
  const router = useRouterHere()

  const [slug, setSlug] = useState(initial.slug)
  const [sizeSystem, setSizeSystem] = useState<SizeSystem>(initial.sizeSystem)
  // Each save: what is on screen is what is stored (the guard stops asking before leaving).
  const [saves, setSaves] = useState(0)
  const formId = `${id}-form`
  const dirty = useUnsavedChanges(formId, saves)

  const form = useAdminForm(updateDetailsAction, {
    onSuccess: (result) => {
      setSaves((n) => n + 1)
      if (result.message) toast({ message: result.message })
      router.push(`/admin/products/${'slug' in result && typeof result.slug === 'string' ? result.slug : currentSlug}`)
    },
  })
  const e = form.errors
  const conflict = form.result && !form.result.ok && form.result.conflict ? form.result.message : null

  /** For the parts kept in state: tells the unsaved-changes guard, which listens for typing. */
  const edited = () => document.getElementById(formId)?.dispatchEvent(new Event('site-edit'))

  const [preview, setPreview] = useState<{ pending: boolean; problem: string | null }>({ pending: false, problem: null })
  /** Keeps what is typed for the preview and opens it. The tab is opened at once, within the click, or the browser would hold it back. */
  async function previewChanges() {
    const element = document.getElementById(formId)
    // While the changes are being saved the fields are held, and would not be sent with it.
    if (!(element instanceof HTMLFormElement) || preview.pending || form.pending) return
    const tab = window.open('', '_blank')
    setPreview({ pending: true, problem: null })
    const result = await previewDetailsAction(new FormData(element)).catch((error: unknown) => noAnswer(error, 'The preview could not be opened. Please check your connection and try again.'))
    const address = `/admin/preview/products/${currentSlug}?changes=1`
    if (!result.ok) tab?.close()
    else if (tab) tab.location.href = address
    else router.push(address)
    const problem = result.ok ? null : `${result.message} ${Object.values(result.fieldErrors ?? {})[0] ?? ''}`.trim()
    setPreview({ pending: false, problem })
  }

  return (
    <>
      <OfficeForm id={formId} onSubmit={form.onSubmit} noValidate className={styles.form} aria-label="Product details">
        <input type="hidden" name="product" value={currentSlug} />
        <input type="hidden" name="version" value={version} />

        {/* Held while they are saved: what was typed then would be left behind as the product's page opens. */}
        <fieldset disabled={form.pending} className={styles.fieldset}>
          <legend className="visually-hidden">Details</legend>
          <Section title="Name and category">
            <div className={styles.grid}>
              <Field id={`${id}-name`} label="Name" hint="For example The Oxford Shirt." error={e.name}>
                {(f) => <TextInput {...f} name="name" defaultValue={initial.name} maxLength={80} autoComplete="off" />}
              </Field>
              <Field id={`${id}-fabricLine`} label="Fabric line" hint="Shown under the name, for example in Oxford cotton." error={e.fabricLine}>
                {(f) => <TextInput {...f} name="fabricLine" defaultValue={initial.fabricLine} maxLength={80} autoComplete="off" />}
              </Field>
              {slugEditable ? (
                <Field
                  id={`${id}-slug`}
                  label="Web address"
                  hint={`The product page: /products/${slug || 'the-oxford-shirt'}. Once the product is published, change it on the product’s own page.`}
                  error={e.slug}
                >
                  {(f) => (
                    <TextInput
                      {...f}
                      name="slug"
                      value={slug}
                      onChange={(event) => setSlug(event.currentTarget.value)}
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
                  <p className={styles.hint}>To change the web address, use Change address on the product’s page.</p>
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
              <Field
                id={`${id}-label`}
                label="Badge"
                optional
                hint={`Shown on product cards, in up to ${LABEL_LENGTH} characters, for example New season, Bestseller or Limited edition. Sale and Low stock badges are added automatically.`}
                error={e.label}
              >
                {(f) => <TextInput {...f} name="label" defaultValue={initial.label} maxLength={LABEL_LENGTH} list={`${id}-labels`} autoComplete="off" />}
              </Field>
              <datalist id={`${id}-labels`}>
                {options.labels.map((l) => (
                  <option key={l} value={l} />
                ))}
              </datalist>
            </div>
            <Checkbox name="isNew" label="Show in New in" hint="Shown in the New in collection, on the home page and in search." defaultChecked={initial.isNew} />
          </Section>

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
              <Field id={`${id}-composition`} label="Composition" hint="For example 100% cotton, 140 g per square metre. Customers read its fibres on the care label, and the full line in Fabric & care while Fabric details is blank or gives no percentages." error={e.composition}>
                {(f) => <TextInput {...f} name="composition" defaultValue={initial.composition} maxLength={200} autoComplete="off" />}
              </Field>
              <Field id={`${id}-lining`} label="Lining" optional error={e.lining}>
                {(f) => <TextInput {...f} name="lining" defaultValue={initial.lining} maxLength={120} autoComplete="off" />}
              </Field>
            </div>
            <Field id={`${id}-outer`} label="Fabric details" optional hint="A fuller line with the origin and weight, for example 100% cotton Oxford, woven in Ahmedabad, Gujarat, 140 g per square metre. Shown in Fabric & care in place of Composition, or below it when it gives no percentages." error={e.outer}>
              {(f) => <TextInput {...f} name="outer" defaultValue={initial.outer} maxLength={200} autoComplete="off" />}
            </Field>
            <CareFields id={id} initial={initial.care} errors={e} />
            <Field id={`${id}-careNote`} label="Care note" optional hint="Additional care advice, shown in Fabric & care." error={e.careNote}>
              {(f) => <Textarea {...f} name="careNote" defaultValue={initial.careNote} maxLength={400} rows={2} />}
            </Field>
          </Section>

          <Section title="Size and fit">
            <SizeSystemField id={id} value={sizeSystem} options={options.sizeSystems} error={e.sizeSystem} onChange={setSizeSystem} hint="Sets the size guide customers see. Edit the sizes on the product’s page." />
            <div className={styles.grid}>
              <Field id={`${id}-fit`} label="Fit" optional hint="Shown below the sizes, for example “Regular fit. We recommend your usual size.” If you describe the fit as relaxed or oversized, customers who prefer a relaxed fit are recommended their usual size, not one size larger." error={e.fit}>
                {(f) => <Textarea {...f} name="fit" defaultValue={initial.fit} maxLength={300} rows={2} />}
              </Field>
              <Field id={`${id}-guideNote`} label="Size guide note" optional hint="Shown in the size guide, for example “About 10 cm of room at the chest.” Write measurements in cm: they are converted for customers who view the guide in inches." error={e.guideNote}>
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
            {sizes.length ? <Measurements id={id} sizes={sizes} system={sizeSystem} charts={options.charts} products={options.products.filter((p) => p.slug !== currentSlug)} initial={initial.measurements} errors={e} onEdit={edited} /> : <p className={styles.hint}>Garment measurements can be added once the product has sizes.</p>}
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
              <Field id={`${id}-styleCode`} label="Style code" hint={slugEditable ? 'For example OX-101. Until the product is published, changing it also changes the SKUs created from it.' : 'For example OX-101. Used to create SKUs for new sizes.'} error={e.styleCode}>
                {(f) => <TextInput {...f} name="styleCode" defaultValue={initial.styleCode} maxLength={20} autoComplete="off" autoCapitalize="characters" spellCheck={false} />}
              </Field>
              <Field id={`${id}-hsn`} label="HSN code" hint="4, 6 or 8 digits, for example 62052000 for cotton shirts." error={e.hsn}>
                {(f) => <TextInput {...f} name="hsn" defaultValue={initial.hsn} inputMode="numeric" maxLength={12} autoComplete="off" className={styles.short} />}
              </Field>
              <Field id={`${id}-piecesInPack`} label="Pieces in a pack" optional hint="For a product sold as a pack, for example 3. The product page then shows the price of each piece, and the clothing GST rate is based on that price." error={e.piecesInPack}>
                {(f) => <TextInput {...f} name="piecesInPack" defaultValue={initial.piecesInPack} inputMode="numeric" maxLength={3} autoComplete="off" className={styles.short} />}
              </Field>
            </div>
            <div className={styles.grid}>
              <GstFields id={id} kind={initial.gstKind} rate={initial.gstRate} errors={e} />
              <Field
                id={`${id}-genericName`}
                label="Product type"
                optional
                hint="Shown as Product in Product details, for example Kurta. Leave blank to use the category’s product type."
                error={e.genericName}
              >
                {(f) => <TextInput {...f} name="genericName" defaultValue={initial.genericName} maxLength={30} autoComplete="off" />}
              </Field>
            </div>
            <div className={styles.grid}>
              <Field id={`${id}-makerName`} label="Manufacturer or packer" optional hint="Enter only if this product has a different manufacturer. Leave blank to use the details in Settings, Contact and legal." error={e.makerName}>
                {(f) => <TextInput {...f} name="makerName" defaultValue={initial.makerName} maxLength={120} autoComplete="off" />}
              </Field>
              <Field id={`${id}-makerAddress`} label="Manufacturer’s address" optional hint="Include the city, state and PIN code. For imported goods, enter the importer’s name and address in these two fields." error={e.makerAddress}>
                {(f) => <TextInput {...f} name="makerAddress" defaultValue={initial.makerAddress} maxLength={300} autoComplete="off" />}
              </Field>
            </div>
            <Field
              id={`${id}-returns`}
              label="Returns"
              hint="Customers are told on the product page, in the bag and at checkout. A faulty, incorrect or late item can always be returned. Applies to orders placed after you save. A rule for all Sale items is in Settings, Policies."
            >
              {(f) => (
                <Select {...f} name="returns" defaultValue={initial.returns}>
                  {PRODUCT_RETURNS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Facts id={id} initial={initial.facts} errors={e} onEdit={edited} />
          </Section>

          <Section title="Related products" description="Shown below the details on the product page.">
            <RelatedProducts look={look} alsoLike={alsoLike} result={form.result} errors={e} onEdit={edited} />
          </Section>

          <Section title="Search engines and shared links" description="How the product appears in search results and when its link is shared. Leave blank to use its name, summary and main photograph.">
            <div className={styles.grid}>
              <Field id={`${id}-shareTitle`} label="Title" optional hint="Up to 70 characters. The store’s name is added after it." error={e.shareTitle}>
                {(f) => <TextInput {...f} name="shareTitle" defaultValue={initial.shareTitle} maxLength={70} autoComplete="off" />}
              </Field>
              {images.length ? (
                <Field id={`${id}-shareImageId`} label="Picture" optional error={e.shareImageId}>
                  {(f) => (
                    <Select {...f} name="shareImageId" defaultValue={initial.shareImageId}>
                      <option value="">Main photograph</option>
                      {images.map((image, index) => (
                        <option key={image.id} value={image.id}>
                          {index + 1}. {image.alt}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              ) : null}
            </div>
            <Field id={`${id}-shareDescription`} label="Description for search engines" optional hint="Up to 200 characters." error={e.shareDescription}>
              {(f) => <Textarea {...f} name="shareDescription" defaultValue={initial.shareDescription} maxLength={200} rows={2} />}
            </Field>
          </Section>
        </fieldset>

        <div className={styles.submit}>
          {conflict ? <ConflictNotice message={conflict} /> : <FormAlert form={form} summary />}
          {preview.problem ? (
            <Notice tone="error">
              <p>{preview.problem}</p>
            </Notice>
          ) : null}
          <div className={styles.submitButtons}>
            <Button type="submit" size="lg" loading={form.pending} loadingLabel="Saving changes">
              Save changes
            </Button>
            <Button type="button" variant="secondary" size="lg" loading={preview.pending} loadingLabel="Opening preview" onClick={() => void previewChanges()}>
              Preview changes<span className="visually-hidden"> (opens in a new tab)</span>
            </Button>
          </div>
        </div>
      </OfficeForm>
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
