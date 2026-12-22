'use client'

import { useMemo, type FormEvent } from 'react'
import { restoreDocumentAction } from '@/app/actions/admin/site/documents'
import { saveAnnouncementAction } from '@/app/actions/admin/site/announcement'
import { isSitePath } from '@/content/text'
import { announcementPlan, type AnnouncementPart } from '@/lib/site/announcement'
import { checkCopy } from '@/lib/site/copy-checks'
import { announcementFields } from '@/lib/site/copy-fields'
import { resolveFacts, type FactOption, type FactValues } from '@/lib/site/facts'
import type { AnnouncementSettings, AnnouncementWords } from '@/lib/site/settings'
import type { HistoryRow } from '@/lib/site/versions'
import { withoutWhatsapp } from '@/lib/site/whatsapp'
import type { LinkChoice } from '@/lib/site/links'
import type { SiteResult } from '@/server/admin/site/engine'
import { FormAlert, useAdminForm } from '@/ui/admin/AdminForm'
import { AdminSection } from '@/ui/admin/AdminSection'
import { CopyNotes } from '@/ui/admin/CopyNotes'
import { ConflictNotice, DraftBar, useDocumentState } from '@/ui/admin/DraftBar'
import { FactsMenu } from '@/ui/admin/FactsMenu'
import { LinkField } from '@/ui/admin/LinkField'
import { OfficeForm } from '@/ui/admin/OfficeForm'
import { VersionHistory } from '@/ui/admin/VersionHistory'
import { Field } from '@/ui/Field'
import { Switch } from '@/ui/Switch'
import { TextInput } from '@/ui/TextInput'
import { toast } from '@/ui/Toast'
import styles from './announcement.module.css'

const FORM = 'announcement-form'
const KEY = 'settings.announcement'

const WORD_LABELS: Record<string, string> = {
  text: 'Full text',
  shortText: 'Short text for phones',
  'link.label': 'Link text',
  'link.href': 'Link address',
}
/** What the house-style notes call a field ("Usual announcement: full text"). */
function fieldLabel(path: string): string {
  const days = path.startsWith('days.')
  const label = WORD_LABELS[days ? path.slice('days.'.length) : path] ?? path
  return `${days ? 'For certain days' : 'Usual announcement'}: ${label.charAt(0).toLowerCase()}${label.slice(1)}`
}

export interface AnnouncementEditorProps {
  value: AnnouncementSettings
  /** The version the editor was opened at. */
  version: number
  /** The state line for the DraftBar, worked out on the server. */
  state: string
  facts: readonly FactOption[]
  linkChoices: readonly LinkChoice[]
  /** When the page was read, for which of the two announcements is due today. */
  now: string
  history: readonly HistoryRow[]
  /** Why this person cannot change it (assistants), or null. */
  readOnly: string | null
}

/**
 * The announcement's form (Site, Announcement), in two parts: the usual announcement and the one for
 * certain days, which takes its place from its first day to the end of its last. Each has a switch,
 * the long line with its optional link (768 px and wider) and the short line for phones; checkout
 * shows either or neither. With facts, a preview of the bar as it is today and as it is next, the
 * house-style notes as staff type, Save (on the shop at once), the conflict refusal and the
 * versions with Restore. Sent as named fields to saveAnnouncementAction with the version it was
 * opened at.
 */
export function AnnouncementEditor({ value: stored, version, state, facts, linkChoices, now, history, readOnly }: AnnouncementEditorProps) {
  // The value and the version held, kept right while the page refreshes after a save or a restore.
  const doc = useDocumentState(stored, version)
  const { value, setValue } = doc
  const form = useAdminForm<SiteResult>(saveAnnouncementAction, {
    onSuccess: (result) => {
      doc.saved(result)
      if (result.message) toast({ message: result.message })
    },
  })
  const failed = form.result && !form.result.ok ? form.result : null
  const values = useMemo(() => Object.fromEntries(facts.map((f) => [f.name, f.value])) as FactValues, [facts])
  const notes = useMemo(() => checkCopy(announcementFields(value), { facts: values }).notes, [value, values])
  const set = (next: Partial<AnnouncementSettings>) => setValue((current) => ({ ...current, ...next }))
  const setDays = (next: Partial<AnnouncementSettings['days']>) => setValue((current) => ({ ...current, days: { ...current.days, ...next } }))
  const { days } = value
  const fields = { facts, linkChoices, errors: form.errors, readOnly: Boolean(readOnly) }

  return (
    <>
      <Preview value={value} facts={facts} values={values} now={now} />

      <OfficeForm id={FORM} onSubmit={(event: FormEvent<HTMLFormElement>) => form.onSubmit(event)} noValidate className={styles.form}>
        <input type="hidden" name="version" value={doc.version} />
        <input type="hidden" name="on" value={value.on ? 'on' : ''} />
        <input type="hidden" name="days.on" value={days.on ? 'on' : ''} />
        <input type="hidden" name="checkout" value={value.checkout ? 'on' : ''} />
        <fieldset disabled={Boolean(readOnly)} className={styles.fields}>
          <legend className="visually-hidden">Announcement</legend>
          <AdminSection id="announcement-usual" title="Usual announcement" description="Shown every day, unless an announcement for certain days takes its place.">
            <Switch
              checked={value.on}
              onChange={(on) => set({ on })}
              label="Show the usual announcement"
              description="Appears at the top of the shop’s pages. The text is kept while it is hidden."
              disabled={Boolean(readOnly)}
            />
            <div className={styles.part}>
              <WordsFields part="usual" words={value} onChange={set} {...fields} />
            </div>
          </AdminSection>

          <AdminSection id="announcement-certain-days" title="For certain days" description="For a sale, a festival or a change in delivery. It takes the place of the usual announcement on its days, and the usual one then returns by itself.">
            <Switch
              checked={days.on}
              onChange={(on) => setDays({ on })}
              label="Show an announcement for certain days"
              description="Shown on its days even when the usual announcement is hidden."
              disabled={Boolean(readOnly)}
            />
            {/* Kept in the form while the switch is off, so that the text is kept too. */}
            <div className={styles.part} hidden={!days.on}>
              <WordsFields part="days" words={days} onChange={setDays} {...fields} />
              <div className={styles.group}>
                <div className={styles.days}>
                  <Field id="announcement-from" label="First day" hint="Leave blank to show it from now." error={form.errors['days.from']} optional>
                    {(p) => <TextInput {...p} name="days.from" type="date" value={days.from ?? ''} onChange={(e) => setDays({ from: e.target.value || null })} />}
                  </Field>
                  <Field id="announcement-until" label="Last day" hint="Shown until the end of this day, Indian time." error={form.errors['days.until']}>
                    {(p) => <TextInput {...p} name="days.until" type="date" value={days.until ?? ''} min={days.from ?? undefined} onChange={(e) => setDays({ until: e.target.value || null })} />}
                  </Field>
                </div>
              </div>
            </div>
          </AdminSection>

          <AdminSection id="announcement-checkout" title="Checkout">
            <Switch
              checked={value.checkout}
              onChange={(checkout) => set({ checkout })}
              label="Show at checkout"
              description="Checkout shows the text of either announcement without its link, so that customers stay with their order."
              disabled={Boolean(readOnly)}
            />
          </AdminSection>
        </fieldset>

        {failed?.conflict ? <ConflictNotice message={failed.message} /> : <FormAlert form={form} summary />}
        <CopyNotes notes={notes} labelFor={fieldLabel} />
      </OfficeForm>

      <DraftBar form={FORM} version={doc.version} edited={doc.edited} state={state} drafts={false} pending={form.pending} readOnly={readOnly} />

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

interface WordsFieldsProps {
  part: AnnouncementPart
  words: AnnouncementWords
  onChange: (next: Partial<AnnouncementWords>) => void
  facts: readonly FactOption[]
  linkChoices: readonly LinkChoice[]
  errors: Record<string, string>
  readOnly: boolean
}

/** The text, the short text for phones and the link of one of the two announcements. */
function WordsFields({ part, words, onChange, facts, linkChoices, errors, readOnly }: WordsFieldsProps) {
  const at = part === 'days' ? 'days.' : ''
  const id = part === 'days' ? 'announcement-days' : 'announcement'
  return (
    <>
      <div className={styles.group}>
        <Field id={`${id}-text`} label="Full text" hint="Shown on tablets and computers, followed by the link. Up to 140 characters." error={errors[`${at}text`]}>
          {(p) => <TextInput {...p} name={`${at}text`} value={words.text} maxLength={140} onChange={(e) => onChange({ text: e.target.value })} />}
        </Field>
        {readOnly ? null : <FactsMenu facts={facts} target={`${id}-text`} />}
      </div>

      <div className={styles.group}>
        <Field id={`${id}-short`} label="Short text for phones" optional hint="Shown on phones, where the whole line opens the link. Leave blank to use the full text. Up to 60 characters." error={errors[`${at}shortText`]}>
          {(p) => <TextInput {...p} name={`${at}shortText`} value={words.shortText} maxLength={60} onChange={(e) => onChange({ shortText: e.target.value })} />}
        </Field>
        {readOnly ? null : <FactsMenu facts={facts} target={`${id}-short`} />}
      </div>

      <div className={styles.group}>
        <input type="hidden" name={`${at}link`} value={words.link.href} />
        <LinkField
          legend="Link"
          optional
          name={`${at}link`}
          value={words.link}
          onChange={(link) => onChange({ link })}
          linkChoices={linkChoices}
          facts={facts}
          labelMax={32}
          labelHint="Shown after the full text, for example Find your size. Up to 32 characters. Leave both fields blank for no link."
          errors={{ label: errors[`${at}link.label`], href: errors[`${at}link.href`] }}
        />
        {isSitePath(words.link.href) || !words.link.href ? null : <p className={styles.note}>This link opens another website, a phone call or an email.</p>}
      </div>
    </>
  )
}

/** The bar as the shop shows it today, and in one line what comes next, with the bar as it is then. */
function Preview({ value, facts, values, now }: { value: AnnouncementSettings; facts: readonly FactOption[]; values: FactValues; now: string }) {
  // Facts filled in, and WhatsApp left out while the shop does not offer it.
  const words = resolveFacts(value, values)
  const shown = facts.some((f) => f.name === 'whatsappHref' && !f.offered) ? withoutWhatsapp(words, values.phoneHref) : words
  const { today, line, next } = announcementPlan(shown, new Date(now))
  return (
    <section className={styles.preview} aria-labelledby="announcement-preview">
      <h2 id="announcement-preview" className={styles.previewTitle}>
        Preview
      </h2>
      {today ? (
        <>
          <p className={styles.moment}>Today</p>
          <Bars words={today === 'days' ? shown.days : shown} />
        </>
      ) : (
        <p className={styles.off}>{noBarLine(value, shown, line)}</p>
      )}
      {value.days.on && value.days.text && !shown.days.text ? <p className={styles.off}>The announcement for certain days is about WhatsApp, which the shop does not currently offer, so it is not shown.</p> : null}
      {line ? <p className={styles.moment}>{line}</p> : null}
      {next ? <Bars words={next === 'days' ? shown.days : shown} /> : null}
    </section>
  )
}

/** Why there is no bar today. */
function noBarLine(value: AnnouncementSettings, shown: AnnouncementSettings, line: string | null): string {
  if ((value.on && !value.text) || (value.days.on && !value.days.text)) return 'Enter the full text to see the announcement here.'
  if (value.on && !shown.text) return 'This announcement is about WhatsApp, which the shop does not currently offer. No bar appears above the header.'
  return line ? 'No bar appears above the header today.' : 'The announcement is hidden. No bar appears above the header.'
}

/** One announcement as the shop draws it on wide screens and on phones. */
function Bars({ words: { text, shortText, link } }: { words: AnnouncementWords }) {
  const label = link.href ? link.label : ''
  return (
    <div className={styles.previewGrid}>
      <figure className={styles.previewFigure}>
        <figcaption className={styles.previewCaption}>Tablets and computers</figcaption>
        <p className={styles.barLong}>
          <span>{text}</span>
          {label ? <span className={styles.barLink}>{label}</span> : null}
        </p>
      </figure>
      <figure className={styles.previewFigure}>
        <figcaption className={styles.previewCaption}>Phones</figcaption>
        <p className={styles.barShort}>
          <span className={label ? styles.barShortLink : undefined}>{shortText || text}</span>
        </p>
      </figure>
    </div>
  )
}
