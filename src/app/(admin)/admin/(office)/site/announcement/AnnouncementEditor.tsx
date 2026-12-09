'use client'

import { useMemo, useRef, type FormEvent } from 'react'
import { restoreDocumentAction } from '@/app/actions/admin/site/documents'
import { saveAnnouncementAction } from '@/app/actions/admin/site/announcement'
import { isSitePath } from '@/content/text'
import { checkCopy } from '@/lib/site/copy-checks'
import { announcementFields } from '@/lib/site/copy-fields'
import { withFacts, type FactOption, type FactValues } from '@/lib/site/facts'
import type { AnnouncementSettings } from '@/lib/site/settings'
import type { HistoryRow } from '@/lib/site/versions'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { ConflictNotice, DraftBar, useDocumentState } from '@/ui/admin/DraftBar'
import { FactsMenu } from '@/ui/admin/FactsMenu'
import { LinkField } from '@/ui/admin/LinkField'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { Field } from '@/ui/Field'
import { Switch } from '@/ui/Switch'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import styles from './announcement.module.css'

const FORM = 'announcement-form'
const KEY = 'settings.announcement'

const LABELS: Record<string, string> = {
  text: 'Long line',
  shortText: 'Short line for phones',
  'link.label': 'Link’s words',
  'link.href': 'Link’s address',
}

export interface AnnouncementEditorProps {
  value: AnnouncementSettings
  /** The version the editor was opened at. */
  version: number
  /** The state line for the DraftBar, worked out on the server. */
  state: string
  facts: readonly FactOption[]
  paths: readonly string[]
  history: readonly HistoryRow[]
  /** Why this person cannot change it (assistants), or null. */
  readOnly: string | null
}

/**
 * The announcement's form (Site, Announcement): on or off, the long line with its link (768 px and
 * wider), the short line for phones, with facts, a preview of both as the shop shows them, the
 * house-style notes as staff type, Save (on the shop at once), the conflict refusal and the
 * versions with Restore. Sent as named fields to saveAnnouncementAction with the version it was
 * opened at.
 */
export function AnnouncementEditor({ value: stored, version, state, facts, paths, history, readOnly }: AnnouncementEditorProps) {
  // The value and the version held, kept right while the page refreshes after a save or a restore.
  const doc = useDocumentState(stored, version)
  const { value, setValue } = doc
  const formRef = useRef<HTMLFormElement>(null)
  const form = useAdminForm<SiteResult>(saveAnnouncementAction, {
    onSuccess: (result) => {
      doc.saved(result)
      if (result.message) toast({ message: result.message })
    },
  })
  const failed = form.result && !form.result.ok ? form.result : null
  const values = useMemo(() => Object.fromEntries(facts.map((f) => [f.name, f.value])) as FactValues, [facts])
  const notes = useMemo(() => checkCopy(announcementFields(value), { facts: values }).notes, [value, values])
  const edited = () => formRef.current?.dispatchEvent(new Event('site-edit', { bubbles: true }))
  const set = (next: Partial<AnnouncementSettings>) => setValue((current) => ({ ...current, ...next }))

  const shown = { text: withFacts(value.text, values), shortText: withFacts(value.shortText, values), label: value.link.label, href: withFacts(value.link.href, values) }

  return (
    <>
      <section className={styles.preview} aria-labelledby="announcement-preview">
        <h2 id="announcement-preview" className={styles.previewTitle}>
          How it looks on the shop
        </h2>
        {value.on ? (
          <div className={styles.previewGrid}>
            <figure className={styles.previewFigure}>
              <figcaption className={styles.previewCaption}>Tablets and computers</figcaption>
              <p className={styles.barLong}>
                <span>{shown.text}</span>
                <span className={styles.barLink}>{shown.label}</span>
              </p>
            </figure>
            <figure className={styles.previewFigure}>
              <figcaption className={styles.previewCaption}>Phones</figcaption>
              <p className={styles.barShort}>{shown.shortText}</p>
            </figure>
          </div>
        ) : (
          <p className={styles.off}>The announcement is off: the shop shows no line above the header.</p>
        )}
      </section>

      <form id={FORM} ref={formRef} onSubmit={(event: FormEvent<HTMLFormElement>) => form.onSubmit(event)} noValidate className={styles.form}>
        <input type="hidden" name="version" value={doc.version} />
        <input type="hidden" name="on" value={value.on ? 'on' : ''} />
        <fieldset disabled={Boolean(readOnly)} className={styles.fields}>
          <legend className="visually-hidden">The announcement</legend>
          <Switch
            checked={value.on}
            onChange={(on) => {
              set({ on })
              edited()
            }}
            label="Show the announcement"
            description="Off takes the line away from every page. The words below are kept for next time."
            disabled={Boolean(readOnly)}
          />

          <div className={styles.group}>
            <Field id="announcement-text" label="Long line" hint="Tablets and computers, with the link after it. Up to 140 characters." error={form.errors.text}>
              {(p) => <TextInput {...p} name="text" value={value.text} maxLength={140} onChange={(e) => set({ text: e.target.value })} />}
            </Field>
            {readOnly ? null : <FactsMenu facts={facts} target="announcement-text" />}
          </div>

          <div className={styles.group}>
            <Field id="announcement-short" label="Short line for phones" hint="One short line, without the link. Up to 60 characters." error={form.errors.shortText}>
              {(p) => <TextInput {...p} name="shortText" value={value.shortText} maxLength={60} onChange={(e) => set({ shortText: e.target.value })} />}
            </Field>
            {readOnly ? null : <FactsMenu facts={facts} target="announcement-short" />}
          </div>

          <div className={styles.group}>
            <LinkField
              legend="Link after the long line"
              name="link"
              value={value.link}
              onChange={(link) => set({ link })}
              paths={paths}
              facts={facts}
              labelMax={32}
              labelHint="Say where it goes, for example Book a fitting. Up to 32 characters."
              errors={{ label: form.errors['link.label'], href: form.errors['link.href'] }}
            />
            {isSitePath(value.link.href) || !value.link.href ? null : <p className={styles.note}>This link leaves the shop or starts a call or an email.</p>}
          </div>
        </fieldset>

        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        <CopyNotes notes={notes} labelFor={(path) => LABELS[path] ?? path} />
      </form>

      <DraftBar form={FORM} version={doc.version} state={state} drafts={false} pending={form.pending} readOnly={readOnly} />

      <div className={styles.history}>
        <VersionHistory
          versions={history}
          outcome="It goes on the shop at once."
          restore={
            readOnly
              ? undefined
              : {
                  action: restoreDocumentAction,
                  hidden: { key: KEY, version: String(doc.version) },
                  onRestored: (result) => {
                    if (result.value && result.version) doc.replace(result.value as AnnouncementSettings, result.version)
                  },
                }
          }
        />
      </div>
    </>
  )
}
