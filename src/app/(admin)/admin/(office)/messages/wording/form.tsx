'use client'

import Link from 'next/link'
import { Fragment, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { discardDocumentDraftAction, restoreDocumentAction, saveDocumentAction, unscheduleDocumentAction } from '@/app/actions/admin/site/documents'
import { schemaProblems } from '@/lib/site/checks'
import { messageFieldLabel, messagePartLabel, messageProblems, messageSettingsSchema, SHOP_DETAILS, type DetailOption, type MessageKindKey, type MessageSettings } from '@/lib/site/messages'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { ConflictNotice, DraftBar, intentOf, KeptWords, markEdited, useDocumentState, type DocumentState, type DraftIntent } from '@/ui/admin/DraftBar'
import { InsertMenu, type InsertOption } from '@/ui/admin/InsertMenu'
import { ToFinish } from '@/ui/admin/ToFinish'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { TextInput } from '@/ui/TextInput'
import { Textarea } from '@/ui/Textarea'
import { toast } from '@/ui/Toast'
import type { WordingScreen } from './load'
import styles from './wording.module.css'

/*
 * What the editors of Messages, Wording share (one message; the sender and closing words): the words of
 * every message are one document kept as one draft, so each editor holds it whole and changes its part.
 */

const KEY = 'messages'

export interface WordingForm {
  value: MessageSettings
  /** Changes the document, and tells the bar that something waits to be saved. */
  edit: (next: (current: MessageSettings) => MessageSettings) => void
  /** The problems the server found, by path, until the words are changed. */
  errors: Readonly<Record<string, string>>
}

export interface WordingEditorProps<Part> {
  screen: WordingScreen
  /** What this editor changes: a message, or `emails`. */
  part: MessageKindKey | 'emails'
  /** Its words within the document, kept in this browser while they are unsaved, and how they go back into it. */
  read: (settings: MessageSettings) => Part
  write: (settings: MessageSettings, part: Part) => MessageSettings
  /** The fields, and what the preview beside them shows. */
  fields: (form: WordingForm) => ReactNode
  preview: (value: MessageSettings) => ReactNode
}

/** The form of an editor with the preview beside it, the bar with Save draft and Publish, and the versions. */
export function WordingEditor<Part>({ screen, part, read, write, fields, preview }: WordingEditorProps<Part>) {
  const { readOnly } = screen
  // Named for the part: the office keeps an editor it has left mounted but hidden, so a fixed id would be on the page twice.
  const formId = `message-${part}-form`
  const finishId = `message-${part}-finish`
  const previewId = `message-${part}-preview`
  const doc = useDocumentState(screen.value, screen.version)
  const [intent, setIntent] = useState<DraftIntent | null>(null)
  const form = useAdminForm<SiteResult>(saveDocumentAction, {
    onSuccess: (result) => {
      doc.saved(result)
      if (result.message) toast({ message: result.message })
    },
  })
  const failed = form.result && !form.result.ok ? form.result : null
  const missing = useMemo(() => {
    const parsed = messageSettingsSchema.safeParse(doc.value)
    return parsed.success ? messageProblems(parsed.data) : schemaProblems(parsed.error)
  }, [doc.value])
  const edit = (next: (current: MessageSettings) => MessageSettings) => {
    doc.setValue(next)
    markEdited(formId)
  }
  const others = screen.waiting.filter((other) => other !== part)
  // Only this editor's part is kept and put back, so words others have saved since stay.
  const kept: Pick<DocumentState<Part>, 'value' | 'version' | 'edited' | 'setValue'> = { version: doc.version, edited: doc.edited, value: read(doc.value), setValue: (next) => doc.setValue((current) => write(current, typeof next === 'function' ? (next as (part: Part) => Part)(read(current)) : next)) }
  const hidden = { key: KEY, version: String(doc.version) }

  return (
    <>
      {readOnly ? null : <KeptWords id={`message-${part}`} form={formId} doc={kept} />}
      <div className={styles.editor}>
        <form
          id={formId}
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            setIntent(intentOf(event))
            form.onSubmit(event)
          }}
          noValidate
          className={styles.form}
        >
          <input type="hidden" name="key" value={KEY} />
          <input type="hidden" name="version" value={doc.version} />
          <input type="hidden" name="value" value={JSON.stringify(doc.value)} />
          <fieldset disabled={Boolean(readOnly)} className={styles.fieldset}>
            <legend className="visually-hidden">{messagePartLabel(part)}</legend>
            {/* A problem leaves its field once the words are right again, whichever way they were changed. */}
            {fields({ value: doc.value, edit, errors: Object.fromEntries(Object.entries(form.errors).filter(([path]) => path in missing || path === 'publishAt')) })}
          </fieldset>
          {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
          {readOnly ? null : <ToFinish id={finishId} problems={missing} labelFor={messageFieldLabel} />}
          {others.length ? (
            <p className={styles.note}>
              The draft also includes changes to{' '}
              {others.map((other, i) => (
                <Fragment key={other}>
                  {i ? ', ' : ''}
                  <OfficeLink href={`/admin/messages/wording/${other === 'emails' ? 'sender' : other}`}>{messagePartLabel(other)}</OfficeLink>
                </Fragment>
              ))}
              . These will be published too.
            </p>
          ) : null}
        </form>
        <aside className={styles.preview} aria-labelledby={previewId}>
          <h2 id={previewId} className={styles.partTitle}>
            Preview
          </h2>
          {preview(doc.value)}
        </aside>
      </div>

      <DraftBar
        form={formId}
        kept
        version={doc.version}
        state={screen.state}
        drafts
        hasDraft={screen.hasDraft}
        toFinish={{ id: finishId, count: Object.keys(missing).length }}
        pending={form.pending}
        intent={intent}
        updates="messages"
        discard={{ action: discardDocumentDraftAction, hidden, also: others.map(messagePartLabel).join(', ') }}
        schedule={{ at: screen.scheduledAt, error: form.errors.publishAt, cancel: { action: unscheduleDocumentAction, hidden } }}
        readOnly={readOnly}
      />

      <div className={styles.history}>
        <VersionHistory
          versions={screen.history}
          of={{ kind: 'document', ref: KEY }}
          title="Version history for all messages"
          outcome="The restored version is saved as a draft for all messages."
          restore={
            readOnly
              ? undefined
              : {
                  action: restoreDocumentAction,
                  hidden,
                  onRestored: (result) => {
                    if (result.value && result.version) doc.replace(result.value as MessageSettings, result.version)
                  },
                }
          }
        />
      </div>
    </>
  )
}

/** A part of the form: a hairline above, its heading and what it is for. */
export function Part({ id, title, hint, children }: { id: string; title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className={styles.part} aria-labelledby={id}>
      <div className={styles.partHead}>
        <h2 id={id} className={styles.partTitle}>
          {title}
        </h2>
        {hint ? <p className={styles.note}>{hint}</p> : null}
      </div>
      {children}
    </section>
  )
}

/** The details as the menu offers them; one that is a sentence reads better under its label than beside it. */
function insertGroups(options: readonly DetailOption[]) {
  const offered = (own: boolean): InsertOption[] =>
    options
      .filter((option) => !(option.name in SHOP_DETAILS) === own)
      .map(({ label, token, example, mustStay, sometimes }) => {
        const long = example.length > 32
        return {
          label,
          token,
          value: long ? '' : example || 'Not in this example',
          description: [mustStay ? 'Must stay in this text.' : '', sometimes ? 'Does not always apply.' : '', long ? example : ''].filter(Boolean).join(' ') || undefined,
        }
      })
  return [
    { title: 'This message', options: offered(true) },
    { title: 'Store', options: offered(false) },
  ].filter((group) => group.options.length)
}

export interface DetailFieldProps {
  id: string
  /** Its path in the document, which the server names its problem by. */
  name: string
  label: ReactNode
  hint?: ReactNode
  value: string
  onChange: (value: string) => void
  error?: string
  max: number
  options: readonly DetailOption[]
  /** The height of a text of several lines; one line without it. */
  rows?: number
  readOnly: boolean
}

/** Words that may hold details of the message, with Insert a detail under them. */
export function DetailField({ id, name, label, hint, value, onChange, error, max, options, rows, readOnly }: DetailFieldProps) {
  const groups = useMemo(() => insertGroups(options), [options])
  const keep = options.filter((option) => option.mustStay).map((option) => option.label)
  const stays = keep.length ? `Must stay in this text: ${keep.join(', ')}.` : null
  return (
    <div className={styles.field}>
      <Field id={id} label={label} hint={hint || stays ? [hint, stays].filter(Boolean).join(' ') : undefined} error={error}>
        {(control) =>
          rows ? (
            <Textarea {...control} name={name} value={value} rows={rows} maxLength={max} onChange={(event) => onChange(event.target.value)} />
          ) : (
            <TextInput {...control} name={name} value={value} maxLength={max} onChange={(event) => onChange(event.target.value)} />
          )
        }
      </Field>
      {readOnly ? null : (
        <div>
          <InsertMenu
            target={id}
            label="Insert a detail"
            subtitle="Filled in for each customer when the message is sent. The examples are from the preview."
            groups={groups}
            placeholder="For example number, date or address"
          />
        </div>
      )}
    </div>
  )
}

/** Said above words that differ from the original ones, with the way back to those; an Undo follows it. */
export function OriginalWords({ children, readOnly, use, undo }: { children: ReactNode; readOnly: boolean; use: () => void; undo: () => void }) {
  return (
    <p className={styles.changed}>
      {children}
      {readOnly ? null : (
        <Button
          type="button"
          variant="text"
          onClick={() => {
            use()
            toast({ message: 'The original words are back. Save the draft or publish to use them.', action: { label: 'Undo', onClick: undo } })
          }}
        >
          Use the original words
        </Button>
      )}
    </p>
  )
}

/** A link to another screen of the office, in a line of text. */
export function OfficeLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href}>{children}</Link>
}
