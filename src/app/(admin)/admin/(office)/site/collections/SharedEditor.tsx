'use client'

import { useId, useMemo, useState, type FormEvent } from 'react'
import { discardDocumentDraftAction, restoreDocumentAction, saveDocumentAction } from '@/app/actions/admin/site/documents'
import { emptySentence, showsFittingsTile, withEmptyWords, type EmptySentence } from '@/content/collections'
import type { CollectionsDocument } from '@/lib/site/content'
import { checkCopy } from '@/lib/site/copy-checks'
import { collectionsFields } from '@/lib/site/copy-fields'
import type { FactOption, FactValues } from '@/lib/site/facts'
import type { Side } from '@/lib/sides'
import type { HistoryRow } from '@/lib/site/versions'
import type { OfficeCollection } from '@/server/admin/site/home-editors'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { ToolsContext, WordsField } from '@/ui/admin/BlockEditor'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { ConflictNotice, DraftBar, useDocumentState, type DraftIntent } from '@/ui/admin/DraftBar'
import { LinkField } from '@/ui/admin/LinkField'
import { PhotoPicker } from '@/ui/admin/PhotoPicker'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { Field } from '@/ui/Field'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { markEdited, OneSideDisclosure, Part } from '../home/parts'
import { useShiftingErrors } from '../pages/editor-parts'
import { collectionLabel, problemsElsewhere } from './labels'
import styles from '../home/editor.module.css'

const KEY = 'collections'

type Empty = NonNullable<CollectionsDocument['empty']>

const LABELS: Record<string, string> = {
  'fittingsTile.eyebrow': 'The tile’s small line',
  'fittingsTile.title': 'The tile’s title',
  'fittingsTile.text': 'The tile’s line',
  'fittingsTile.link.label': 'The tile’s link',
  'fittingsTile.link.href': 'The tile’s link',
  'empty.title': 'The heading of an empty collection',
  'empty.newIn': 'New in, when it is empty',
  'empty.saleTitle': 'The Sale’s heading between sales',
  'empty.sale': 'The Sale’s line between sales',
}

const labelFor = (path: string) => LABELS[path] ?? (path.startsWith('empty.category') ? 'An empty category’s sentence' : path)

/**
 * A sentence around a category's name ("We have no" knitwear "for women in the shop yet."): the
 * words before and after the name, the name shown between them, and the sentence as it reads.
 */
function SentenceField({ legend, sample, value, onChange, errors }: { legend: string; sample: string; value: EmptySentence; onChange: (next: EmptySentence) => void; errors: { before?: string; after?: string } }) {
  const id = useId()
  return (
    <fieldset className={styles.sentence}>
      <legend className={styles.chalkLegend}>{legend}</legend>
      <div className={styles.sentenceRow}>
        <Field id={`${id}-before`} label="Words before the name" error={errors.before}>
          {(p) => <TextInput {...p} value={value.before} maxLength={60} onChange={(e) => onChange({ ...value, before: e.target.value })} />}
        </Field>
        <span className={styles.sentenceName} aria-hidden="true">
          {sample.toLowerCase().replace(' & ', ' or ')}
        </span>
        <Field id={`${id}-after`} label="Words after the name" error={errors.after}>
          {(p) => <TextInput {...p} value={value.after} maxLength={80} onChange={(e) => onChange({ ...value, after: e.target.value })} />}
        </Field>
      </div>
      <p className={styles.shows} aria-live="polite">
        Reads: {emptySentence(value, sample)}
      </p>
    </fieldset>
  )
}

export interface SharedEditorProps {
  collections: readonly OfficeCollection[]
  /** A collection that shows the tile, to preview the draft in. */
  previewHref: string
  value: CollectionsDocument
  version: number
  state: string
  hasDraft: boolean
  waiting: readonly { key: string; label: string }[]
  facts: readonly FactOption[]
  paths: readonly string[]
  history: readonly HistoryRow[]
  readOnly: string | null
  canUpload: boolean
}

/**
 * The words every collection shares (Site, Collections, The fittings tile and empty collections):
 * the fittings tile (its small line, title, line, link and photograph; where it shows is chosen in
 * each collection) and what a collection says when it has nothing in it: the heading, each side's
 * sentence around a category's name with its words while the shop sells that side only (spec/
 * SIDES.md §6), New in's line and the Sale's heading and line between sales.
 */
export function SharedEditor(props: SharedEditorProps) {
  const { collections, facts, paths, readOnly, canUpload } = props
  const uid = useId()
  const FORM = `${uid}form`
  const doc = useDocumentState(props.value, props.version)
  const { value, setValue } = doc
  const [intent, setIntent] = useState<DraftIntent | null>(null)
  const form = useAdminForm<SiteResult>(saveDocumentAction, {
    onSuccess: (result) => {
      doc.saved(result)
      if (result.message) toast({ message: result.message })
    },
  })
  const { errors } = useShiftingErrors(form.errors, form.result)
  const failed = form.result && !form.result.ok ? form.result : null
  const values = useMemo(() => Object.fromEntries(facts.map((f) => [f.name, f.value])) as FactValues, [facts])
  const notes = useMemo(() => checkCopy(collectionsFields(value), { facts: values, sitePaths: { paths } }).notes.filter((n) => n.path.startsWith('fittingsTile') || n.path.startsWith('empty')), [value, values, paths])
  const tile = value.fittingsTile
  const empty = value.empty!
  const edit = (next: (current: CollectionsDocument) => CollectionsDocument) => {
    setValue(next)
    markEdited(FORM)
  }
  const setTile = (next: Partial<CollectionsDocument['fittingsTile']>) => edit((current) => ({ ...current, fittingsTile: { ...current.fittingsTile, ...next } }))
  const setEmpty = (next: Partial<Empty>) => edit((current) => ({ ...current, empty: { ...current.empty!, ...next } }))
  // An example category to show the sentence with: knitwear where there is one.
  const sample = (side: Side) => {
    const own = collections.filter((c) => c.side === side && c.kind === 'category')
    return (own.find((c) => c.slug === 'knitwear') ?? own[0])?.name ?? 'Knitwear'
  }
  const notShown = collections.filter((c) => !showsFittingsTile(c.kind, c.slug, c.side, value)).map(collectionLabel)
  // Problems these fields cannot show (in a collection's own words) are listed with where they are.
  const placeholder: OfficeCollection = { side: 'women', kind: 'category', slug: '', key: '', name: '', path: '', description: null, hidden: false }
  const elsewhere = problemsElsewhere(errors, placeholder, -1, collections, value).filter((p) => p.path !== 'The fittings tile and empty collections')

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
        <ToolsContext.Provider value={tools}>
          <fieldset disabled={Boolean(readOnly)} className={styles.fields}>
            <legend className="visually-hidden">The fittings tile and empty collections</legend>

            <Part id={`${uid}tile`} title="The fittings tile" hint="The size of a product card, it fills a short last row of a collection’s grid. Each collection says whether it shows there.">
              <div className={styles.pair}>
                <WordsField id={`${uid}tile-eyebrow`} name="fittingsTile.eyebrow" label="Small line" hint="Over the photograph, above the title." value={tile.eyebrow} onChange={(eyebrow) => setTile({ eyebrow })} error={errors['fittingsTile.eyebrow']} max={40} />
                <WordsField id={`${uid}tile-title`} name="fittingsTile.title" label="Title" hint="Over the photograph, in the house typeface: no amounts." value={tile.title} onChange={(title) => setTile({ title })} error={errors['fittingsTile.title']} max={100} serif />
              </div>
              <WordsField id={`${uid}tile-text`} name="fittingsTile.text" label="Line" hint="Under the photograph." value={tile.text} onChange={(text) => setTile({ text })} error={errors['fittingsTile.text']} max={160} />
              <LinkField legend="Link" value={tile.link} onChange={(link) => setTile({ link })} paths={paths} facts={facts} errors={{ label: errors['fittingsTile.link.label'], href: errors['fittingsTile.link.href'] }} labelMax={60} />
              <PhotoPicker
                legend="Photograph"
                value={tile.image.src ? tile.image : null}
                onChange={(photo) => setTile({ image: { src: photo?.src ?? '', width: photo?.width, height: photo?.height, alt: photo?.alt ?? '' } })}
                errors={{ src: errors['fittingsTile.image.src'], alt: errors['fittingsTile.image.alt'] }}
                canUpload={canUpload && !readOnly}
                name="fittingsTile.image"
              />
              <p className={styles.note}>{notShown.length ? `Not shown in ${notShown.join(', ')}.` : 'Shown in every collection.'} Change this in each collection.</p>
            </Part>

            <Part id={`${uid}empty`} title="When a collection has nothing in it" hint="A new category before its pieces arrive, New in between arrivals, the Sale between sales. The page shows these words, then the other categories.">
              <WordsField id={`${uid}empty-title`} name="empty.title" label="Heading" hint="For a category or New in. In the house typeface: no amounts." value={empty.title} onChange={(title) => setEmpty({ title })} error={errors['empty.title']} max={60} serif />
              {(['women', 'men'] as const).map((side) => (
                <div key={side} className={styles.group}>
                  <SentenceField
                    legend={side === 'men' ? 'An empty men’s category' : 'An empty women’s category'}
                    sample={sample(side)}
                    value={empty.category[side]}
                    onChange={(next) => setEmpty({ category: { ...empty.category, [side]: next } })}
                    errors={{ before: errors[`empty.category.${side}.before`], after: errors[`empty.category.${side}.after`] }}
                  />
                  <OneSideDisclosure side={side} what="sentence" written={empty.categoryOneSide[side].before !== empty.category[side].before || empty.categoryOneSide[side].after !== empty.category[side].after} problem={Boolean(errors[`empty.categoryOneSide.${side}.before`] || errors[`empty.categoryOneSide.${side}.after`])}>
                    <SentenceField
                      legend={`While the shop sells ${side === 'men' ? 'men' : 'women'} only`}
                      sample={sample(side)}
                      value={empty.categoryOneSide[side]}
                      onChange={(next) => setEmpty({ categoryOneSide: { ...empty.categoryOneSide, [side]: next } })}
                      errors={{ before: errors[`empty.categoryOneSide.${side}.before`], after: errors[`empty.categoryOneSide.${side}.after`] }}
                    />
                  </OneSideDisclosure>
                </div>
              ))}
              <WordsField id={`${uid}empty-new`} name="empty.newIn" label="New in, when it is empty" value={empty.newIn} onChange={(newIn) => setEmpty({ newIn })} error={errors['empty.newIn']} max={160} />
              <div className={styles.pair}>
                <WordsField id={`${uid}empty-sale-title`} name="empty.saleTitle" label="The Sale’s heading between sales" hint="In the house typeface: no amounts." value={empty.saleTitle} onChange={(saleTitle) => setEmpty({ saleTitle })} error={errors['empty.saleTitle']} max={60} serif />
                <WordsField id={`${uid}empty-sale`} name="empty.sale" label="The Sale’s line between sales" value={empty.sale} onChange={(sale) => setEmpty({ sale })} error={errors['empty.sale']} max={160} />
              </div>
            </Part>
          </fieldset>
        </ToolsContext.Provider>
        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        <CopyNotes notes={notes} problems={elsewhere} labelFor={(path) => (path.includes('.') ? labelFor(path) : path)} />
        {props.waiting.length ? <p className={styles.note}>The draft also holds changes to {props.waiting.map((w) => w.label).join(', ')}. Publishing puts them on the shop too.</p> : null}
      </form>

      <DraftBar
        form={FORM}
        version={doc.version}
        state={props.state}
        drafts
        hasDraft={props.hasDraft}
        previewHref={props.previewHref}
        pending={form.pending}
        intent={intent}
        discard={{ action: discardDocumentDraftAction, hidden: { key: KEY, version: String(doc.version) } }}
        readOnly={readOnly}
      />

      <div className={styles.history}>
        <VersionHistory
          versions={props.history}
          title="Versions of the collection words"
          outcome="It becomes the draft for every collection, to check and publish."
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
