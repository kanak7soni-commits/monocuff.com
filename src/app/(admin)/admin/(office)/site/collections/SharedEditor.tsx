'use client'

import { useId, useMemo, useState, type FormEvent } from 'react'
import { discardDocumentDraftAction, restoreDocumentAction, saveDocumentAction, unscheduleDocumentAction } from '@/app/actions/admin/site/documents'
import { emptySentence, showsSoldOutLast, withEmptyWords, type EmptySentence } from '@/content/collections'
import { SHARED_PART } from '@/lib/site/collection-parts'
import { collectionsDocumentSchema, type CollectionsDocument } from '@/lib/site/content'
import { checkCopy } from '@/lib/site/copy-checks'
import { collectionsFields } from '@/lib/site/copy-fields'
import { FILTER_KEYS, sentenceName, type FilterKey } from '@/lib/listing'
import type { FactOption, FactValues } from '@/lib/site/facts'
import type { HistoryRow } from '@/lib/site/versions'
import { siteIndexOf, type LinkChoice } from '@/lib/site/links'
import type { OfficeCollection } from '@/server/admin/site/home-editors'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { ToolsContext, WordsField } from '@/ui/admin/BlockEditor'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { ConflictNotice, DraftBar, intentOf, KeptWords, useDocumentState, type DraftIntent } from '@/ui/admin/DraftBar'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { ToFinish, useToFinish } from '@/ui/admin/ToFinish'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { Switch } from '@/ui/Switch'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { Part } from '../home/parts'
import { useShiftingErrors } from '../pages/editor-parts'
import { COLLECTIONS_SAVED_AGAIN, FILTER_NAMES, problemsElsewhere } from './labels'
import styles from '../home/editor.module.css'

const KEY = 'collections'

type Empty = NonNullable<CollectionsDocument['empty']>

const LABELS: Record<string, string> = {
  'empty.title': 'Heading',
  'empty.newIn': 'New in message',
  'empty.saleTitle': 'Sale heading',
  'empty.sale': 'Sale message',
}

const labelFor = (path: string) => LABELS[path] ?? (path.startsWith('empty.category') ? 'Category message' : path)

type SampleCategory = { name: string; inSentence?: string | null }

/**
 * A sentence around a category's name ("We have no" linen shirts "in the shop yet."): the words
 * before and after the name, the name shown between them, and the sentence as it reads.
 */
function SentenceField({ legend, sample, value, onChange, errors }: { legend: string; sample: SampleCategory; value: EmptySentence; onChange: (next: EmptySentence) => void; errors: { before?: string; after?: string } }) {
  const id = useId()
  return (
    <fieldset className={styles.sentence}>
      <legend className={styles.chalkLegend}>{legend}</legend>
      <div className={styles.sentenceRow}>
        <Field id={`${id}-before`} label="Text before the category name" error={errors.before}>
          {(p) => <TextInput {...p} value={value.before} maxLength={60} onChange={(e) => onChange({ ...value, before: e.target.value })} />}
        </Field>
        <span className={styles.sentenceName} aria-hidden="true">
          {sentenceName(sample).replace(' & ', ' or ')}
        </span>
        <Field id={`${id}-after`} label="Text after the category name" error={errors.after}>
          {(p) => <TextInput {...p} value={value.after} maxLength={80} onChange={(e) => onChange({ ...value, after: e.target.value })} />}
        </Field>
      </div>
      <p className={styles.shows} aria-live="polite">
        Preview: {emptySentence(value, sample)}
      </p>
    </fieldset>
  )
}

export interface SharedEditorProps {
  collections: readonly OfficeCollection[]
  /** A collection to preview the draft in. */
  previewHref: string
  value: CollectionsDocument
  version: number
  state: string
  hasDraft: boolean
  /** When the draft goes on the shop by itself (ISO), or null. */
  scheduledAt: string | null
  waiting: readonly { key: string; label: string }[]
  facts: readonly FactOption[]
  linkChoices: readonly LinkChoice[]
  history: readonly HistoryRow[]
  readOnly: string | null
  /** Whose unsaved words are kept (KeptWords): the staff member the page was drawn for. */
  staffId: string
  canUpload: boolean
}

/**
 * What every collection shares (Site, Collections, Filters and empty collections): the filters it
 * offers, whether sold-out items are shown last, and what a collection says when it has nothing in it: the heading, the sentence around a category's name, New in's line and
 * the Sale's heading and line between sales. The fittings tile that was edited here went with the
 * fittings (STITCHFORD.md §8).
 *
 * The shop sells men only, and while one side is open it reads that side's "one side" sentence
 * (`categoryOneSide.men`), not the main one. So the one sentence offered here is written to both:
 * what is typed is what the shop says, and nothing stored apart from it can stand in its place.
 */
export function SharedEditor(props: SharedEditorProps) {
  const { collections, facts, linkChoices, readOnly, canUpload } = props
  const uid = useId()
  const FORM = `${uid}form`
  const doc = useDocumentState(props.value, props.version)
  const { value, setValue: edit } = doc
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
  const notes = useMemo(() => checkCopy(collectionsFields(value), { facts: values, sitePaths: siteIndexOf(linkChoices) }).notes.filter((n) => n.path.startsWith('empty')), [value, values, linkChoices])
  const empty = value.empty!
  const setEmpty = (next: Partial<Empty>) => edit((current) => ({ ...current, empty: { ...current.empty!, ...next } }))
  const leftOut = value.filtersLeftOut ?? []
  const setFilter = (key: FilterKey, offered: boolean) =>
    edit((current) => {
      const rest = FILTER_KEYS.filter((k) => (k === key ? !offered : current.filtersLeftOut?.includes(k)))
      return { ...current, filtersLeftOut: rest.length ? rest : undefined }
    })
  // An example category to show the sentence with: linen shirts where there are some.
  const sample: SampleCategory = (() => {
    const own = collections.filter((c) => c.side === 'men' && c.kind === 'category')
    return own.find((c) => c.slug === 'linen-shirts') ?? own[0] ?? { name: 'Linen shirts' }
  })()
  // Problems these fields cannot show (in a collection's own words) are listed with where they are.
  const placeholder: OfficeCollection = { side: 'men', kind: 'category', slug: '', key: '', name: '', inSentence: null, path: '', description: null, hidden: false }
  const SHARED = 'Filters and empty collections'
  const elsewhere = problemsElsewhere(errors, placeholder, -1, collections, value).filter((p) => p.path !== SHARED)
  const missing = useToFinish(collectionsDocumentSchema, value, { copy: collectionsFields, values, linkChoices })
  const toFinish = {
    ...Object.fromEntries(Object.entries(missing).filter(([path]) => path.startsWith('empty'))),
    ...Object.fromEntries(problemsElsewhere(missing, placeholder, -1, collections, value).filter((p) => p.path !== SHARED).map((issue) => [issue.path, issue.message])),
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    setIntent(intentOf(event))
    form.onSubmit(event)
  }

  const tools = { idBase: uid, name: '', facts, values, linkChoices, canUpload, readOnly: Boolean(readOnly), variant: 'page' as const, products: {}, rememberProduct: () => {} }

  return (
    <>
      {readOnly ? null : <KeptWords id="collections-shared" staffId={props.staffId} doc={doc} part={SHARED_PART} savedAgain={COLLECTIONS_SAVED_AGAIN} />}
      <OfficeForm id={FORM} onSubmit={onSubmit} noValidate className={styles.form}>
        <input type="hidden" name="key" value={KEY} />
        <input type="hidden" name="version" value={doc.version} />
        <input type="hidden" name="value" value={JSON.stringify(value)} />
        <ToolsContext.Provider value={tools}>
          <fieldset disabled={Boolean(readOnly)} className={styles.fields}>
            <legend className="visually-hidden">Filters and empty collections</legend>

            <Part id={`${uid}filters`} title="Filters" hint="The filters customers can use in every collection. A filter is shown only where there is more than one choice; the price ranges are worked out from the prices in the collection.">
              <div className={styles.group}>
                {FILTER_KEYS.map((key) => (
                  <Checkbox key={key} name={`filter.${key}`} label={FILTER_NAMES[key]} hint={key === 'categories' ? 'Shown in All products and hand-picked collections.' : undefined} checked={!leftOut.includes(key)} onChange={(e) => setFilter(key, e.target.checked)} />
                ))}
              </div>
            </Part>

            <Part id={`${uid}sold-out`} title="Sold-out items" hint="An item is sold out when no size is in stock.">
              <Switch
                checked={showsSoldOutLast(value)}
                onChange={(last) => edit((current) => ({ ...current, soldOutLast: last ? undefined : false }))}
                label="Show sold-out items last"
                description="Applies to collections, search results, fabric pages and automatic suggestions such as You may also like, in every sort order. Items return to their usual position when they are back in stock."
              />
            </Part>

            <Part id={`${uid}empty`} title="Empty collection messages" hint="Shown when a category, New in or Sale has no products, followed by links to other categories.">
              <WordsField id={`${uid}empty-title`} name="empty.title" label="Heading" hint="Used for categories and New in." value={empty.title} onChange={(title) => setEmpty({ title })} error={errors['empty.title']} max={60} />
              <div className={styles.group}>
                <SentenceField
                  legend="Category message"
                  sample={sample}
                  value={empty.categoryOneSide.men}
                  onChange={(next) => setEmpty({ category: { ...empty.category, men: next }, categoryOneSide: { ...empty.categoryOneSide, men: next } })}
                  errors={{
                    before: errors['empty.categoryOneSide.men.before'] ?? errors['empty.category.men.before'],
                    after: errors['empty.categoryOneSide.men.after'] ?? errors['empty.category.men.after'],
                  }}
                />
              </div>
              <WordsField id={`${uid}empty-new`} name="empty.newIn" label="New in message" value={empty.newIn} onChange={(newIn) => setEmpty({ newIn })} error={errors['empty.newIn']} max={160} />
              <div className={styles.pair}>
                <WordsField id={`${uid}empty-sale-title`} name="empty.saleTitle" label="Sale heading" hint="Shown when the Sale collection has no products." value={empty.saleTitle} onChange={(saleTitle) => setEmpty({ saleTitle })} error={errors['empty.saleTitle']} max={60} />
                <WordsField id={`${uid}empty-sale`} name="empty.sale" label="Sale message" value={empty.sale} onChange={(sale) => setEmpty({ sale })} error={errors['empty.sale']} max={160} />
              </div>
            </Part>
          </fieldset>
        </ToolsContext.Provider>
        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        <CopyNotes notes={notes} problems={elsewhere} labelFor={(path) => (path.includes('.') ? labelFor(path) : path)} />
        {readOnly ? null : <ToFinish id={`${uid}finish`} problems={toFinish} labelFor={labelFor} />}
        {props.waiting.length ? <p className={styles.note}>The draft also includes changes to {props.waiting.map((w) => w.label).join(', ')}. These will be published too.</p> : null}
      </OfficeForm>

      <DraftBar
        form={FORM}
        kept
        version={doc.version}
        edited={doc.edited}
        state={props.state}
        drafts
        hasDraft={props.hasDraft}
        previewHref={props.previewHref}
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
          viewHref={props.previewHref}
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
