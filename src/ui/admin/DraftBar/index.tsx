'use client'

import type { AdminResult } from '@/lib/admin-result'
import { Button } from '@/ui/Button'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { Icon } from '@/ui/Icon'
import { LeaveGuard, useUnsavedChanges } from './LeaveGuard'
import styles from './DraftBar.module.css'

export { ConflictNotice } from './ConflictNotice'
export { LeaveGuard, useUnsavedChanges } from './LeaveGuard'
export { useDocumentState, type DocumentState } from './useDocumentState'

export type DraftIntent = 'draft' | 'publish'

export interface DraftBarProps {
  /** The id of the editor's <form>: the bar's buttons submit it from outside (so Discard can be a dialog of its own). */
  form: string
  /** The version the form was opened at: a change of it (after a save) means everything typed is saved. */
  version: number
  /**
   * The state in words, worked out on the server (draftLine / changedLine in src/lib/site/versions.ts):
   * "Draft saved at 3:40 pm by Arjun Shah, not yet on the shop."
   */
  state: string
  /** Keeps a draft (home pages, collections, pages, journal): Save draft, Preview, Publish, Discard draft. Otherwise one Save that publishes. */
  drafts: boolean
  /** A draft is waiting (Discard draft and Preview are offered). */
  hasDraft?: boolean
  /** The staff-only preview of the draft (opens in a new tab), see PreviewFrame. */
  previewHref?: string
  /** Pressed button's work is under way. */
  pending: boolean
  /** Which button was pressed last (`intent` in the form's data). */
  intent?: DraftIntent | null
  /** Discards the draft: discardDocumentDraftAction with `hidden` ({ key, version }). */
  discard?: { action: (previous: AdminResult | null, form: FormData) => Promise<AdminResult>; hidden: Record<string, string> }
  /** Why this person cannot change it ("Only owners can change the store’s settings."); the buttons are then left out. */
  readOnly?: string | null
  /** "Publish" by default; "Save" for a document without drafts. */
  publishLabel?: string
}

/**
 * The bar at the foot of every Site and Settings editor, in view while the form scrolls: what state
 * the words are in ("Draft saved at 3:40 pm by Arjun Shah, not yet on the shop." or "Changes not
 * saved yet."), and the one primary action. With drafts: Save draft, Preview (the real shop page
 * with the draft, for staff only), Publish, and Discard draft (asked first: the shop is unchanged
 * and the draft stays in the history). Without: Save, which puts it on the shop at once. Asks
 * before leaving the screen with changes not saved, by a link in the office or by the browser
 * (LeaveGuard).
 *
 * Its buttons submit the editor's form by id (`form`), and send `intent` = draft | publish. While
 * the work is under way the pressed button shows it and keeps focus (a disabled button would drop
 * focus to the top of the page); neither button sends the form again until it is done.
 */
export function DraftBar({ form, version, state, drafts, hasDraft = false, previewHref, pending, intent, discard, readOnly, publishLabel }: DraftBarProps) {
  const dirty = useUnsavedChanges(form, version)

  const line = dirty && !readOnly ? (drafts ? 'Changes not saved yet. Save a draft to keep them, or publish to put them on the shop.' : 'Changes not saved yet. Saving puts them on the shop at once.') : state

  return (
    <div className={styles.bar}>
      <p className={styles.state} aria-live="polite">
        {dirty && !readOnly ? <Icon name="info" size={16} className={styles.icon} /> : null}
        <span>{line}</span>
      </p>
      {readOnly ? (
        <p className={styles.readOnly}>{readOnly}</p>
      ) : (
        <div className={styles.actions}>
          {drafts && hasDraft && discard && !dirty ? (
            <ConfirmDialog
              title="Discard the draft?"
              confirmLabel="Discard draft"
              pendingLabel="Discarding the draft"
              cancelLabel="Keep the draft"
              trigger={{ label: 'Discard draft', variant: 'text' }}
              hidden={discard.hidden}
              action={discard.action}
            >
              <p>The shop keeps showing what it shows now. The draft stays in the history below, so it can be restored later.</p>
            </ConfirmDialog>
          ) : null}
          {drafts && previewHref && hasDraft && !dirty ? (
            <a href={previewHref} target="_blank" rel="noopener" className={styles.preview}>
              Preview
              <span className="visually-hidden"> the draft (opens in a new tab)</span>
            </a>
          ) : null}
          {drafts ? (
            <Button
              type={pending ? 'button' : 'submit'}
              form={form}
              name="intent"
              value="draft"
              variant="secondary"
              loading={pending && intent === 'draft'}
              loadingLabel="Saving the draft"
            >
              Save draft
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
            {publishLabel ?? (drafts ? 'Publish' : 'Save')}
          </Button>
        </div>
      )}
      <LeaveGuard active={dirty && !readOnly} />
    </div>
  )
}
