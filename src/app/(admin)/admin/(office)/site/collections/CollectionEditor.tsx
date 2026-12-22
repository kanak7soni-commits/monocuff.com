'use client'

import { useId, useMemo, useState, type FormEvent } from 'react'
import { discardDocumentDraftAction, restoreDocumentAction, saveDocumentAction } from '@/app/actions/admin/site/documents'
import { emptyCollection, withEmptyWords } from '@/content/collections'
import type { CollectionsDocument } from '@/lib/site/content'
import { checkCopy } from '@/lib/site/copy-checks'
import { collectionsFields } from '@/lib/site/copy-fields'
import { resolveFacts, type FactOption, type FactValues } from '@/lib/site/facts'
import { shownPicks } from '@/lib/site/home'
import { MEN_ONLY } from '@/lib/sides'
import type { HistoryRow } from '@/lib/site/versions'
import type { OfficeCollection } from '@/server/admin/site/home-editors'
import type { PickedProduct } from '@/server/admin/site/products'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { ToolsContext, WordsField } from '@/ui/admin/BlockEditor'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { ConflictNotice, DraftBar, useDocumentState, type DraftIntent } from '@/ui/admin/DraftBar'
import { PhotoPicker } from '@/ui/admin/PhotoPicker'
import { ProductPicker } from '@/ui/admin/ProductPicker'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { pieceList } from '@/ui/ShopTheLook/words'
import { toast } from '@/ui/Toast'
import { EditorLink, markEdited, Part } from '../home/parts'
import { useShiftingErrors } from '../pages/editor-parts'
import { collectionFieldLabel, collectionLabel, problemsElsewhere } from './labels'
import styles from '../home/editor.module.css'

const KEY = 'collections'

type LookRow = CollectionsDocument['lookRows'][number]

function productFor(known: Record<string, PickedProduct>, slug: string): PickedProduct {
  return known[slug] ?? { slug, name: slug, fabricLine: '', price: 0 as PickedProduct['price'], side: 'unisex', image: null, inShop: false, hiddenWith: null }
}

export interface CollectionEditorProps {
  collection: OfficeCollection
  /** Every collection, to name the problems and waiting changes of others. */
  collections: readonly OfficeCollection[]
  /** The collection words whole (they are saved as one document). */
  value: CollectionsDocument
  version: number
  state: string
  hasDraft: boolean
  /** Other collections whose changes wait in the same draft. */
  waiting: readonly { key: string; label: string }[]
  facts: readonly FactOption[]
  paths: readonly string[]
  products: Record<string, PickedProduct>
  shownProducts: readonly string[]
  history: readonly HistoryRow[]
  readOnly: string | null
  canUpload: boolean
}

/**
 * One collection's words (Site, Collections, a collection): the introduction beside its heading,
 * its Shop the look section (eyebrow, title, caption, pieces, photograph), with what it says when it
 * has nothing in it. The collection words are one document
 * kept as one draft, so the editor holds it whole and shows this collection's part; Preview shows
 * this collection's page with the draft.
 */
export function CollectionEditor(props: CollectionEditorProps) {
  const { collection, collections, facts, paths, readOnly, canUpload } = props
  const uid = useId()
  const FORM = `${uid}form`
  const doc = useDocumentState(props.value, props.version)
  const { value, setValue } = doc
  const [intent, setIntent] = useState<DraftIntent | null>(null)
  // The products chosen on this visit; the others come with the page, and again after a version is restored.
  const [chosen, setChosen] = useState<Record<string, PickedProduct>>({})
  const known = { ...props.products, ...chosen }
  const form = useAdminForm<SiteResult>(saveDocumentAction, {
    onSuccess: (result) => {
      doc.saved(result)
      if (result.message) toast({ message: result.message })
    },
  })
  const { errors, reorder } = useShiftingErrors(form.errors, form.result)
  const failed = form.result && !form.result.ok ? form.result : null
  const values = useMemo(() => Object.fromEntries(facts.map((f) => [f.name, f.value])) as FactValues, [facts])
  const key = collection.key
  const rowIndex = value.lookRows.findIndex((row) => row.side === collection.side && row.slug === collection.slug)
  const row = rowIndex >= 0 ? value.lookRows[rowIndex]! : null
  const at = `lookRows.${rowIndex}`
  const intro = value.introductions[key] ?? ''
  const shown = useMemo(() => new Set(props.shownProducts), [props.shownProducts])

  const notes = useMemo(() => {
    const mine = (path: string) => path === `introductions.${key}` || (rowIndex >= 0 && path.startsWith(`${at}.`))
    return checkCopy(collectionsFields(value), { facts: values, sitePaths: { paths } }).notes.filter((n) => mine(n.path))
  }, [value, values, paths, key, rowIndex, at])
  const elsewhere = problemsElsewhere(errors, collection, rowIndex, collections, value)

  const edit = (next: (current: CollectionsDocument) => CollectionsDocument) => {
    setValue(next)
    markEdited(FORM)
  }
  const setIntro = (text: string) =>
    edit((current) => {
      const introductions = { ...current.introductions }
      if (text) introductions[key] = text
      else delete introductions[key]
      return { ...current, introductions }
    })
  const setRow = (next: Partial<LookRow>) => edit((current) => ({ ...current, lookRows: current.lookRows.map((r, i) => (i === rowIndex ? { ...r, ...next } : r)) }))
  const addRow = () =>
    edit((current) => ({
      ...current,
      lookRows: [...current.lookRows, { side: collection.side, slug: collection.slug, eyebrow: '{{season}}', title: '', caption: '', productSlugs: [], image: { src: '', alt: '' } }],
    }))
  const removeRow = () => {
    const removed = row
    edit((current) => ({ ...current, lookRows: current.lookRows.filter((_, i) => i !== rowIndex) }))
    if (removed) toast({ message: 'Shop the look removed. Save the draft or publish to keep this change.', action: { label: 'Undo', onClick: () => edit((current) => ({ ...current, lookRows: [...current.lookRows, removed] })) } })
  }

  const empty = emptyCollection(collection, resolveFacts(value, values), MEN_ONLY)
  const piecesShown = row ? shownPicks(row.productSlugs, shown).map((slug) => productFor(known, slug).name) : []
  // The introduction is left out on phones (the heading and its count stand alone there), so say so
  // before someone checks the shop on a phone and looks for it.
  const where = 'Shown beside the heading on tablets and computers, not on phones.'
  const introHint =
    collection.kind === 'category' && collection.description
      ? `${where} Leave blank to use the category description: “${collection.description}”`
      : `${where} Leave blank for no introduction.`

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
    setIntent(submitter?.value === 'publish' ? 'publish' : 'draft')
    form.onSubmit(event)
  }

  const tools = { idBase: uid, name: '', facts, values, paths, canUpload, readOnly: Boolean(readOnly), variant: 'page' as const, products: {}, rememberProduct: () => {} }

  return (
    <>
      <form id={FORM} onSubmit={onSubmit} noValidate className={styles.form}>
        <input type="hidden" name="key" value={KEY} />
        <input type="hidden" name="version" value={doc.version} />
        <input type="hidden" name="value" value={JSON.stringify(value)} />
        {collection.hidden ? (
          <p className={styles.note}>
            This category is hidden from customers. You can edit its text now, and preview it once the category is visible in <EditorLink href="/admin/categories">Catalogue, Categories</EditorLink>.
          </p>
        ) : null}
        <ToolsContext.Provider value={tools}>
          <fieldset disabled={Boolean(readOnly)} className={styles.fields}>
            <legend className="visually-hidden">{collectionLabel(collection)}</legend>

            <Part id={`${uid}intro`} title="Introduction">
              <WordsField id={`${uid}intro-text`} name={`introductions.${key}`} label="Introduction" hint={introHint} value={intro} onChange={setIntro} error={errors[`introductions.${key}`]} multiline rows={4} max={400} links optional />
            </Part>

            <Part id={`${uid}look`} title="Shop the look" hint="A photograph shown after the first row of products, with the products in it and their prices.">
              {row ? (
                <>
                  <div className={styles.pair}>
                    <WordsField id={`${uid}eyebrow`} name={`${at}.eyebrow`} label="Label above the title" hint="For example the season, inserted from Settings." value={row.eyebrow} onChange={(eyebrow) => setRow({ eyebrow })} error={errors[`${at}.eyebrow`]} max={40} />
                    <WordsField id={`${uid}look-title`} name={`${at}.title`} label="Title" value={row.title} onChange={(title) => setRow({ title })} error={errors[`${at}.title`]} max={60} />
                  </div>
                  <WordsField id={`${uid}caption`} name={`${at}.caption`} label="Caption" hint="What the photograph shows. The model’s height and size are added when all the products were worn in one size." value={row.caption} onChange={(caption) => setRow({ caption })} error={errors[`${at}.caption`]} max={160} />
                  <ProductPicker
                    legend="Products"
                    hint="Up to four products from the photograph, in order. Unpublished products are left out, and the section is hidden if none remain."
                    value={row.productSlugs.map((slug) => productFor(known, slug))}
                    onChange={(list, order) => {
                      reorder(`${at}.productSlugs`, order)
                      setChosen((current) => ({ ...current, ...Object.fromEntries(list.map((p) => [p.slug, p])) }))
                      setRow({ productSlugs: list.map((p) => p.slug) })
                    }}
                    max={4}
                    error={errors[`${at}.productSlugs`]}
                    itemErrors={Object.fromEntries(Object.entries(errors).flatMap(([path, message]) => (path.startsWith(`${at}.productSlugs.`) ? [[path.split('.').at(-1)!, message]] : [])))}
                  />
                  {row.productSlugs.length ? (
                    <p className={styles.shows} aria-live="polite">
                      {piecesShown.length ? `Shown now: ${pieceList(piecesShown)}.` : 'None of these products is published, so this section is hidden.'}
                    </p>
                  ) : null}
                  <PhotoPicker
                    legend="Photograph"
                    value={row.image.src ? row.image : null}
                    onChange={(photo) => setRow({ image: { src: photo?.src ?? '', width: photo?.width, height: photo?.height, alt: photo?.alt ?? '' } })}
                    errors={{ src: errors[`${at}.image.src`], alt: errors[`${at}.image.alt`] }}
                    canUpload={canUpload && !readOnly}
                    name={`${at}.image`}
                  />
                  {readOnly ? null : (
                    <div>
                      <Button type="button" variant="text" onClick={removeRow} icon={<Icon name="close" size={16} />}>
                        Remove Shop the look
                      </Button>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <p className={styles.note}>This collection does not have a Shop the look section.</p>
                  {readOnly ? null : (
                    <div>
                      <Button type="button" variant="secondary" onClick={addRow} icon={<Icon name="plus" size={16} />}>
                        Add Shop the look
                      </Button>
                    </div>
                  )}
                </>
              )}
            </Part>

            <Part id={`${uid}empty`} title="Empty collection message" hint="Shown when the collection has no products.">
              <p className={styles.preview}>{empty.title}</p>
              <p>{empty.text}</p>
              <p className={styles.note}>
                This message is shared by all collections. Edit it in <EditorLink href="/admin/site/collections/shared">Empty collections</EditorLink>.
              </p>
            </Part>
          </fieldset>
        </ToolsContext.Provider>
        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        <CopyNotes notes={notes} problems={elsewhere} labelFor={collectionFieldLabel} />
        {props.waiting.length ? (
          <p className={styles.note}>
            The draft also includes changes to {props.waiting.map((w) => w.label).join(', ')}. These will be published too.
          </p>
        ) : null}
      </form>

      <DraftBar
        form={FORM}
        version={doc.version}
        state={props.state}
        drafts
        hasDraft={props.hasDraft}
        // A hidden category has no page on the shop to preview.
        previewHref={collection.hidden ? undefined : `/admin/preview/collections/${collection.side}/${collection.slug}`}
        pending={form.pending}
        intent={intent}
        discard={{ action: discardDocumentDraftAction, hidden: { key: KEY, version: String(doc.version) } }}
        readOnly={readOnly}
      />

      <div className={styles.history}>
        <VersionHistory
          versions={props.history}
          title="Version history for all collections"
          outcome="The restored version is saved as a draft for all collections."
          restore={
            readOnly
              ? undefined
              : {
                  action: restoreDocumentAction,
                  hidden: { key: KEY, version: String(doc.version) },
                  onRestored: (result) => {
                    if (result.value && result.version) doc.replace(withEmptyWords(result.value as CollectionsDocument), result.version)
                  },
                }
          }
        />
      </div>
    </>
  )
}

