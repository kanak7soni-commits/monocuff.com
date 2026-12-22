'use client'

import { useRouter } from 'next/navigation'
import { useId, useMemo, useState } from 'react'
import { addCategoryAction, updateCategoryAction } from '@/app/actions/admin/site/categories'
import { CATEGORY_ADDRESS_MAX, categoryAddressProblem, categoryFields, suggestedCategoryAddress } from '@/lib/site/catalogue'
import { checkCopy } from '@/lib/site/copy-checks'
import type { FactValues } from '@/lib/site/facts'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { ConflictNotice, DraftBar, useDocumentState } from '@/ui/admin/DraftBar'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import styles from '../_catalogue/catalogue.module.css'

const LABELS: Record<string, string> = { name: 'Name', description: 'Description', slug: 'Web address' }
/** A category's words hold no facts; the house-style notes need none. */
const NO_FACTS = {} as FactValues

export interface NewCategoryFormProps {
  /** The addresses in use, hidden categories included. */
  taken: readonly string[]
}

/** Every category is for men (the shop sells men's shirts only): its collection is at /men/ and its address. */
const SIDE = 'men'

/**
 * Add a category: its name, its address (worked out from the name until it is typed over, checked
 * as it is typed: the form, New in and Sale, an address a category has), a sentence about it, Add
 * to the menu, and whether it shows on the shop at once. Adding opens its screen.
 */
export function NewCategoryForm({ taken }: NewCategoryFormProps) {
  const router = useRouter()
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
    <form onSubmit={form.onSubmit} noValidate className={styles.form}>
      <fieldset className={styles.fields}>
        <legend className="visually-hidden">New category</legend>
        <div className={styles.group}>
          <Field id={`${id}-name`} label="Name" hint="Shown in the menu, Shop by category and as the collection heading, for example Linen shirts. Up to 32 characters." error={form.errors.name}>
            {(p) => <TextInput {...p} name="name" value={name} maxLength={32} autoComplete="off" onChange={(e) => setName(e.target.value)} />}
          </Field>
          <Field
            id={`${id}-slug`}
            label="Web address"
            hint={`Created from the name. It cannot be changed after the category is added. Lower-case letters, numbers and hyphens, up to ${CATEGORY_ADDRESS_MAX} characters.`}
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
        <Button type="submit" loading={form.pending} loadingLabel="Adding the category">
          Add category
        </Button>
      </div>
    </form>
  )
}

export interface CategoryDetailsFormProps {
  id: number
  value: { name: string; description: string | null; searchWords: string | null }
  version: number
  readOnly: string | null
}

/** A category's name and description, saved at once (the shop's menus, collection heading and lists follow). */
export function CategoryDetailsForm({ id: categoryId, value: stored, version, readOnly }: CategoryDetailsFormProps) {
  const id = useId()
  const doc = useDocumentState({ name: stored.name, description: stored.description ?? '', searchWords: stored.searchWords ?? '' }, version)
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
      <form id={`${id}-form`} onSubmit={form.onSubmit} noValidate className={styles.form}>
        <input type="hidden" name="id" value={categoryId} />
        <input type="hidden" name="version" value={doc.version} />
        <fieldset disabled={Boolean(readOnly)} className={styles.fields}>
          <legend className="visually-hidden">Name and description</legend>
          <Field id={`${id}-name`} label="Name" hint="Shown in the menus and as the collection heading. Up to 32 characters." error={form.errors.name}>
            {(p) => <TextInput {...p} name="name" value={value.name} maxLength={32} autoComplete="off" onChange={(e) => setValue((v) => ({ ...v, name: e.target.value }))} />}
          </Field>
          <Field id={`${id}-description`} label="Description" optional hint="One sentence, shown beside the collection heading unless an introduction is added in Site, Collections. Up to 200 characters." error={form.errors.description}>
            {(p) => <TextInput {...p} name="description" value={value.description} maxLength={200} onChange={(e) => setValue((v) => ({ ...v, description: e.target.value }))} />}
          </Field>
          <Field id={`${id}-searchWords`} label="Search words" optional hint="Other words customers may type for these products, separated by commas, for example kurta, collarless. Not shown to customers." error={form.errors.searchWords}>
            {(p) => <TextInput {...p} name="searchWords" value={value.searchWords} maxLength={200} autoComplete="off" onChange={(e) => setValue((v) => ({ ...v, searchWords: e.target.value }))} />}
          </Field>
        </fieldset>
        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        <CopyNotes notes={notes} labelFor={(path) => LABELS[path] ?? path} />
      </form>
      <DraftBar form={`${id}-form`} version={doc.version} state="Changes are published when you save." drafts={false} pending={form.pending} readOnly={readOnly} />
    </>
  )
}
