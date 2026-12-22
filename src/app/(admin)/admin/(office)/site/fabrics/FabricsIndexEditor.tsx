'use client'

import { useId, useMemo, useRef } from 'react'
import { restoreDocumentAction, saveDocumentAction } from '@/app/actions/admin/site/documents'
import type { FabricsIndexDocument } from '@/lib/site/content'
import { checkCopy, META_MAX } from '@/lib/site/copy-checks'
import { fabricsIndexFields } from '@/lib/site/copy-fields'
import { withFacts, type FactOption, type FactValues } from '@/lib/site/facts'
import { siteIndexOf, type LinkChoice } from '@/lib/site/links'
import type { HistoryRow } from '@/lib/site/versions'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { ToolsContext, WordsField } from '@/ui/admin/BlockEditor'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { ConflictNotice, DraftBar, useDocumentState } from '@/ui/admin/DraftBar'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { Switch } from '@/ui/Switch'
import { toast } from '@/ui/Toast'
import styles from '../pages/pages.module.css'

const KEY = 'fabrics.index'
const LABELS: Record<string, string> = { title: 'Title', intro: 'Introduction', closing: 'Closing line', description: 'Description for search engines' }

export interface FabricsIndexEditorProps {
  value: FabricsIndexDocument
  version: number
  facts: readonly FactOption[]
  /** What a link can open, by name (editorContext().linkChoices). */
  linkChoices: readonly LinkChoice[]
  history: readonly HistoryRow[]
  readOnly: string | null
}

/**
 * The Fabrics page (Site, Fabrics page): one switch for the whole section, which keeps every word and
 * fabric, then the page's title, introduction, closing line and description for search engines.
 * Published as it is saved.
 */
export function FabricsIndexEditor({ value: stored, version, facts, linkChoices, history, readOnly }: FabricsIndexEditorProps) {
  // Ids made for this editor, so a copy the office keeps hidden after leaving never shares them.
  const uid = useId()
  const FORM = `${uid}form`
  const formRef = useRef<HTMLFormElement>(null)
  const doc = useDocumentState(stored, version)
  const { value, setValue } = doc
  const form = useAdminForm<SiteResult>(saveDocumentAction, {
    onSuccess: (result) => {
      doc.saved(result)
      if (result.message) toast({ message: result.message })
    },
  })
  const failed = form.result && !form.result.ok ? form.result : null
  const values = useMemo(() => Object.fromEntries(facts.map((f) => [f.name, f.value])) as FactValues, [facts])
  const notes = useMemo(() => checkCopy(fabricsIndexFields(value), { facts: values, sitePaths: siteIndexOf(linkChoices) }).notes, [value, values, linkChoices])
  const set = (next: Partial<FabricsIndexDocument>) => setValue((current) => ({ ...current, ...next }))
  const length = withFacts(value.description, values).length

  const tools = { idBase: uid, name: '', facts, values, linkChoices, canUpload: false, readOnly: Boolean(readOnly), variant: 'page' as const, products: {}, rememberProduct: () => {} }

  return (
    <>
      <form id={FORM} ref={formRef} onSubmit={form.onSubmit} noValidate className={styles.form}>
        <input type="hidden" name="key" value={KEY} />
        <input type="hidden" name="version" value={doc.version} />
        <input type="hidden" name="intent" value="publish" />
        <input type="hidden" name="value" value={JSON.stringify(value)} />
        <ToolsContext.Provider value={tools}>
          <fieldset disabled={Boolean(readOnly)} className={styles.fields}>
            <legend className="visually-hidden">Fabrics page</legend>
            <div>
              <Switch
                checked={value.shown}
                onChange={(shown) => {
                  set({ shown })
                  formRef.current?.dispatchEvent(new Event('site-edit', { bubbles: true }))
                }}
                label="Show the Fabrics section"
                description="The Fabrics page, each fabric’s page, Shop by fabric in the menu, the fabrics in search, their links and the featured fabric on the home page. While hidden, everything is kept."
                disabled={Boolean(readOnly)}
              />
            </div>
            <div className={styles.group}>
              <WordsField id={`${uid}title`} name="title" label="Title" hint="The heading at the top of the page." value={value.title} onChange={(title) => set({ title })} error={form.errors.title} max={60} />
            </div>
            <div className={styles.group}>
              <WordsField id={`${uid}intro`} name="intro" label="Introduction" hint="One line under the title." value={value.intro} onChange={(intro) => set({ intro })} error={form.errors.intro} multiline rows={2} max={200} />
            </div>
            <div className={styles.group}>
              <WordsField
                id={`${uid}closing`}
                name="closing"
                label="Closing line"
                hint="Shown under the fabrics. If it links to a page or story that is not in the shop, the line is hidden until it is."
                value={value.closing ?? ''}
                onChange={(closing) => set({ closing: closing || undefined })}
                error={form.errors.closing}
                multiline
                rows={3}
                max={300}
                links
                optional
              />
            </div>
            <div className={styles.group}>
              <WordsField
                id={`${uid}description`}
                name="description"
                label="Description for search engines"
                hint="One or two sentences, shown in search results and shared links."
                value={value.description}
                onChange={(description) => set({ description })}
                error={form.errors.description}
                multiline
                rows={3}
              />
              <p className={length > META_MAX ? styles.countOver : styles.count} aria-live="polite">
                <span className="num">{length}</span> of <span className="num">{META_MAX}</span> characters, including details inserted from Settings{length > META_MAX ? `: ${length - META_MAX} too many.` : '.'}
              </p>
            </div>
          </fieldset>
        </ToolsContext.Provider>
        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        <CopyNotes notes={notes} labelFor={(path) => LABELS[path] ?? path} />
      </form>

      <DraftBar form={FORM} version={doc.version} state="Changes are published when you save." drafts={false} pending={form.pending} readOnly={readOnly} />

      <div className={styles.history}>
        <VersionHistory
          versions={history}
          of={{ kind: 'document', ref: KEY }}
          outcome="The Fabrics page and the shop’s fabric links are updated immediately."
          restore={
            readOnly
              ? undefined
              : {
                  action: restoreDocumentAction,
                  hidden: { key: KEY, version: String(doc.version) },
                  onRestored: (result) => {
                    if (result.value && result.version) doc.replace(result.value as FabricsIndexDocument, result.version)
                  },
                }
          }
        />
      </div>
    </>
  )
}
