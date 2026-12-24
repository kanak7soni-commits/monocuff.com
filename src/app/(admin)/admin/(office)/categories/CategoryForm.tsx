'use client'

import { useId, useMemo, useState } from 'react'
import { newProductValues } from '@/lib/admin-products'
import { garmentWord } from '@/lib/product-page'
import { addCategoryAction, updateCategoryAction } from '@/app/actions/admin/site/categories'
import { CATEGORY_ADDRESS_MAX, categoryAddressProblem, categoryFields, suggestedCategoryAddress } from '@/lib/site/catalogue'
import { checkCopy } from '@/lib/site/copy-checks'
import type { FactValues } from '@/lib/site/facts'
import type { OfficeCategory } from '@/server/admin/site/categories'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { ConflictNotice, DraftBar, useDocumentState } from '@/ui/admin/DraftBar'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { useRouterHere } from '@/ui/admin/useRouterHere'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Select } from '@/ui/Select'
import { Textarea } from '@/ui/Textarea'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { InSentenceField } from '../_catalogue/InSentenceField'
import { CareFields, GstFields, SizeSystemField, type SizeSystemOption } from '../products/ProductFields'
import styles from '../_catalogue/catalogue.module.css'

const LABELS: Record<string, string> = { name: 'Name', description: 'Description', slug: 'Web address' }
/** A category's words hold no facts; the house-style notes need none. */
const NO_FACTS = {} as FactValues

export interface NewCategoryFormProps {
  /** The addresses in use, hidden categories and hand-picked collections included. */
  taken: readonly string[]
}

/** Every category is for men (the shop sells men's clothing only): its collection is at /men/ and its address. */
const SIDE = 'men'

/**
 * Add a category: its name, its address (worked out from the name until it is typed over, checked
 * as it is typed: the form, New in, Sale and All products, an address a category has), a sentence about it, what
 * one of its items is called, Add to the menu, and whether it shows on the shop at once. Adding opens its screen.
 */
export function NewCategoryForm({ taken }: NewCategoryFormProps) {
  const router = useRouterHere()
  const id = useId()
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [slugTyped, setSlugTyped] = useState(false)
  const [description, setDescription] = useState('')
  const [left, setLeft] = useState(false)
  const form = useAdminForm<SiteResult<{ id?: number; path?: string }>>(addCategoryAction, {
    onSuccess: (result) => {
      toast({ message: result.message ?? 'Category added.' })
      if (result.id) router.replace(`/admin/categories/${result.id}`)
    },
  })
  const address = slugTyped ? slug : suggestedCategoryAddress(name)
  const liveProblem = (left || slugTyped) && address ? categoryAddressProblem(address, SIDE, taken) : null
  const notes = useMemo(() => checkCopy(categoryFields({ name, description }), { facts: NO_FACTS }).notes, [name, description])

  return (
    <OfficeForm onSubmit={form.onSubmit} noValidate className={styles.form}>
      {/* Held while it is added: what was typed then would be left behind as its own screen opens. */}
      <fieldset disabled={form.pending} className={styles.fields}>
        <legend className="visually-hidden">New category</legend>
        <div className={styles.group}>
          <Field id={`${id}-name`} label="Name" hint="Shown in the menu, Shop by category and as the collection heading, for example Linen shirts. Up to 32 characters." error={form.errors.name}>
            {(p) => <TextInput {...p} name="name" value={name} maxLength={32} autoComplete="off" onChange={(e) => setName(e.target.value)} />}
          </Field>
          <Field
            id={`${id}-slug`}
            label="Web address"
            hint={`Created from the name. It can be changed later. Lower-case letters, numbers and hyphens, up to ${CATEGORY_ADDRESS_MAX} characters.`}
            error={form.errors.slug ?? liveProblem ?? undefined}
          >
            {(p) => (
              <TextInput
                {...p}
                name="slug"
                prefix={`/${SIDE}/`}
                value={address}
                maxLength={CATEGORY_ADDRESS_MAX}
                autoComplete="off"
                spellCheck={false}
                onBlur={() => setLeft(true)}
                onChange={(e) => {
                  setSlugTyped(true)
                  setSlug(e.target.value.toLowerCase())
                }}
              />
            )}
          </Field>
          <Field id={`${id}-description`} label="Description" optional hint="One sentence, shown beside the collection heading unless an introduction is added in Site, Collections. Up to 200 characters." error={form.errors.description}>
            {(p) => <TextInput {...p} name="description" value={description} maxLength={200} onChange={(e) => setDescription(e.target.value)} />}
          </Field>
          <Field
            id={`${id}-itemName`}
            label="Product type"
            optional
            hint={`What one item is called, for example Shirt or Kurta. Customers see it in Product details, the size guide and delivery information. Leave blank to use ${garmentWord(address, 'shirt')}.`}
            error={form.errors.itemName}
          >
            {(p) => <TextInput {...p} name="itemName" maxLength={30} autoComplete="off" />}
          </Field>
        </div>

        <div className={styles.group}>
          <h2 className={styles.groupTitle}>Visibility</h2>
          <Checkbox name="shown" defaultChecked label="Show in the shop" hint="If this is not ticked, the category, its products and its menu link stay hidden until you show it." />
          <Checkbox name="addToMenu" defaultChecked label="Add to the menu" hint="Adds a link after the other categories. Move or rename it in Menus and footer." />
        </div>
      </fieldset>
      <FormAlert form={form} summary />
      <CopyNotes notes={notes} labelFor={(path) => LABELS[path] ?? path} />
      <div className={styles.actions}>
        <Button type="submit" loading={form.pending} loadingLabel="Adding category">
          Add category
        </Button>
      </div>
    </OfficeForm>
  )
}

export interface CategoryDetailsFormProps {
  id: number
  value: Pick<OfficeCategory, 'slug' | 'name' | 'inSentence' | 'description' | 'searchWords' | 'itemName' | 'newProduct'>
  /** It has an introduction, which customers see in place of the description: the description is then not offered. */
  introduced: boolean
  fabrics: readonly { id: number; name: string }[]
  sizeSystems: readonly SizeSystemOption[]
  version: number
  readOnly: string | null
}

/**
 * A category's name and description, saved at once (the shop's menus, collection heading and lists
 * follow), with what its items are called and what a new product in it starts with.
 */
export function CategoryDetailsForm({ id: categoryId, value: stored, introduced, fabrics, sizeSystems, version, readOnly }: CategoryDetailsFormProps) {
  const id = useId()
  const start = newProductValues(stored)
  // The product type and the fields under New products keep their own value: they start again (their
  // `key`) with a version someone else has saved, and a change to one of them counts as an edit.
  const doc = useDocumentState({ name: stored.name, inSentence: stored.inSentence ?? '', description: stored.description ?? '', searchWords: stored.searchWords ?? '', sizeSystem: start.sizeSystem }, version)
  const { value, setValue } = doc
  const form = useAdminForm<SiteResult>(updateCategoryAction, {
    onSuccess: (result) => {
      doc.saved(result)
      toast({ message: result.message ?? 'Category saved.' })
    },
  })
  const failed = form.result && !form.result.ok ? form.result : null
  const notes = useMemo(() => checkCopy(categoryFields(value), { facts: NO_FACTS }).notes, [value])

  return (
    <>
      <OfficeForm id={`${id}-form`} onSubmit={form.onSubmit} onChange={doc.touch} noValidate className={styles.form}>
        <input type="hidden" name="id" value={categoryId} />
        <input type="hidden" name="version" value={doc.version} />
        <fieldset disabled={Boolean(readOnly)} className={styles.fields}>
          <legend className="visually-hidden">Name and description</legend>
          <Field id={`${id}-name`} label="Name" hint="Shown in the menus and as the collection heading. Up to 32 characters." error={form.errors.name}>
            {(p) => <TextInput {...p} name="name" value={value.name} maxLength={32} autoComplete="off" onChange={(e) => setValue((v) => ({ ...v, name: e.target.value }))} />}
          </Field>
          <InSentenceField id={`${id}-inSentence`} name={value.name} value={value.inSentence} error={form.errors.inSentence} onChange={(inSentence) => setValue((v) => ({ ...v, inSentence }))} />
          {introduced && !form.errors.description ? (
            <input type="hidden" name="description" value={value.description} />
          ) : (
            <Field id={`${id}-description`} label="Description" optional hint="One sentence shown beside the collection heading, used while the category has no introduction in Site, Collections. Up to 200 characters." error={form.errors.description}>
              {(p) => <TextInput {...p} name="description" value={value.description} maxLength={200} onChange={(e) => setValue((v) => ({ ...v, description: e.target.value }))} />}
            </Field>
          )}
          <Field id={`${id}-searchWords`} label="Search words" optional hint="Other words customers may type for these products, separated by commas, for example kurta, collarless. Not shown to customers." error={form.errors.searchWords}>
            {(p) => <TextInput {...p} name="searchWords" value={value.searchWords} maxLength={200} autoComplete="off" onChange={(e) => setValue((v) => ({ ...v, searchWords: e.target.value }))} />}
          </Field>
          <Field
            key={`type-${doc.loaded}`}
            id="category-product-type"
            label="Product type"
            optional
            hint={`Used in the size guide, delivery information and Product details, for example Shirt or Kurta. Leave blank to use ${garmentWord(stored.slug, start.sizeSystem)}.`}
            error={form.errors.itemName}
          >
            {(p) => <TextInput {...p} name="itemName" defaultValue={stored.itemName ?? ''} maxLength={30} autoComplete="off" />}
          </Field>
          <div key={`new-${doc.loaded}`} className={styles.group}>
            <h3 className={styles.groupTitle}>New products</h3>
            <p className={styles.note}>A product added to {stored.name} starts with these. Each can be changed on the product, and products already added keep their own.</p>
            <SizeSystemField id={id} value={value.sizeSystem} options={sizeSystems} error={form.errors.sizeSystem} onChange={(sizeSystem) => setValue((v) => ({ ...v, sizeSystem }))} hint="Sets the size guide customers see. Add a size chart in Catalogue, Size guide." />
            <Field id={`${id}-hsn`} label="HSN code" hint="4, 6 or 8 digits, for example 62052000 for cotton shirts." error={form.errors.hsn}>
              {(p) => <TextInput {...p} name="hsn" defaultValue={start.hsn} inputMode="numeric" maxLength={12} autoComplete="off" />}
            </Field>
            <GstFields id={id} kind={start.gstKind} rate={start.gstRate === undefined ? '' : String(start.gstRate)} errors={form.errors} />
            <Field id={`${id}-fabric`} label="Fabric" optional error={form.errors.fabricId}>
              {(p) => (
                <Select {...p} name="fabricId" defaultValue={start.fabricId ? String(start.fabricId) : ''}>
                  <option value="">None</option>
                  {fabrics.map((fabric) => (
                    <option key={fabric.id} value={fabric.id}>
                      {fabric.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field id={`${id}-countryOfOrigin`} label="Country of origin" hint="Shown in Product details. Leave blank for India." error={form.errors.countryOfOrigin}>
              {(p) => <TextInput {...p} name="countryOfOrigin" defaultValue={start.countryOfOrigin} maxLength={60} autoComplete="off" />}
            </Field>
            <CareFields id={id} initial={start.care} errors={form.errors} />
            <Field id={`${id}-careNote`} label="Care note" optional hint="Additional care advice, shown in Fabric & care." error={form.errors.careNote}>
              {(p) => <Textarea {...p} name="careNote" defaultValue={start.careNote} maxLength={400} rows={2} />}
            </Field>
          </div>
        </fieldset>
        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        <CopyNotes notes={notes} labelFor={(path) => LABELS[path] ?? path} />
      </OfficeForm>
      <DraftBar form={`${id}-form`} version={doc.version} edited={doc.edited} state="Changes are published when you save." drafts={false} pending={form.pending} readOnly={readOnly} />
    </>
  )
}
