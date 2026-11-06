'use client'

import { useRouter } from 'next/navigation'
import { useId, useMemo, useState } from 'react'
import { addFabricAction, updateFabricAction } from '@/app/actions/admin/site/fabrics'
import { CATEGORY_ADDRESS_MAX, fabricAddressProblem, fabricFields, suggestedCategoryAddress, type FabricValue } from '@/lib/site/catalogue'
import { checkCopy } from '@/lib/site/copy-checks'
import type { FactValues } from '@/lib/site/facts'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { ConflictNotice, DraftBar, useDocumentState } from '@/ui/admin/DraftBar'
import { PhotoPicker } from '@/ui/admin/PhotoPicker'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Textarea } from '@/ui/Textarea'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import styles from '../_catalogue/catalogue.module.css'

const NO_FACTS = {} as FactValues

const LABELS: Record<string, string> = {
  name: 'Name',
  slug: 'Address',
  origin: 'Woven in',
  weight: 'Weight',
  description: 'Description',
  usedFor: 'What we make from it',
  'swatch.src': 'Swatch photograph',
  'swatch.alt': 'Swatch description',
  'oneSide.usedFor.women': 'What we make from it, women only',
  'oneSide.usedFor.men': 'What we make from it, men only',
  'oneSide.description.women': 'Description, women only',
  'oneSide.description.men': 'Description, men only',
}

export interface FabricEditorProps {
  /** Null for a new fabric (its address is chosen here). */
  id: number | null
  slug: string | null
  value: FabricValue
  version: number
  /** The addresses in use (a new fabric's is checked against them as it is typed). */
  taken: readonly string[]
  canUpload: boolean
  readOnly: string | null
}

/**
 * A fabric: its name and address (fixed once added), where it is woven and its weight, the
 * description its page sets in the house serif, what we make from it, the swatch (a photograph from
 * the library, or uploaded in place, with what it shows), and the wording used while the shop sells
 * one side. Saved at once: /fabrics, its page, Shop by fabric, the menus and search follow.
 */
export function FabricEditor({ id, slug: storedSlug, value: stored, version, taken, canUpload, readOnly }: FabricEditorProps) {
  const router = useRouter()
  const formId = useId()
  const doc = useDocumentState(stored, version)
  const { value, setValue } = doc
  const [slug, setSlug] = useState('')
  const [slugTyped, setSlugTyped] = useState(false)
  const [left, setLeft] = useState(false)
  const adding = id === null
  const form = useAdminForm<SiteResult<{ id?: number; path?: string }>>(adding ? addFabricAction : updateFabricAction, {
    onSuccess: (result) => {
      doc.saved(result)
      toast({ message: result.message ?? 'Saved.' })
      if (adding && result.id) router.replace(`/admin/fabrics/${result.id}`)
    },
  })
  const failed = form.result && !form.result.ok ? form.result : null
  const errors = form.errors
  const address = slugTyped ? slug : suggestedCategoryAddress(value.name)
  const liveProblem = adding && (left || slugTyped) && address ? fabricAddressProblem(address, taken) : null
  const notes = useMemo(() => checkCopy(fabricFields({ ...value, swatch: { ...value.swatch, width: value.swatch.width ?? undefined, height: value.swatch.height ?? undefined } }), { facts: NO_FACTS }).notes, [value])
  const set = <K extends keyof FabricValue>(key: K, next: FabricValue[K]) => setValue((v) => ({ ...v, [key]: next }))
  const setOneSide = (field: 'usedFor' | 'description', side: 'women' | 'men', text: string) =>
    setValue((v) => ({ ...v, oneSide: { ...v.oneSide, [field]: { ...v.oneSide[field], [side]: text } } }))
  const sent = adding ? { ...value, slug: address } : value
  // Open when the fabric has wording for one side or a problem in it; after that it stays as staff leave it (emptying the boxes does not close it while they type).
  const [oneSideOpen, setOneSideOpen] = useState(() => Boolean(value.oneSide.usedFor?.women || value.oneSide.usedFor?.men || value.oneSide.description?.women || value.oneSide.description?.men))
  if (!oneSideOpen && Object.keys(errors).some((path) => path.startsWith('oneSide.'))) setOneSideOpen(true)

  return (
    <>
      <form id={`${formId}-form`} onSubmit={form.onSubmit} noValidate className={styles.form}>
        {id ? <input type="hidden" name="id" value={id} /> : null}
        <input type="hidden" name="version" value={doc.version} />
        <input type="hidden" name="value" value={JSON.stringify(sent)} />
        <fieldset disabled={Boolean(readOnly)} className={styles.fields}>
          <legend className="visually-hidden">The fabric</legend>

          <div className={styles.pair}>
            <Field id={`${formId}-name`} label="Name" hint="As customers read it: Double-faced wool, Irish linen. Up to 40 characters." error={errors.name}>
              {(p) => <TextInput {...p} name="name" value={value.name} maxLength={40} autoComplete="off" onChange={(e) => set('name', e.target.value)} />}
            </Field>
            {adding ? (
              <Field
                id={`${formId}-slug`}
                label="Address"
                hint="Worked out from the name; you can change it now. Once added it stays as it is, because pages and search engines link to it."
                error={errors.slug ?? liveProblem ?? undefined}
              >
                {(p) => (
                  <TextInput
                    {...p}
                    name="slug"
                    prefix="/fabrics/"
                    value={address}
                    maxLength={CATEGORY_ADDRESS_MAX}
                    spellCheck={false}
                    autoComplete="off"
                    onBlur={() => setLeft(true)}
                    onChange={(e) => {
                      setSlugTyped(true)
                      setSlug(e.target.value.toLowerCase())
                    }}
                  />
                )}
              </Field>
            ) : (
              <div className={styles.addressLine}>
                <span className={styles.muted}>Address</span>
                <span className={styles.address}>/fabrics/{storedSlug}</span>
                <span className={styles.muted}>The address stays as it is: pages and search engines link to it.</span>
              </div>
            )}
          </div>

          <div className={styles.group}>
            <div className={styles.pair}>
              <Field id={`${formId}-origin`} label="Woven in" hint="Where the mill is: Biella, Italy. Up to 60 characters." error={errors.origin}>
                {(p) => <TextInput {...p} name="origin" value={value.origin} maxLength={60} onChange={(e) => set('origin', e.target.value)} />}
              </Field>
              <Field id={`${formId}-weight`} label="Weight" optional hint="For example 620 g per metre. Up to 40 characters." error={errors.weight}>
                {(p) => <TextInput {...p} name="weight" value={value.weight ?? ''} maxLength={40} onChange={(e) => set('weight', e.target.value || null)} />}
              </Field>
            </div>
            <Field id={`${formId}-description`} label="Description" hint="What it is like and how it is made, in a sentence or two, set in the house typeface on its page. Facts over adjectives. Up to 400 characters." error={errors.description}>
              {(p) => <Textarea {...p} name="description" value={value.description} maxLength={400} rows={4} onChange={(e) => set('description', e.target.value)} />}
            </Field>
            <Field id={`${formId}-usedfor`} label="What we make from it" hint="Under its swatch and on its page, once a piece made in it is on sale: Coats, Shirts and dresses. Up to 60 characters." error={errors.usedFor}>
              {(p) => <TextInput {...p} name="usedFor" value={value.usedFor} maxLength={60} onChange={(e) => set('usedFor', e.target.value)} />}
            </Field>
          </div>

          <div className={styles.group}>
            <PhotoPicker
              legend="Swatch photograph"
              value={value.swatch.src ? { src: value.swatch.src, width: value.swatch.width ?? undefined, height: value.swatch.height ?? undefined, alt: value.swatch.alt } : null}
              onChange={(photo) => set('swatch', photo ? { src: photo.src, width: photo.width ?? null, height: photo.height ?? null, alt: photo.alt } : { src: '', width: null, height: null, alt: '' })}
              errors={{ src: errors['swatch.src'] ?? errors.swatch, alt: errors['swatch.alt'] }}
              canUpload={canUpload && !readOnly}
              name="swatch"
            />
            <p className={styles.groupText}>Shown square, close up, on /fabrics, the fabric’s page, Shop by fabric and search, and behind each colour on its products’ pages.</p>
          </div>

          <details className={styles.disclosure} open={oneSideOpen} onToggle={(event) => setOneSideOpen(event.currentTarget.open)}>
            <summary>Wording for one side</summary>
            <div className={styles.disclosureBody}>
              <p className={styles.groupText}>Words used instead while the shop sells only women’s or only men’s clothing. Leave a box empty to keep the words above.</p>
              <div className={styles.pair}>
                <Field id={`${formId}-uf-women`} label="What we make from it, women only" optional error={errors['oneSide.usedFor.women']}>
                  {(p) => <TextInput {...p} name="oneSide.usedFor.women" value={value.oneSide.usedFor?.women ?? ''} maxLength={60} onChange={(e) => setOneSide('usedFor', 'women', e.target.value)} />}
                </Field>
                <Field id={`${formId}-uf-men`} label="What we make from it, men only" optional error={errors['oneSide.usedFor.men']}>
                  {(p) => <TextInput {...p} name="oneSide.usedFor.men" value={value.oneSide.usedFor?.men ?? ''} maxLength={60} onChange={(e) => setOneSide('usedFor', 'men', e.target.value)} />}
                </Field>
              </div>
              <Field id={`${formId}-d-women`} label="Description, women only" optional error={errors['oneSide.description.women']}>
                {(p) => <Textarea {...p} name="oneSide.description.women" value={value.oneSide.description?.women ?? ''} maxLength={400} rows={3} onChange={(e) => setOneSide('description', 'women', e.target.value)} />}
              </Field>
              <Field id={`${formId}-d-men`} label="Description, men only" optional error={errors['oneSide.description.men']}>
                {(p) => <Textarea {...p} name="oneSide.description.men" value={value.oneSide.description?.men ?? ''} maxLength={400} rows={3} onChange={(e) => setOneSide('description', 'men', e.target.value)} />}
              </Field>
            </div>
          </details>
        </fieldset>
        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        <CopyNotes notes={notes} labelFor={(path) => LABELS[path] ?? path} />
        {adding ? (
          <div className={styles.actions}>
            <Button type="submit" loading={form.pending} loadingLabel="Adding the fabric">
              Add fabric
            </Button>
          </div>
        ) : null}
      </form>
      {adding ? null : <DraftBar form={`${formId}-form`} version={doc.version} state="Saving changes the shop at once." drafts={false} pending={form.pending} readOnly={readOnly} />}
    </>
  )
}
