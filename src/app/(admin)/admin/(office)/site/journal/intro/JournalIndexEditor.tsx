'use client'

import { useId, useMemo, useState, type FormEvent } from 'react'
import { discardDocumentDraftAction, restoreDocumentAction, saveDocumentAction, unscheduleDocumentAction } from '@/app/actions/admin/site/documents'
import { JOURNAL_CATEGORIES, journalIndexSchema, type JournalIndexDocument } from '@/lib/site/content'
import type { LinkChoice } from '@/lib/site/links'
import { checkCopy, META_MAX } from '@/lib/site/copy-checks'
import { journalIndexFields } from '@/lib/site/copy-fields'
import { withFacts, type FactOption, type FactValues } from '@/lib/site/facts'
import type { HistoryRow } from '@/lib/site/versions'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { ToolsContext, WordsField } from '@/ui/admin/BlockEditor'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { ConflictNotice, DraftBar, intentOf, KeptWords, useDocumentState, type DraftIntent } from '@/ui/admin/DraftBar'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { RepeatList } from '@/ui/admin/RepeatList'
import { ToFinish, useToFinish } from '@/ui/admin/ToFinish'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { WholeCount } from '@/ui/CharacterCount'
import { Checkbox } from '@/ui/Checkbox'
import { Field } from '@/ui/Field'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { useShiftingErrors } from '../../pages/editor-parts'
import styles from '../../pages/pages.module.css'

const KEY = 'journal.index'
const NO_LINKS: readonly LinkChoice[] = []
const LABELS: Record<string, string> = { title: 'Title', intro: 'Introduction', description: 'Description for search engines', shown: 'Show the journal', kinds: 'Story categories' }
const labelFor = (path: string) => (/^kinds\.\d+$/.test(path) ? `Category ${Number(path.split('.')[1]) + 1}` : (LABELS[path] ?? path))

export interface JournalIndexEditorProps {
  value: JournalIndexDocument
  version: number
  state: string
  hasDraft: boolean
  /** When the draft goes on the shop by itself (ISO), or null. */
  scheduledAt: string | null
  facts: readonly FactOption[]
  history: readonly HistoryRow[]
  readOnly: string | null
  /** Whose unsaved words are kept (KeptWords): the staff member the page was drawn for. */
  staffId: string
}

/**
 * The journal page (Site, Journal, Journal page): whether the journal is on the shop (off, its links,
 * its part of the home page, its pages and its sitemap lines go with it), its title, introduction and
 * description for search engines, and the kinds a story may be. Kept as a draft until published;
 * Preview shows the journal with the draft.
 */
export function JournalIndexEditor({ value: stored, version, state, hasDraft, scheduledAt, facts, history, readOnly, staffId }: JournalIndexEditorProps) {
  // Ids made for this editor, so a copy the office keeps hidden after leaving never shares them.
  const uid = useId()
  const FORM = `${uid}form`
  const doc = useDocumentState(stored, version)
  const { value, setValue } = doc
  const [intent, setIntent] = useState<DraftIntent | null>(null)
  const form = useAdminForm<SiteResult>(saveDocumentAction, {
    onSuccess: (result) => {
      doc.saved(result)
      if (result.message) toast({ message: result.message })
    },
  })
  const { errors, reorder } = useShiftingErrors(form.errors, form.result)
  // A draft kept from before the journal had these choices holds neither.
  const shown = value.shown ?? true
  const kinds = value.kinds ?? JOURNAL_CATEGORIES
  const failed = form.result && !form.result.ok ? form.result : null
  const values = useMemo(() => Object.fromEntries(facts.map((f) => [f.name, f.value])) as FactValues, [facts])
  const notes = useMemo(() => checkCopy(journalIndexFields(value), { facts: values }).notes, [value, values])
  const toFinish = useToFinish(journalIndexSchema, value, { copy: journalIndexFields, values, linkChoices: NO_LINKS })
  const set = (next: Partial<JournalIndexDocument>) => setValue((current) => ({ ...current, ...next }))
  const length = withFacts(value.description, values).length

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    setIntent(intentOf(event))
    form.onSubmit(event)
  }

  const tools = { idBase: uid, name: '', facts, values, linkChoices: [], canUpload: false, readOnly: Boolean(readOnly), variant: 'story' as const, products: {}, rememberProduct: () => {} }

  return (
    <>
      {readOnly ? null : <KeptWords id="journal.index" staffId={staffId} doc={doc} />}
      <OfficeForm id={FORM} onSubmit={onSubmit} noValidate className={styles.form}>
        <input type="hidden" name="key" value={KEY} />
        <input type="hidden" name="version" value={doc.version} />
        <input type="hidden" name="value" value={JSON.stringify(value)} />
        <ToolsContext.Provider value={tools}>
          <fieldset disabled={Boolean(readOnly)} className={styles.fields}>
            <legend className="visually-hidden">Journal page</legend>
            <Checkbox
              label="Show the journal"
              hint="If this is not ticked, the journal and its stories are hidden from the shop, with every link to them and the journal section of the home page. Nothing is deleted."
              checked={shown}
              onChange={(e) => set({ shown: e.target.checked })}
            />
            <div className={styles.group}>
              <WordsField id={`${uid}title`} name="title" label="Title" hint="The heading at the top of the journal." value={value.title} onChange={(title) => set({ title })} error={errors.title} max={60} />
            </div>
            <div className={styles.group}>
              <WordsField id={`${uid}intro`} name="intro" label="Introduction" hint="One line under the title, shown while a story is published." value={value.intro} onChange={(intro) => set({ intro })} error={errors.intro} multiline rows={2} max={200} />
            </div>
            <div className={styles.group}>
              <WordsField
                id={`${uid}description`}
                name="description"
                label="Description for search engines"
                hint="One or two sentences, shown in search results and shared links."
                value={value.description}
                onChange={(description) => set({ description })}
                error={errors.description}
                multiline
                rows={3}
              />
              <WholeCount length={length} max={META_MAX} including="including details inserted from Settings" />
            </div>
            <div className={styles.group}>
              <RepeatList
                legend="Story categories"
                hint="Shown above a story’s title. A story keeps its category until you change it in the story."
                items={[...kinds]}
                onChange={(next, order) => {
                  reorder('kinds', order)
                  set({ kinds: next })
                }}
                itemLabel={(kind, index) => kind || `Category ${index + 1}`}
                newItem={() => ''}
                addLabel="Add category"
                min={1}
                max={8}
                error={errors.kinds}
                render={(kind, index, update) => (
                  <Field id={`${uid}kind-${index}`} label={`Category ${index + 1}`} error={errors[`kinds.${index}`]}>
                    {(p) => <TextInput {...p} name={`kinds.${index}`} value={kind} maxLength={24} autoComplete="off" onChange={(e) => update(e.target.value)} />}
                  </Field>
                )}
              />
            </div>
          </fieldset>
        </ToolsContext.Provider>
        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        <CopyNotes notes={notes} labelFor={labelFor} />
        {readOnly ? null : <ToFinish id={`${uid}finish`} problems={toFinish} labelFor={labelFor} />}
      </OfficeForm>

      <DraftBar
        form={FORM}
        kept
        version={doc.version}
        edited={doc.edited}
        state={state}
        drafts
        hasDraft={hasDraft}
        previewHref="/admin/preview/journal"
        toFinish={{ id: `${uid}finish`, count: Object.keys(toFinish).length }}
        pending={form.pending}
        intent={intent}
        discard={{ action: discardDocumentDraftAction, hidden: { key: KEY, version: String(doc.version) } }}
        schedule={{ at: scheduledAt, error: errors.publishAt, cancel: { action: unscheduleDocumentAction, hidden: { key: KEY, version: String(doc.version) } } }}
        readOnly={readOnly}
      />

      <div className={styles.history}>
        <VersionHistory
          versions={history}
          of={{ kind: 'document', ref: KEY }}
          viewHref="/admin/preview/journal"
          outcome="The restored version is saved as a draft."
          restore={
            readOnly
              ? undefined
              : {
                  action: restoreDocumentAction,
                  hidden: { key: KEY, version: String(doc.version) },
                  onRestored: (result) => {
                    if (result.value && result.version) doc.replace(result.value as JournalIndexDocument, result.version)
                  },
                }
          }
        />
      </div>
    </>
  )
}
