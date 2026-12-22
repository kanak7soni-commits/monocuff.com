'use client'

import { useMemo, useRef, type FormEvent } from 'react'
import { restoreDocumentAction, saveDocumentAction } from '@/app/actions/admin/site/documents'
import { checkCopy } from '@/lib/site/copy-checks'
import { wordingFields } from '@/lib/site/copy-fields'
import { withFacts, type FactOption, type FactValues } from '@/lib/site/facts'
import type { LinkChoice } from '@/lib/site/links'
import type { HistoryRow } from '@/lib/site/versions'
import { WORDING_LIMITS, WORDING_PARTS, type WordingPart, type WordingSettings } from '@/lib/site/wording'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { ToolsContext, WordsField } from '@/ui/admin/BlockEditor'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { ConflictNotice, DraftBar, useDocumentState } from '@/ui/admin/DraftBar'
import { LinkField } from '@/ui/admin/LinkField'
import { RepeatList } from '@/ui/admin/RepeatList'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { Field } from '@/ui/Field'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import { useShiftingErrors } from '../pages/editor-parts'
import styles from './wording.module.css'

const FORM = 'wording-form'
const KEY = 'settings.words'

/** "Page not found, link 2: address", for the house-style notes. */
function labelFor(path: string): string {
  const [part, field, index, last] = path.split('.')
  const title = WORDING_PARTS.find((p) => p.key === part)?.title ?? path
  if (field === 'links') return `${title}, link ${Number(index) + 1}: ${last === 'href' ? 'address' : 'text'}`
  if (field === 'benefits') return `${title}, benefit ${Number(index) + 1}`
  return `${title}: ${field}`
}

export interface WordingEditorProps {
  value: WordingSettings
  /** The version the editor was opened at. */
  version: number
  /** The state line for the DraftBar, worked out on the server. */
  state: string
  facts: readonly FactOption[]
  linkChoices: readonly LinkChoice[]
  history: readonly HistoryRow[]
  /** Why this person cannot change it (assistants), or null. */
  readOnly: string | null
}

/**
 * Site, Standard wording: a heading and a text for each page that has little to show, the links of
 * Page not found and the benefits of an account, each under the name of its page with where it is
 * shown. The text may hold links and facts. Saved at once, with its versions below.
 */
export function WordingEditor({ value: stored, version, state, facts, linkChoices, history, readOnly }: WordingEditorProps) {
  const doc = useDocumentState(stored, version)
  const { value, setValue } = doc
  const formRef = useRef<HTMLFormElement>(null)
  const form = useAdminForm<SiteResult>(saveDocumentAction, {
    onSuccess: (result) => {
      doc.saved(result)
      if (result.message) toast({ message: result.message })
    },
  })
  const failed = form.result && !form.result.ok ? form.result : null
  const { errors, reorder } = useShiftingErrors(form.errors, form.result)
  const values = useMemo(() => Object.fromEntries(facts.map((f) => [f.name, f.value])) as FactValues, [facts])
  const notes = useMemo(() => checkCopy(wordingFields(value), { facts: values }).notes, [value, values])
  const set = <K extends WordingPart>(key: K, change: Partial<WordingSettings[K]>) => {
    setValue((current) => ({ ...current, [key]: { ...current[key], ...change } }))
    // A row moved or removed without typing is a change to save too.
    formRef.current?.dispatchEvent(new Event('site-edit', { bubbles: true }))
  }
  const tools = { idBase: 'wording-', name: '', facts, values, linkChoices, canUpload: false, readOnly: Boolean(readOnly), variant: 'page' as const, products: {}, rememberProduct: () => {} }

  return (
    <>
      <form id={FORM} ref={formRef} onSubmit={(event: FormEvent<HTMLFormElement>) => form.onSubmit(event)} noValidate className={styles.form}>
        <input type="hidden" name="key" value={KEY} />
        <input type="hidden" name="version" value={doc.version} />
        <input type="hidden" name="value" value={JSON.stringify(value)} />
        <ToolsContext.Provider value={tools}>
          <fieldset disabled={Boolean(readOnly)} className={styles.fieldset}>
            <legend className="visually-hidden">Standard wording</legend>
            {WORDING_PARTS.map(({ key, title, where }) => {
              const words = value[key]
              return (
                <section key={key} aria-labelledby={`wording-${key}`} className={styles.section}>
                  <div>
                    <h2 id={`wording-${key}`} className={styles.title}>
                      {title}
                    </h2>
                    <p className={styles.where}>{where}</p>
                  </div>
                  <div className={styles.fields}>
                    {'heading' in words ? (
                      <WordsField
                        id={`wording-${key}-heading`}
                        name={`${key}.heading`}
                        label={<PartLabel part={title}>Heading</PartLabel>}
                        value={words.heading}
                        onChange={(heading) => set(key, { heading })}
                        error={errors[`${key}.heading`]}
                        max={WORDING_LIMITS.heading}
                      />
                    ) : null}
                    <WordsField
                      id={`wording-${key}-text`}
                      name={`${key}.text`}
                      label={<PartLabel part={title}>Text</PartLabel>}
                      hint={key === 'signIn' ? 'Shown above the benefits of an account.' : undefined}
                      value={words.text}
                      onChange={(text) => set(key, { text })}
                      error={errors[`${key}.text`]}
                      max={WORDING_LIMITS.text}
                      multiline
                      rows={2}
                      links
                      optional
                    />
                    {key === 'notFound' ? (
                      <RepeatList
                        legend="Links"
                        hint={`Shown under Helpful links, in this order. Up to ${WORDING_LIMITS.links}. If you remove every link, the page shows New in, the first category, Track an order and Contact customer care.`}
                        items={value.notFound.links}
                        onChange={(links, order) => {
                          reorder('notFound.links', order)
                          set('notFound', { links })
                        }}
                        itemLabel={(link, i) => withFacts(link.label, values) || `Link ${i + 1}`}
                        newItem={() => ({ label: '', href: '' })}
                        addLabel="Add link"
                        max={WORDING_LIMITS.links}
                        error={errors['notFound.links']}
                        render={(link, i, change) => (
                          <LinkField
                            legend={`Link ${i + 1}`}
                            name={`notFound.links.${i}`}
                            value={link}
                            onChange={change}
                            linkChoices={linkChoices}
                            facts={facts}
                            labelMax={WORDING_LIMITS.link}
                            errors={{ label: errors[`notFound.links.${i}.label`], href: errors[`notFound.links.${i}.href`] }}
                          />
                        )}
                      />
                    ) : null}
                    {key === 'signIn' ? (
                      <RepeatList<string>
                        legend="Benefits of an account"
                        hint={`Shown as a list, in this order. Up to ${WORDING_LIMITS.benefits}.`}
                        items={value.signIn.benefits}
                        onChange={(benefits, order) => {
                          reorder('signIn.benefits', order)
                          set('signIn', { benefits })
                        }}
                        itemLabel={(benefit, i) => benefit || `Benefit ${i + 1}`}
                        newItem={() => ''}
                        addLabel="Add benefit"
                        empty="No benefits are listed."
                        max={WORDING_LIMITS.benefits}
                        error={errors['signIn.benefits']}
                        render={(benefit, i, change) => (
                          <Field id={`wording-benefit-${i}`} label={`Benefit ${i + 1}`} error={errors[`signIn.benefits.${i}`]}>
                            {(p) => <TextInput {...p} name={`signIn.benefits.${i}`} value={benefit} maxLength={WORDING_LIMITS.benefit} onChange={(e) => change(e.target.value)} />}
                          </Field>
                        )}
                      />
                    ) : null}
                  </div>
                </section>
              )
            })}
          </fieldset>
        </ToolsContext.Provider>
        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        <CopyNotes notes={notes} labelFor={labelFor} />
      </form>

      <DraftBar form={FORM} version={doc.version} state={state} drafts={false} pending={form.pending} readOnly={readOnly} />

      <div className={styles.history}>
        <VersionHistory
          versions={history}
          of={{ kind: 'document', ref: KEY }}
          outcome="The restored version is published immediately."
          restore={
            readOnly
              ? undefined
              : {
                  action: restoreDocumentAction,
                  hidden: { key: KEY, version: String(doc.version) },
                  onRestored: (result) => {
                    if (result.value && result.version) doc.replace(result.value as WordingSettings, result.version)
                  },
                }
          }
        />
      </div>
    </>
  )
}

/** "Heading", with the page it belongs to for those who hear the field alone. */
function PartLabel({ part, children }: { part: string; children: string }) {
  return (
    <>
      <span className="visually-hidden">{part}: </span>
      {children}
    </>
  )
}
