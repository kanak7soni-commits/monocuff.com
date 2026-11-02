'use client'

import { useRouter } from 'next/navigation'
import { useId, useMemo, useState } from 'react'
import { addCategoryAction, updateCategoryAction } from '@/app/actions/admin/site/categories'
import { CATEGORY_ADDRESS_MAX, categoryAddressProblem, categoryFields, suggestedCategoryAddress, type CategorySide } from '@/lib/site/catalogue'
import { checkCopy } from '@/lib/site/copy-checks'
import type { FactValues } from '@/lib/site/facts'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { ConflictNotice, DraftBar, useDocumentState } from '@/ui/admin/DraftBar'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { RadioCard, RadioCardGroup } from '@/ui/RadioCard'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import styles from '../_catalogue/catalogue.module.css'

const LABELS: Record<string, string> = { name: 'Name', description: 'Description', slug: 'Address' }
/** A category's words hold no facts; the house-style notes need none. */
const NO_FACTS = {} as FactValues

export interface NewCategoryFormProps {
  /** Each side's addresses in use, hidden categories included. */
  taken: Record<'women' | 'men', readonly string[]>
  /** The side to start on (?side=men). */
  side: 'women' | 'men'
}

/**
 * Add a category: Women or Men, its name, its address (worked out from the name until it is typed
 * over, checked as it is typed: the form, New in and Sale, an address the side has), a sentence
 * about it, Add to the menu, and whether it shows on the shop at once. Adding opens its screen.
 */
export function NewCategoryForm({ taken, side: startSide }: NewCategoryFormProps) {
  const router = useRouter()
  const id = useId()
  const [side, setSide] = useState<'women' | 'men'>(startSide)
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
  const liveProblem = (left || slugTyped) && address ? categoryAddressProblem(address, side, taken[side]) : null
  const notes = useMemo(() => checkCopy(categoryFields({ name, description }), { facts: NO_FACTS }).notes, [name, description])

  return (
    <form onSubmit={form.onSubmit} noValidate className={styles.form}>
      <fieldset className={styles.fields}>
        <legend className="visually-hidden">The new category</legend>
        <RadioCardGroup legend="Side" error={form.errors.side}>
          {(['women', 'men'] as const).map((value) => (
            <RadioCard
              key={value}
              name="side"
              value={value}
              checked={side === value}
              onChange={() => setSide(value)}
              title={value === 'women' ? 'Women' : 'Men'}
              description={`In the ${value === 'women' ? 'Women' : 'Men'} menu and Shop by category, at /${value}/ and its address.`}
            />
          ))}
        </RadioCardGroup>

        <div className={styles.group}>
          <Field id={`${id}-name`} label="Name" hint="In the menus and as the collection’s heading, for example Evening wear. Up to 32 characters." error={form.errors.name}>
            {(p) => <TextInput {...p} name="name" value={name} maxLength={32} autoComplete="off" onChange={(e) => setName(e.target.value)} />}
          </Field>
          <Field
            id={`${id}-slug`}
            label="Address"
            hint={`Worked out from the name; you can change it now. Once the category is added the address stays as it is, because menus, pages and search engines link to it. Lower-case letters, numbers and hyphens, up to ${CATEGORY_ADDRESS_MAX} characters.`}
            error={form.errors.slug ?? liveProblem ?? undefined}
          >
            {(p) => (
              <TextInput
                {...p}
                name="slug"
                prefix={`/${side}/`}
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
          <Field id={`${id}-description`} label="Description" optional hint="One sentence, shown beside the collection’s heading until Site, Collections gives it an introduction of its own. Up to 200 characters." error={form.errors.description}>
            {(p) => <TextInput {...p} name="description" value={description} maxLength={200} onChange={(e) => setDescription(e.target.value)} />}
          </Field>
        </div>

        <div className={styles.group}>
          <h2 className={styles.groupTitle}>On the shop</h2>
          <Checkbox name="shown" defaultChecked label="Show it on the shop now" hint="Leave this clear to prepare it first: its page and menu link stay off the shop until you show it." />
          <Checkbox name="addToMenu" defaultChecked label={`Add to the ${side === 'women' ? 'Women' : 'Men'} menu`} hint="A link with its name, after the other categories. You can move or reword it in Menus and footer." />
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
  side: CategorySide
  value: { name: string; description: string | null }
  version: number
  readOnly: string | null
}

/** A category's name and description, saved at once (the shop's menus, collection heading and lists follow). */
export function CategoryDetailsForm({ id: categoryId, value: stored, version, readOnly }: CategoryDetailsFormProps) {
  const id = useId()
  const doc = useDocumentState({ name: stored.name, description: stored.description ?? '' }, version)
  const { value, setValue } = doc
  const form = useAdminForm<SiteResult>(updateCategoryAction, {
    onSuccess: (result) => {
      doc.saved(result)
      toast({ message: result.message ?? 'Saved.' })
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
          <Field id={`${id}-name`} label="Name" hint="In the menus and as the collection’s heading. Up to 32 characters." error={form.errors.name}>
            {(p) => <TextInput {...p} name="name" value={value.name} maxLength={32} autoComplete="off" onChange={(e) => setValue((v) => ({ ...v, name: e.target.value }))} />}
          </Field>
          <Field id={`${id}-description`} label="Description" optional hint="One sentence, shown beside the collection’s heading where Site, Collections gives it no introduction of its own. Up to 200 characters." error={form.errors.description}>
            {(p) => <TextInput {...p} name="description" value={value.description} maxLength={200} onChange={(e) => setValue((v) => ({ ...v, description: e.target.value }))} />}
          </Field>
        </fieldset>
        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        <CopyNotes notes={notes} labelFor={(path) => LABELS[path] ?? path} />
      </form>
      <DraftBar form={`${id}-form`} version={doc.version} state="Saving changes the shop at once." drafts={false} pending={form.pending} readOnly={readOnly} />
    </>
  )
}
