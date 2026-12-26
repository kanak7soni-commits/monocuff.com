'use client'

import { useCallback, useId, useMemo, useState, type FormEvent } from 'react'
import { discardDocumentDraftAction, restoreDocumentAction, saveDocumentAction, unscheduleDocumentAction } from '@/app/actions/admin/site/documents'
import { collectionDescription, collectionIntroduction, collectionTitle, emptyCollection, withEmptyWords, type SearchWords } from '@/content/collections'
import { plainText } from '@/content/text'
import { openingOrder, OPENING_SORTS, SORT_OPTIONS, type OpeningSort } from '@/lib/listing'
import { collectionPart } from '@/lib/site/collection-parts'
import { collectionsDocumentSchema, SEARCH_TITLE_MAX, type CollectionsDocument } from '@/lib/site/content'
import { checkCopy, META_MAX } from '@/lib/site/copy-checks'
import { collectionsFields } from '@/lib/site/copy-fields'
import { resolveFacts, type FactOption, type FactValues } from '@/lib/site/facts'
import { shownPicks } from '@/lib/site/home'
import { MEN_ONLY } from '@/lib/sides'
import type { HistoryRow } from '@/lib/site/versions'
import { siteIndexOf, type LinkChoice } from '@/lib/site/links'
import type { OfficeCollection } from '@/server/admin/site/home-editors'
import type { PickedProduct } from '@/server/admin/site/products'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { ToolsContext, WordsField } from '@/ui/admin/BlockEditor'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { ConflictNotice, DraftBar, intentOf, KeptWords, useDocumentState, type DraftIntent } from '@/ui/admin/DraftBar'
import { CropPicker } from '@/ui/admin/CropPicker'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { PhotoPicker } from '@/ui/admin/PhotoPicker'
import { ProductPicker } from '@/ui/admin/ProductPicker'
import { productNamed } from '@/ui/admin/ProductPicker/named'
import { ToFinish, useToFinish } from '@/ui/admin/ToFinish'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { Icon } from '@/ui/Icon'
import { Select } from '@/ui/Select'
import { pieceList } from '@/ui/ShopTheLook/words'
import { Switch } from '@/ui/Switch'
import { toast } from '@/ui/Toast'
import { EditorLink, Part } from '../home/parts'
import { useShiftingErrors } from '../pages/editor-parts'
import { collectionFieldLabel, collectionLabel, COLLECTIONS_SAVED_AGAIN, partAt, problemsElsewhere } from './labels'
import styles from '../home/editor.module.css'

const KEY = 'collections'

type LookRow = CollectionsDocument['lookRows'][number]

/** Where a Shop the look section goes among the products. */
const PLACES = [
  { value: 1, label: 'After the first row of products' },
  { value: 2, label: 'After the second row of products' },
  { value: 3, label: 'After the third row of products' },
] as const

/** The frames the shop crops them to: the row's photograph, and the one in the menu's panel. */
const LOOK_FRAMES = [{ label: 'In the section', aspect: 3 / 2 }]
const MENU_FRAMES = [{ label: 'In the menu', aspect: 4 / 5 }]

/** What a collection opens with until the owner chooses. */
const OWN_ORDER: Record<Exclude<ReturnType<typeof openingOrder>, 'price-asc' | 'price-desc'>, string> = {
  shop: 'The order of its products above (Recommended)',
  new: 'Newest first, or your order of its products',
  reduction: 'Largest reduction first, or your order of its products',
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
  /** When the draft goes on the shop by itself (ISO), or null. */
  scheduledAt: string | null
  /** Other collections whose changes wait in the same draft. */
  waiting: readonly { key: string; label: string }[]
  facts: readonly FactOption[]
  linkChoices: readonly LinkChoice[]
  products: Record<string, PickedProduct>
  shownProducts: readonly string[]
  history: readonly HistoryRow[]
  readOnly: string | null
  /** Whose unsaved words are kept (KeptWords): the staff member the page was drawn for. */
  staffId: string
  canUpload: boolean
}

/**
 * One collection's words (Site, Collections, a collection): the introduction beside its heading,
 * its Shop the look section (eyebrow, title, caption, pieces, photograph), with what it says when it
 * has nothing in it. The collection words are one document
 * kept as one draft, so the editor holds it whole and shows this collection's part (words not saved
 * are kept in the browser for this part alone); Preview shows this collection's page with the draft.
 */
export function CollectionEditor(props: CollectionEditorProps) {
  const { collection, collections, facts, linkChoices, readOnly, canUpload } = props
  const uid = useId()
  const FORM = `${uid}form`
  const doc = useDocumentState(props.value, props.version)
  const { value, setValue: edit } = doc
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
  const part = useMemo(() => collectionPart(key), [key])
  const rowIndex = value.lookRows.findIndex((row) => row.side === collection.side && row.slug === collection.slug)
  const row = rowIndex >= 0 ? value.lookRows[rowIndex]! : null
  const at = `lookRows.${rowIndex}`
  const intro = value.introductions[key] ?? ''
  const shown = useMemo(() => new Set(props.shownProducts), [props.shownProducts])

  /** Whether a field of the collection words is on this screen. */
  const isMine = useCallback((path: string) => partAt(path)?.key === key || (rowIndex >= 0 && `${path}.`.startsWith(`${at}.`)), [key, rowIndex, at])
  const notes = useMemo(() => {
    return checkCopy(collectionsFields(value), { facts: values, sitePaths: siteIndexOf(linkChoices) }).notes.filter((n) => isMine(n.path))
  }, [value, values, linkChoices, isMine])
  const elsewhere = problemsElsewhere(errors, collection, rowIndex, collections, value)
  const missing = useToFinish(collectionsDocumentSchema, value, { copy: collectionsFields, values, linkChoices })
  // One document: another collection's unfinished words are named with their collection.
  const other = problemsElsewhere(missing, collection, rowIndex, collections, value)
  const toFinish = {
    ...Object.fromEntries(Object.entries(missing).filter(([path]) => isMine(path))),
    ...Object.fromEntries(other.map((issue) => [issue.path, issue.message])),
  }

  const setIntro = (text: string) =>
    edit((current) => {
      const introductions = { ...current.introductions }
      if (text) introductions[key] = text
      else delete introductions[key]
      return { ...current, introductions }
    })
  /** One of the parts kept by collection, for this one; nothing takes it out. */
  const setPart = <K extends 'search' | 'pictures' | 'sorts'>(part: K, next: NonNullable<CollectionsDocument[K]>[string] | undefined) =>
    edit((current) => {
      const rest = Object.fromEntries(Object.entries(current[part] ?? {}).filter(([at]) => at !== key))
      return { ...current, [part]: next === undefined ? rest : { ...rest, [key]: next } }
    })
  const search: SearchWords = value.search?.[key] ?? {}
  const setSearch = (change: SearchWords) => {
    const next = { ...search, ...change }
    setPart('search', next.title || next.description ? { title: next.title, description: next.description } : undefined)
  }
  const picture = value.pictures?.[key] ?? null
  const setRow = (next: Partial<LookRow>) => edit((current) => ({ ...current, lookRows: current.lookRows.map((r, i) => (i === rowIndex ? { ...r, ...next } : r)) }))
  const addRow = () =>
    edit((current) => ({
      ...current,
      lookRows: [...current.lookRows, { side: collection.side, slug: collection.slug, eyebrow: '{{season}}', title: '', caption: '', productSlugs: [], image: { src: '', alt: '' } }],
    }))
  const removeRow = () => {
    const removed = row
    edit((current) => ({ ...current, lookRows: current.lookRows.filter((_, i) => i !== rowIndex) }))
    // In place of one added since: a collection has one.
    const restored = (rows: LookRow[], back: LookRow) => [...rows.filter((r) => r.side !== back.side || r.slug !== back.slug), back]
    if (removed) toast({ message: 'Shop the look removed. Save the draft or publish to keep this change.', action: { label: 'Undo', onClick: () => edit((current) => ({ ...current, lookRows: restored(current.lookRows, removed) })) } })
  }

  const empty = emptyCollection(collection, resolveFacts(value, values), MEN_ONLY)
  const piecesShown = row ? shownPicks(row.productSlugs, shown).map((slug) => productNamed(slug, known).name) : []
  const where = 'Shown beside the heading. Phones show the first two lines, with Read more.'
  // What search engines are told while the fields are blank.
  const automaticTitle = collectionTitle(collection)
  const introShown = collectionIntroduction(collection.side, collection.slug, collection.description, resolveFacts(value, values))
  const automaticDescription = collectionDescription(introShown ? plainText(introShown) : null, automaticTitle, String(values.name ?? ''))
  const ownOrder = OWN_ORDER[openingOrder({ kind: collection.kind }) as keyof typeof OWN_ORDER]
  const introHint =
    collection.kind === 'category' && collection.description
      ? `${where} Leave blank to use the category description: “${collection.description}”`
      : `${where} Leave blank for no introduction.`

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    setIntent(intentOf(event))
    form.onSubmit(event)
  }

  const tools = { idBase: uid, name: '', facts, values, linkChoices, canUpload, readOnly: Boolean(readOnly), variant: 'page' as const, products: {}, rememberProduct: () => {} }

  return (
    <>
      {readOnly ? null : <KeptWords id={`collection-${collection.side}-${collection.slug}`} staffId={props.staffId} doc={doc} part={part} savedAgain={COLLECTIONS_SAVED_AGAIN} />}
      <OfficeForm id={FORM} onSubmit={onSubmit} noValidate className={styles.form}>
        <input type="hidden" name="key" value={KEY} />
        <input type="hidden" name="version" value={doc.version} />
        <input type="hidden" name="value" value={JSON.stringify(value)} />
        {collection.hidden ? (
          <p className={styles.note}>
            {collection.name} is hidden from customers. You can edit and preview its text now, and show it in <EditorLink href="/admin/categories">Catalogue, Categories</EditorLink>.
          </p>
        ) : null}
        <ToolsContext.Provider value={tools}>
          <fieldset disabled={Boolean(readOnly)} className={styles.fields}>
            <legend className="visually-hidden">{collectionLabel(collection)}</legend>

            <Part id={`${uid}intro`} title="Introduction">
              <WordsField id={`${uid}intro-text`} name={`introductions.${key}`} label="Introduction" hint={introHint} value={intro} onChange={setIntro} error={errors[`introductions.${key}`]} multiline rows={4} max={400} links optional />
            </Part>

            <Part id={`${uid}sort`} title="Default sort order" hint="The order customers see first. They can choose another in Sort.">
              <Field id={`${uid}sort-choice`} label="Opens with">
                {(p) => (
                  <Select {...p} value={value.sorts?.[key] ?? ''} onChange={(e) => setPart('sorts', (e.target.value || undefined) as OpeningSort | undefined)}>
                    <option value="">{ownOrder}</option>
                    {OPENING_SORTS.map((sort) => (
                      <option key={sort} value={sort}>
                        {sort === 'new' ? 'Newest first' : SORT_OPTIONS.find((o) => o.value === sort)!.label}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </Part>

            <Part id={`${uid}picture`} title="Picture" hint={`Optional. Shown in the menu’s panel for ${collection.name}, and when a link to the page is shared. Without a picture, the menu shows the first product and shared links show the shop’s own picture.`}>
              <PhotoPicker
                legend="Picture"
                value={picture}
                onChange={(photo) => setPart('pictures', photo ? { src: photo.src, width: photo.width, height: photo.height, alt: photo.alt, position: photo.src === picture?.src ? picture.position : undefined } : undefined)}
                errors={{ src: errors[`pictures.${key}.src`], alt: errors[`pictures.${key}.alt`] }}
                canUpload={canUpload && !readOnly}
                name={`pictures.${key}`}
              />
              {picture ? <CropPicker legend="Crop position" photo={picture} value={picture.position} onChange={(position) => setPart('pictures', { ...picture, position })} frames={MENU_FRAMES} error={errors[`pictures.${key}.position`]} /> : null}
            </Part>

            <Part id={`${uid}search`} title="Search results" hint="What Google and shared links show for this page. Leave a field blank to use the automatic text.">
              <WordsField id={`${uid}search-title`} name={`search.${key}.title`} label="Title" hint={`Automatic: ${automaticTitle}. The shop’s name is added after it.`} value={search.title ?? ''} onChange={(title) => setSearch({ title })} error={errors[`search.${key}.title`]} max={SEARCH_TITLE_MAX} optional />
              <WordsField id={`${uid}search-description`} name={`search.${key}.description`} label="Description" hint={`Automatic: ${automaticDescription}`} value={search.description ?? ''} onChange={(description) => setSearch({ description })} error={errors[`search.${key}.description`]} max={META_MAX} multiline rows={2} optional />
            </Part>

            <Part id={`${uid}look`} title="Shop the look" hint="A photograph shown among the products, with the products in it and their prices.">
              {row ? (
                <>
                  <Switch
                    checked={row.shown !== false}
                    onChange={(shown) => setRow({ shown: shown ? undefined : false })}
                    label="Show this section"
                    description="While hidden, its text, products and photograph are kept."
                    disabled={Boolean(readOnly)}
                  />
                  <Field id={`${uid}look-place`} label="Position" hint="Placed after the last product when there are fewer rows. On phones, products are shown two to a row and the section follows at about the same product.">
                    {(p) => (
                      <Select {...p} value={row.after ?? 1} onChange={(e) => setRow({ after: Number(e.target.value) === 1 ? undefined : (Number(e.target.value) as 2 | 3) })}>
                        {PLACES.map((place) => (
                          <option key={place.value} value={place.value}>
                            {place.label}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  <div className={styles.pair}>
                    <WordsField id={`${uid}eyebrow`} name={`${at}.eyebrow`} label="Label above the title" hint="For example the season, inserted from Settings." value={row.eyebrow} onChange={(eyebrow) => setRow({ eyebrow })} error={errors[`${at}.eyebrow`]} max={40} />
                    <WordsField id={`${uid}look-title`} name={`${at}.title`} label="Title" value={row.title} onChange={(title) => setRow({ title })} error={errors[`${at}.title`]} max={60} />
                  </div>
                  <WordsField id={`${uid}caption`} name={`${at}.caption`} label="Caption" hint="What the photograph shows. The model’s height and size are added when all the products were worn in one size." value={row.caption} onChange={(caption) => setRow({ caption })} error={errors[`${at}.caption`]} max={160} />
                  <ProductPicker
                    legend="Products"
                    hint="Up to four products from the photograph, in order. Unpublished products are left out, and the section is hidden if none remain."
                    value={row.productSlugs.map((slug) => productNamed(slug, known))}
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
                    onChange={(photo) => setRow({ image: { src: photo?.src ?? '', width: photo?.width, height: photo?.height, alt: photo?.alt ?? '', position: photo?.src === row.image.src ? row.image.position : undefined } })}
                    errors={{ src: errors[`${at}.image.src`], alt: errors[`${at}.image.alt`] }}
                    canUpload={canUpload && !readOnly}
                    name={`${at}.image`}
                  />
                  {row.image.src ? <CropPicker legend="Crop position" photo={row.image} value={row.image.position} onChange={(position) => setRow({ image: { ...row.image, position } })} frames={LOOK_FRAMES} fallback="40% 50%" error={errors[`${at}.image.position`]} /> : null}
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
              <p className={styles.shows}>{empty.text}</p>
              <p className={styles.note}>
                This message is shared by all collections. Edit it in <EditorLink href="/admin/site/collections/shared">Filters and empty collections</EditorLink>.
              </p>
            </Part>
          </fieldset>
        </ToolsContext.Provider>
        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        <CopyNotes notes={notes} problems={elsewhere} labelFor={collectionFieldLabel} />
        {readOnly ? null : <ToFinish id={`${uid}finish`} problems={toFinish} labelFor={collectionFieldLabel} />}
        {props.waiting.length ? (
          <p className={styles.note}>
            The draft also includes changes to {props.waiting.map((w) => w.label).join(', ')}. These will be published too.
          </p>
        ) : null}
      </OfficeForm>

      <DraftBar
        form={FORM}
        kept
        version={doc.version}
        edited={doc.edited}
        state={props.state}
        drafts
        hasDraft={props.hasDraft}
        previewHref={`/admin/preview/collections/${collection.side}/${collection.slug}`}
        toFinish={{ id: `${uid}finish`, count: Object.keys(toFinish).length }}
        pending={form.pending}
        intent={intent}
        discard={{ action: discardDocumentDraftAction, hidden: { key: KEY, version: String(doc.version) } }}
        schedule={{ at: props.scheduledAt, error: errors.publishAt, cancel: { action: unscheduleDocumentAction, hidden: { key: KEY, version: String(doc.version) } } }}
        readOnly={readOnly}
      />

      <div className={styles.history}>
        <VersionHistory
          versions={props.history}
          of={{ kind: 'document', ref: KEY }}
          viewHref={`/admin/preview/collections/${collection.side}/${collection.slug}`}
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

