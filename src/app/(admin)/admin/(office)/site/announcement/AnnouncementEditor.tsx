'use client'

import { useMemo, useRef, type FormEvent } from 'react'
import { restoreDocumentAction } from '@/app/actions/admin/site/documents'
import { saveAnnouncementAction } from '@/app/actions/admin/site/announcement'
import { isSitePath } from '@/content/text'
import { formatWeekdayDate } from '@/lib/dates'
import { announcementStage } from '@/lib/site/announcement'
import { checkCopy } from '@/lib/site/copy-checks'
import { announcementFields } from '@/lib/site/copy-fields'
import { resolveFacts, type FactOption, type FactValues } from '@/lib/site/facts'
import type { AnnouncementSettings } from '@/lib/site/settings'
import type { HistoryRow } from '@/lib/site/versions'
import { withoutWhatsapp } from '@/lib/site/whatsapp'
import type { LinkChoice } from '@/lib/site/links'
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
  text: 'Full text',
  shortText: 'Short text for phones',
  'link.label': 'Link text',
  'link.href': 'Link address',
}

export interface AnnouncementEditorProps {
  value: AnnouncementSettings
  /** The version the editor was opened at. */
  version: number
  /** The state line for the DraftBar, worked out on the server. */
  state: string
  facts: readonly FactOption[]
  linkChoices: readonly LinkChoice[]
  /** When the page was read, to say whether the announcement's days include today. */
  now: string
  history: readonly HistoryRow[]
  /** Why this person cannot change it (assistants), or null. */
  readOnly: string | null
}

/** Where the announcement stands on its days, for the line under the preview; null when there is nothing to say. */
function daysLine(value: AnnouncementSettings, now: Date): string | null {
  const day = (iso: string) => formatWeekdayDate(new Date(`${iso}T12:00:00+05:30`))
  if (value.from && value.until && value.until < value.from) return null
  const stage = announcementStage(value, now)
  if (stage === 'ended') return `The last day was ${day(value.until!)}, so the announcement is no longer shown in the shop.`
  if (stage === 'waiting') return `The announcement will appear in the shop on ${day(value.from!)}${value.until ? ` and will be removed at the end of ${day(value.until)}` : ''}.`
  return value.until ? `The announcement will be removed at the end of ${day(value.until)}.` : null
}

/**
 * The announcement's form (Site, Announcement): on or off, the long line with its optional link
 * (768 px and wider), the short line for phones, its first and last day, whether checkout shows it
 * too, with facts, a preview of both as the shop shows them, the
 * house-style notes as staff type, Save (on the shop at once), the conflict refusal and the
 * versions with Restore. Sent as named fields to saveAnnouncementAction with the version it was
 * opened at.
 */
export function AnnouncementEditor({ value: stored, version, state, facts, linkChoices, now, history, readOnly }: AnnouncementEditorProps) {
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

  // As the shop shows it: facts filled in, and WhatsApp left out while the shop does not offer it.
  const words = resolveFacts({ text: value.text, shortText: value.shortText, link: value.link }, values)
  const bar = facts.some((f) => f.name === 'whatsappHref' && !f.offered) ? withoutWhatsapp(words, values.phoneHref) : words
  const shown = { text: bar.text, shortText: bar.shortText || bar.text, label: bar.link.href ? bar.link.label : '' }
  const waiting = Boolean(value.text) && !bar.text
  const days = value.on ? daysLine(value, new Date(now)) : null

  return (
    <>
      <section className={styles.preview} aria-labelledby="announcement-preview">
        <h2 id="announcement-preview" className={styles.previewTitle}>
          Preview
        </h2>
        {value.on && waiting ? (
          <p className={styles.off}>This announcement is about WhatsApp, which the shop does not currently offer. No bar appears above the header.</p>
        ) : value.on ? (
          <div className={styles.previewGrid}>
            <figure className={styles.previewFigure}>
              <figcaption className={styles.previewCaption}>Tablets and computers</figcaption>
              <p className={styles.barLong}>
                <span>{shown.text}</span>
                {shown.label ? <span className={styles.barLink}>{shown.label}</span> : null}
              </p>
            </figure>
            <figure className={styles.previewFigure}>
              <figcaption className={styles.previewCaption}>Phones</figcaption>
              <p className={styles.barShort}>
                <span className={shown.label ? styles.barShortLink : undefined}>{shown.shortText}</span>
              </p>
            </figure>
          </div>
        ) : (
          <p className={styles.off}>The announcement is hidden. No bar appears above the header.</p>
        )}
        {days ? <p className={styles.off}>{days}</p> : null}
      </section>

      <form id={FORM} ref={formRef} onSubmit={(event: FormEvent<HTMLFormElement>) => form.onSubmit(event)} noValidate className={styles.form}>
        <input type="hidden" name="version" value={doc.version} />
        <input type="hidden" name="on" value={value.on ? 'on' : ''} />
        <input type="hidden" name="checkout" value={value.checkout ? 'on' : ''} />
        <input type="hidden" name="link" value={value.link.href} />
        <fieldset disabled={Boolean(readOnly)} className={styles.fields}>
          <legend className="visually-hidden">Announcement</legend>
          <Switch
            checked={value.on}
            onChange={(on) => {
              set({ on })
              edited()
            }}
            label="Show the announcement bar"
            description="Appears at the top of the shop’s pages. For checkout, use Show at checkout below. The text is kept while the bar is hidden."
            disabled={Boolean(readOnly)}
          />

          <div className={styles.group}>
            <Field id="announcement-text" label="Full text" hint="Shown on tablets and computers, followed by the link. Up to 140 characters." error={form.errors.text}>
              {(p) => <TextInput {...p} name="text" value={value.text} maxLength={140} onChange={(e) => set({ text: e.target.value })} />}
            </Field>
            {readOnly ? null : <FactsMenu facts={facts} target="announcement-text" />}
          </div>

          <div className={styles.group}>
            <Field id="announcement-short" label="Short text for phones" optional hint="Shown on phones, where the whole line opens the link. Leave blank to use the full text. Up to 60 characters." error={form.errors.shortText}>
              {(p) => <TextInput {...p} name="shortText" value={value.shortText} maxLength={60} onChange={(e) => set({ shortText: e.target.value })} />}
            </Field>
            {readOnly ? null : <FactsMenu facts={facts} target="announcement-short" />}
          </div>

          <div className={styles.group}>
            <LinkField
              legend="Link"
              optional
              name="link"
              value={value.link}
              onChange={(link) => set({ link })}
              linkChoices={linkChoices}
              facts={facts}
              labelMax={32}
              labelHint="Shown after the full text, for example Find your size. Up to 32 characters. Leave both fields blank for no link."
              errors={{ label: form.errors['link.label'], href: form.errors['link.href'] }}
            />
            {isSitePath(value.link.href) || !value.link.href ? null : <p className={styles.note}>This link opens another website, a phone call or an email.</p>}
          </div>

          <div className={styles.group}>
            <div className={styles.days}>
              <Field id="announcement-from" label="First day" hint="Leave blank to show it now." error={form.errors.from} optional>
                {(p) => <TextInput {...p} name="from" type="date" value={value.from ?? ''} onChange={(e) => set({ from: e.target.value || null })} />}
              </Field>
              <Field id="announcement-until" label="Last day" hint="Leave blank to show it until you change it." error={form.errors.until} optional>
                {(p) => <TextInput {...p} name="until" type="date" value={value.until ?? ''} min={value.from ?? undefined} onChange={(e) => set({ until: e.target.value || null })} />}
              </Field>
            </div>
            <p className={styles.note}>The announcement appears at the start of the first day and is removed at the end of the last day, Indian time.</p>
          </div>

          <div className={styles.group}>
            <Switch
              checked={value.checkout}
              onChange={(checkout) => {
                set({ checkout })
                edited()
              }}
              label="Show at checkout"
              description="Checkout shows the text without the link, so that customers stay with their order."
              disabled={Boolean(readOnly)}
            />
          </div>
        </fieldset>

        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        <CopyNotes notes={notes} labelFor={(path) => LABELS[path] ?? path} />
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
                    if (result.value && result.version) doc.replace(result.value as AnnouncementSettings, result.version)
                  },
                }
          }
        />
      </div>
    </>
  )
}
