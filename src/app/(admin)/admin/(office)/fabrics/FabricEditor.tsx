'use client'

import { useRouter } from 'next/navigation'
import { useId, useMemo, useState } from 'react'
import { addFabricAction, updateFabricAction } from '@/app/actions/admin/site/fabrics'
import { CATEGORY_ADDRESS_MAX, fabricAddressProblem, fabricFields, suggestedCategoryAddress, type FabricValue } from '@/lib/site/catalogue'
import { SEARCH_TITLE_MAX } from '@/lib/site/content'
import { checkCopy, META_MAX } from '@/lib/site/copy-checks'
import type { FactValues } from '@/lib/site/facts'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { ConflictNotice, DraftBar, useDocumentState } from '@/ui/admin/DraftBar'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { PhotoPicker } from '@/ui/admin/PhotoPicker'
import { Button } from '@/ui/Button'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Textarea } from '@/ui/Textarea'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { InSentenceField } from '../_catalogue/InSentenceField'
import { ChangeAddress } from '../_shell/ChangeAddress'
import styles from '../_catalogue/catalogue.module.css'

const NO_FACTS = {} as FactValues

const LABELS: Record<string, string> = {
  name: 'Name',
  slug: 'Web address',
  origin: 'Origin',
  weight: 'Weight',
  description: 'Description',
  usedFor: 'Used for',
  inSentence: 'In a sentence',
  searchTitle: 'Title for search engines',
  searchDescription: 'Description for search engines',
  'swatch.src': 'Swatch photograph',
  'swatch.alt': 'Swatch description',
  'oneSide.usedFor.men': 'Used for (replacement)',
  'oneSide.description.men': 'Description (replacement)',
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
 * description its page sets in the house face, what we make from it, the swatch (a photograph from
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
  const [hidden, setHidden] = useState(false)
  const adding = id === null
  const form = useAdminForm<SiteResult<{ id?: number; path?: string; productsToCheck?: number }>>(adding ? addFabricAction : updateFabricAction, {
    onSuccess: (result) => {
      doc.saved(result)
      // The products to check are listed on this screen, below the form; the message stays long enough to read.
      toast({ message: result.message ?? 'Fabric saved.', ...(result.productsToCheck ? { action: { label: 'View products', href: '#products-in-fabric' }, duration: 15_000 } : {}) })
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
  const sent = adding ? { ...value, slug: address, hidden } : value
  // The shop sells men only and, with one side open, shows a fabric's men's "one side" words in
  // place of the main ones. Fabrics start with none, so the boxes are offered only for a fabric
  // stored with them (or a problem in them), to change or clear them; once offered they stay while
  // staff type (emptying them does not take them away).
  const [oneSideOpen, setOneSideOpen] = useState(() => Boolean(value.oneSide.usedFor?.men || value.oneSide.description?.men))
  if (!oneSideOpen && Object.keys(errors).some((path) => path.startsWith('oneSide.'))) setOneSideOpen(true)

  return (
    <>
      {id && storedSlug ? (
        <div className={styles.addressLine}>
          <span className={styles.muted}>Web address</span>
          <span className={styles.address}>/fabrics/{storedSlug}</span>
          {readOnly ? null : doc.edited ? <span className={styles.muted}>Save your changes to change the web address.</span> : <ChangeAddress kind="fabric" id={id} version={doc.version} prefix="/fabrics/" slug={storedSlug} wasPublished />}
        </div>
      ) : null}
      <OfficeForm id={`${formId}-form`} onSubmit={form.onSubmit} noValidate className={styles.form}>
        {id ? <input type="hidden" name="id" value={id} /> : null}
        <input type="hidden" name="version" value={doc.version} />
        <input type="hidden" name="value" value={JSON.stringify(sent)} />
        {/* A new fabric's fields are held while it is added: what was typed then would be left behind as its own screen opens. */}
        <fieldset disabled={Boolean(readOnly) || (adding && form.pending)} className={styles.fields}>
          <legend className="visually-hidden">Fabric</legend>

          <div className={styles.pair}>
            <Field id={`${formId}-name`} label="Name" hint="The name customers see, for example Oxford cotton. Up to 40 characters." error={errors.name}>
              {(p) => <TextInput {...p} name="name" value={value.name} maxLength={40} autoComplete="off" onChange={(e) => set('name', e.target.value)} />}
            </Field>
            {adding ? (
              <Field
                id={`${formId}-slug`}
                label="Web address"
                hint="Created from the name. It can be changed later."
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
            ) : null}
          </div>
          <InSentenceField id={`${formId}-inSentence`} name={value.name} value={value.inSentence ?? ''} error={errors.inSentence} onChange={(next) => set('inSentence', next || null)} example="Kota doria" />

          <div className={styles.group}>
            <div className={styles.pair}>
              <Field id={`${formId}-origin`} label="Origin" hint="Where the fabric is made, for example Ahmedabad, Gujarat. Up to 60 characters." error={errors.origin}>
                {(p) => <TextInput {...p} name="origin" value={value.origin} maxLength={60} onChange={(e) => set('origin', e.target.value)} />}
              </Field>
              <Field id={`${formId}-weight`} label="Weight" optional hint="For example 140 g per square metre. Up to 40 characters." error={errors.weight}>
                {(p) => <TextInput {...p} name="weight" value={value.weight ?? ''} maxLength={40} onChange={(e) => set('weight', e.target.value || null)} />}
              </Field>
            </div>
            <Checkbox label="Knitted fabric" hint="Search results then say “made in” and not “woven in”." checked={value.knitted} onChange={(e) => set('knitted', e.target.checked)} />
            <Field id={`${formId}-description`} label="Description" hint="One or two sentences on how the fabric feels and how it is made, shown on its page. Up to 400 characters." error={errors.description}>
              {(p) => <Textarea {...p} name="description" value={value.description} maxLength={400} rows={4} onChange={(e) => set('description', e.target.value)} />}
            </Field>
            <Field id={`${formId}-usedfor`} label="Used for" hint="What the fabric is used for, for example Oxford shirts. Shown while a product in this fabric is in the shop. Up to 60 characters." error={errors.usedFor}>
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
            <p className={styles.groupText}>A square close-up, shown on the Fabrics page, the fabric’s page, Shop by fabric, search and as the colour swatches on product pages.</p>
          </div>

          <div className={styles.group}>
            <h2 className={styles.groupTitle}>Search results</h2>
            <p className={styles.groupText}>What Google and shared links show for this page. Leave a field blank to use the automatic text.</p>
            <Field id={`${formId}-searchTitle`} label="Title for search engines" optional hint={`Automatic: ${value.name.trim() || 'the name'} fabric guide. The shop’s name is added after it. Up to ${SEARCH_TITLE_MAX} characters.`} error={errors.searchTitle}>
              {(p) => <TextInput {...p} name="searchTitle" value={value.searchTitle ?? ''} maxLength={SEARCH_TITLE_MAX} onChange={(e) => set('searchTitle', e.target.value || null)} />}
            </Field>
            <Field id={`${formId}-searchDescription`} label="Description for search engines" optional hint={`Automatic: the name, where it is ${value.knitted ? 'made' : 'woven'} and the description above. Up to ${META_MAX} characters.`} error={errors.searchDescription}>
              {(p) => <Textarea {...p} name="searchDescription" value={value.searchDescription ?? ''} maxLength={META_MAX} rows={3} onChange={(e) => set('searchDescription', e.target.value || null)} />}
            </Field>
          </div>

          {oneSideOpen ? (
            <div className={styles.group}>
              <h2 className={styles.groupTitle}>Replacement text</h2>
              <p className={styles.groupText}>Shown in the shop in place of the text above. Clear both fields to use the text above.</p>
              <Field id={`${formId}-uf-men`} label="Used for (replacement)" optional error={errors['oneSide.usedFor.men']}>
                {(p) => <TextInput {...p} name="oneSide.usedFor.men" value={value.oneSide.usedFor?.men ?? ''} maxLength={60} onChange={(e) => setOneSide('usedFor', 'men', e.target.value)} />}
              </Field>
              <Field id={`${formId}-d-men`} label="Description (replacement)" optional error={errors['oneSide.description.men']}>
                {(p) => <Textarea {...p} name="oneSide.description.men" value={value.oneSide.description?.men ?? ''} maxLength={400} rows={3} onChange={(e) => setOneSide('description', 'men', e.target.value)} />}
              </Field>
            </div>
          ) : null}
        </fieldset>
        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        <CopyNotes notes={notes} labelFor={(path) => LABELS[path] ?? path} />
        {adding ? (
          <Checkbox label="Keep the fabric hidden from the shop for now" hint="Its page and links appear when you show it." checked={hidden} onChange={(e) => setHidden(e.target.checked)} disabled={form.pending} />
        ) : null}
        {adding ? (
          <div className={styles.actions}>
            <Button type="submit" loading={form.pending} loadingLabel="Adding fabric">
              Add fabric
            </Button>
          </div>
        ) : null}
      </OfficeForm>
      {adding ? null : <DraftBar form={`${formId}-form`} version={doc.version} edited={doc.edited} state="Changes are published when you save." drafts={false} pending={form.pending} readOnly={readOnly} />}
    </>
  )
}
