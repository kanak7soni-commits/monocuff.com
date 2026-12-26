'use client'

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { AdminResult } from '@/lib/admin-result'
import { istDateTimeValue } from '@/lib/site/shop-status'
import { Button } from '@/ui/Button'
import { Field } from '@/ui/Field'
import { TextInput } from '@/ui/TextInput'
import { unreadFields } from '@/ui/TextInput/unread'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { WhenReady } from '@/ui/admin/OfficeForm'
import { pinnedBar } from '@/ui/PinnedBar'
import { Icon } from '@/ui/Icon'
import { LeaveGuard } from './LeaveGuard'
import { closePreviewTab, openPreviewTab, showInPreviewTab } from './preview-tab'
import styles from './DraftBar.module.css'

export { ConflictNotice } from './ConflictNotice'
export { KeptWords } from './KeptWords'
export { LeaveGuard, markEdited, useUnsavedChanges } from './LeaveGuard'
export { showInPreviewTab } from './preview-tab'
export { useUnsavedOnScreen } from './unsaved'
export { useDocumentState, type DocumentState } from './useDocumentState'
export { useOpenAdded } from './useOpenAdded'

export type DraftIntent = 'draft' | 'publish' | 'schedule'

/** Which of the bar's buttons sent the form (`intent` in its data). */
export function intentOf(event: { nativeEvent: Event }): DraftIntent {
  const value = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value
  return value === 'publish' || value === 'schedule' ? value : 'draft'
}

type Action = (previous: AdminResult | null, form: FormData) => Promise<AdminResult>

/** What the bar says of publishing, for the documents of the shop's pages and for the words of its messages. */
const PUBLISHED = {
  shop: { publish: 'publish to update the shop', kept: 'The shop does not change.', schedule: 'The changes appear in the shop within a few minutes of this time.' },
  messages: { publish: 'publish them to use them in new messages', kept: 'The messages sent to customers do not change.', schedule: 'New messages use the changes within a few minutes of this time.' },
} as const

export interface DraftBarProps {
  /** The id of the editor's <form>: the bar's buttons submit it from outside (so Discard can be a dialog of its own). */
  form: string
  /** The version the editor holds (useDocumentState): Save and preview shows the draft once it changes. */
  version: number
  /** Something on the screen is unsaved (useDocumentState's `edited`), words typed while a save was on its way included. */
  edited: boolean
  /**
   * The state in words, worked out on the server (draftLine / changedLine in src/lib/site/versions.ts):
   * "Draft saved at 3:40 pm by Arjun Shah, not yet published."
   */
  state: string
  /** Keeps a draft (home pages, collections, pages, journal): Save draft, Preview, Publish, Discard changes. Otherwise one Save changes that publishes. */
  drafts: boolean
  /** A draft is waiting (Discard changes and Preview are offered). */
  hasDraft?: boolean
  /** The staff-only preview of the draft (opens in a new tab), see PreviewFrame; null for a page or story still to be added, which has one once it is saved. */
  previewHref?: string | null
  /** The editor keeps unsaved words in the browser (KeptWords), so leaving does not lose them. */
  kept?: boolean
  /** Pressed button's work is under way. */
  pending: boolean
  /** Which button was pressed last (`intent` in the form's data). */
  intent?: DraftIntent | null
  /** What still has to be filled in before it can be published: the list's id (ToFinish) and how many fields it names. */
  toFinish?: { id: string; count: number }
  /** Where the words are used: the pages of the shop, or its messages to customers. */
  updates?: keyof typeof PUBLISHED
  /**
   * Discards the draft: discardDocumentDraftAction with `hidden` ({ key, version }). `also` names what the
   * draft changes outside this editor, which goes with it ("Sender and closing words").
   */
  discard?: { action: Action; hidden: Record<string, string>; also?: string }
  /**
   * Publish on: the date and time (Indian time) a draft goes on the shop by itself, sent as
   * `publishAt` with intent=schedule. `at` is the time it is scheduled for now (ISO), `offered` one to
   * start from when none is ("2026-10-29T10:00": a story's own date still to come), which opens the field, `error` the server's problem
   * with it, and `cancel` takes it back (left out until something has been saved).
   */
  schedule?: { at: string | null; offered?: string; error?: string; cancel?: { action: Action; hidden: Record<string, string> } }
  /** A choice that goes with publishing ("Set Last updated to today"): a field of the form, sent by its `form` attribute. */
  option?: ReactNode
  /** Why this person cannot change it ("Only owners can change the store’s settings."); the buttons are then left out. */
  readOnly?: string | null
  /** "Publish" by default; "Save changes" for a document without drafts. */
  publishLabel?: string
}

/**
 * The bar at the foot of every Site and Settings editor, in view while the form scrolls: what state
 * the words are in ("Draft saved at 3:40 pm by Arjun Shah, not yet published." or "Unsaved
 * changes."), and the one primary action. With drafts: Save draft, Preview (the real shop page
 * with the draft, for staff only; Save and preview while something is unsaved), Publish, and Discard changes (asked first: the shop is unchanged
 * and the draft stays in the history). Publish on, beside Publish, opens the date and time for the
 * draft to go on the shop by itself; once it is scheduled the bar says when, and offers to change the
 * time or cancel it. Without drafts: Save changes, which publishes at once. Asks
 * before leaving the screen with changes not saved, by a link in the office or by the browser
 * (LeaveGuard).
 *
 * Its buttons submit the editor's form by id (`form`), and send `intent` = draft | publish | schedule. While
 * the work is under way the pressed button shows it and keeps focus (a disabled button would drop
 * focus to the top of the page); neither button sends the form again until it is done. Enter in a field of the
 * editor saves the draft, and in the time of Publish on it schedules.
 */
export function DraftBar({ form, version, edited, state, drafts, hasDraft = false, previewHref, kept, pending, intent, toFinish, updates = 'shop', discard, schedule, option, readOnly, publishLabel }: DraftBarProps) {
  const dirty = edited && !readOnly
  const panelId = useId()
  // Save and preview: the tab it opened shows the draft once it is saved, and closes if it is not.
  const before = useRef({ version, pending })
  useEffect(() => {
    if (version !== before.current.version) {
      if (previewHref) showInPreviewTab(previewHref)
    } else if (before.current.pending && !pending) closePreviewTab()
    before.current = { version, pending }
  }, [version, pending, previewHref])
  // Open while there is a problem with the time, or one is offered; its button opens and closes it until the next save.
  const [pressed, setPressed] = useState<{ version: number; open: boolean } | null>(null)
  const choosing = Boolean(schedule) && !readOnly && (pressed?.version === version ? pressed.open : Boolean(schedule?.error || (schedule?.offered && !schedule.at)))

  const saves = useRef<HTMLButtonElement>(null)
  const schedules = useRef<HTMLButtonElement>(null)
  /** Presses a button of the form, unless its work is under way. */
  const press = (button: HTMLButtonElement | null) => {
    if (!pending) button?.form?.requestSubmit(button)
  }
  // Sent by Save draft: the browser presses the first submit button of a form at Enter, and a field would open a tab.
  function saveAndPreview() {
    if (pending || !saves.current?.form) return
    // One held back by a date that is not finished saves nothing there would be to show.
    if (!unreadFields(saves.current.form).length) openPreviewTab()
    press(saves.current)
  }
  function atEnter(event: KeyboardEvent) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    press(schedules.current)
  }

  const line = dirty ? (drafts ? (schedule?.at ? 'Unsaved changes. The scheduled draft does not include them until you save.' : `Unsaved changes. Save them as a draft, or ${PUBLISHED[updates].publish}.`) : 'Unsaved changes. They appear in the shop as soon as you save.') : state

  return (
    <div ref={pinnedBar} className={styles.bar}>
      <p className={styles.state} aria-live="polite">
        {dirty ? <Icon name="info" size={16} className={styles.icon} /> : null}
        <span>
          {line}
          {toFinish?.count && !readOnly ? (
            <>
              {' '}
              <a href={`#${toFinish.id}`} className={styles.finish}>
                {toFinish.count === 1 ? '1 detail' : `${toFinish.count} details`} to finish before publishing
              </a>
            </>
          ) : null}
        </span>
      </p>
      <WhenReady>
        {option && !readOnly ? <div className={styles.option}>{option}</div> : null}
        {readOnly ? (
          <p className={styles.readOnly}>{readOnly}</p>
        ) : (
          <div className={styles.actions}>
            {schedule?.at && schedule.cancel && !dirty ? (
              <ConfirmDialog
                title="Cancel the schedule?"
                confirmLabel="Cancel schedule"
                pendingLabel="Cancelling schedule"
                cancelLabel="Keep schedule"
                trigger={{ label: 'Cancel schedule', variant: 'text' }}
                hidden={schedule.cancel.hidden}
                action={schedule.cancel.action}
              >
                <p>The changes are kept as a draft and will not be published until you publish them.</p>
              </ConfirmDialog>
            ) : null}
            {drafts && hasDraft && discard && !dirty ? (
              <ConfirmDialog
                title="Discard changes?"
                confirmLabel="Discard changes"
                pendingLabel="Discarding changes"
                cancelLabel="Cancel"
                trigger={{ label: 'Discard changes', variant: 'text' }}
                hidden={discard.hidden}
                action={discard.action}
              >
                <p>{PUBLISHED[updates].kept} {schedule?.at ? 'The draft will not be published, and stays in the version history.' : 'The draft stays in the version history and can be restored.'}</p>
                {discard.also ? <p>This also discards the changes to {discard.also}.</p> : null}
              </ConfirmDialog>
            ) : null}
            {drafts && previewHref && hasDraft && !dirty ? (
              <a href={previewHref} target="_blank" rel="noopener" className={styles.preview}>
                Preview
                <span className="visually-hidden"> the draft (opens in a new tab)</span>
              </a>
            ) : drafts && previewHref !== undefined && (dirty || previewHref === null) ? (
              <Button type="button" variant="text" onClick={saveAndPreview}>
                Save and preview
              </Button>
            ) : null}
            {drafts ? (
              <Button
                ref={saves}
                type={pending ? 'button' : 'submit'}
                form={form}
                name="intent"
                value="draft"
                variant="secondary"
                loading={pending && intent === 'draft'}
                loadingLabel="Saving draft"
              >
                Save draft
              </Button>
            ) : null}
            {schedule ? (
              <Button type="button" variant="secondary" aria-expanded={choosing} aria-controls={choosing ? panelId : undefined} onClick={() => setPressed({ version, open: !choosing })}>
                {schedule.at ? 'Change time' : 'Publish on'}
              </Button>
            ) : null}
            <Button
              type={pending ? 'button' : 'submit'}
              form={form}
              name="intent"
              value="publish"
              loading={pending && (intent === 'publish' || !drafts)}
              loadingLabel={drafts ? 'Publishing' : 'Saving'}
            >
              {publishLabel ?? (drafts ? (schedule?.at ? 'Publish now' : 'Publish') : 'Save changes')}
            </Button>
          </div>
        )}
        {choosing && schedule ? (
          <div className={styles.schedule} id={panelId}>
            <Field id={`${panelId}at`} label="Publish on" hint={`Indian time. ${PUBLISHED[updates].schedule}`} error={schedule.error}>
              {(p) => <TextInput {...p} key={schedule.at ?? schedule.offered} form={form} name="publishAt" type="datetime-local" onKeyDown={atEnter} defaultValue={schedule.at ? istDateTimeValue(schedule.at) : schedule.offered} />}
            </Field>
            <Button ref={schedules} type={pending ? 'button' : 'submit'} form={form} name="intent" value="schedule" variant="secondary" loading={pending && intent === 'schedule'} loadingLabel="Scheduling">
              Schedule
            </Button>
          </div>
        ) : null}
      </WhenReady>
      <LeaveGuard active={dirty} kept={kept} />
    </div>
  )
}
