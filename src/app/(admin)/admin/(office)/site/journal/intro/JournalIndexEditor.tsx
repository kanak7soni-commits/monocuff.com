'use client'

import { useId, useMemo, useState, type FormEvent } from 'react'
import { discardDocumentDraftAction, restoreDocumentAction, saveDocumentAction } from '@/app/actions/admin/site/documents'
import type { JournalIndexDocument } from '@/lib/site/content'
import { checkCopy, META_MAX } from '@/lib/site/copy-checks'
import { journalIndexFields } from '@/lib/site/copy-fields'
import { withFacts, type FactOption, type FactValues } from '@/lib/site/facts'
import type { HistoryRow } from '@/lib/site/versions'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { ToolsContext, WordsField } from '@/ui/admin/BlockEditor'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { ConflictNotice, DraftBar, useDocumentState, type DraftIntent } from '@/ui/admin/DraftBar'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { toast } from '@/ui/Toast'
import styles from '../../pages/pages.module.css'

const KEY = 'journal.index'
const LABELS: Record<string, string> = { title: 'Title', intro: 'Introduction', description: 'Description for search engines' }

export interface JournalIndexEditorProps {
  value: JournalIndexDocument
  version: number
  state: string
  hasDraft: boolean
  facts: readonly FactOption[]
  history: readonly HistoryRow[]
  readOnly: string | null
}

/**
 * The journal page's words (Site, Journal, The journal's page): title, introduction (both set in
 * the house serif, so no amounts) and the description for search engines with its count. Kept as a
 * draft until published; Preview shows the journal with the draft.
 */
export function JournalIndexEditor({ value: stored, version, state, hasDraft, facts, history, readOnly }: JournalIndexEditorProps) {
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
  const failed = form.result && !form.result.ok ? form.result : null
  const values = useMemo(() => Object.fromEntries(facts.map((f) => [f.name, f.value])) as FactValues, [facts])
  const notes = useMemo(() => checkCopy(journalIndexFields(value), { facts: values }).notes, [value, values])
  const set = (next: Partial<JournalIndexDocument>) => setValue((current) => ({ ...current, ...next }))
  const length = withFacts(value.description, values).length

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
    setIntent(submitter?.value === 'publish' ? 'publish' : 'draft')
    form.onSubmit(event)
  }

  const tools = { idBase: uid, name: '', facts, values, paths: [], canUpload: false, readOnly: Boolean(readOnly), variant: 'story' as const, products: {}, rememberProduct: () => {} }

  return (
    <>
      <form id={FORM} onSubmit={onSubmit} noValidate className={styles.form}>
        <input type="hidden" name="key" value={KEY} />
        <input type="hidden" name="version" value={doc.version} />
        <input type="hidden" name="value" value={JSON.stringify(value)} />
        <ToolsContext.Provider value={tools}>
          <fieldset disabled={Boolean(readOnly)} className={styles.fields}>
            <legend className="visually-hidden">The journal’s page</legend>
            <div className={styles.group}>
              <WordsField id={`${uid}title`} name="title" label="Title" hint="The heading at the top of the journal." value={value.title} onChange={(title) => set({ title })} error={form.errors.title} max={60} serif />
            </div>
            <div className={styles.group}>
              <WordsField id={`${uid}intro`} name="intro" label="Introduction" hint="One line under the title, in the house typeface." value={value.intro} onChange={(intro) => set({ intro })} error={form.errors.intro} multiline rows={2} max={200} serif />
            </div>
            <div className={styles.group}>
              <WordsField
                id={`${uid}description`}
                name="description"
                label="Description for search engines"
                hint="One or two plain sentences that search engines and link previews show."
                value={value.description}
                onChange={(description) => set({ description })}
                error={form.errors.description}
                multiline
                rows={3}
              />
              <p className={length > META_MAX ? styles.countOver : styles.count} aria-live="polite">
                <span className="num">{length}</span> of <span className="num">{META_MAX}</span> characters with the facts filled in{length > META_MAX ? `: ${length - META_MAX} too many.` : '.'}
              </p>
            </div>
          </fieldset>
        </ToolsContext.Provider>
        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        <CopyNotes notes={notes} labelFor={(path) => LABELS[path] ?? path} />
      </form>

      <DraftBar
        form={FORM}
        version={doc.version}
        state={state}
        drafts
        hasDraft={hasDraft}
        previewHref="/admin/preview/journal"
        pending={form.pending}
        intent={intent}
        discard={{ action: discardDocumentDraftAction, hidden: { key: KEY, version: String(doc.version) } }}
        readOnly={readOnly}
      />

      <div className={styles.history}>
        <VersionHistory
          versions={history}
          outcome="It becomes the draft, to check and publish."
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
