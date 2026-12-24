'use client'

import { useId, useState } from 'react'
import { olderVersionsAction } from '@/app/actions/admin/site/versions'
import type { AdminResult } from '@/lib/admin-result'
import { HISTORY_PAGE, type HistoryRow } from '@/lib/site/versions'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { useUnsavedOnScreen } from '@/ui/admin/DraftBar'
import { noAnswer } from '@/ui/admin/no-answer'
import { Button } from '@/ui/Button'
import { toast } from '@/ui/Toast'
import { useSending } from '@/ui/useSending'
import { RestoreChanges } from './RestoreChanges'
import styles from './VersionHistory.module.css'

export interface VersionHistoryProps {
  /** Newest first (historyRows() in src/lib/site/versions.ts, worked out on the server). */
  versions: readonly HistoryRow[]
  /** Whose versions they are, to read the older ones: a document's key, a page's or a story's id. */
  of: { kind: 'document' | 'page' | 'story'; ref: string }
  /** The staff-only preview of it, which shows a version with `?version=` ("/admin/preview/pages/3"): View on each row. */
  viewHref?: string
  /**
   * Restores a version: restoreDocumentAction with `hidden` ({ key, version }); each row adds
   * `revision`. Leave it out for someone who cannot change this (the list is still shown).
   */
  restore?: {
    action: (previous: AdminResult | null, form: FormData) => Promise<AdminResult>
    hidden: Record<string, string>
    /**
     * After a restore, with the result (restoreDocumentAction's carries `value` and `version`): show
     * the restored words in the editor (useDocumentState's `replace`). The result's message is shown
     * as a toast either way.
     */
    onRestored?: (result: Extract<AdminResult, { ok: true }> & { value?: unknown; version?: number }) => void
  }
  /** What restoring does here, in a sentence: "The restored version is published immediately." or "The restored version is saved as a draft." */
  outcome: string
  /** The heading ("Version history"). */
  title?: string
  /** How many are shown before "Show all versions" (10). */
  initial?: number
}

/**
 * Every version saved of a document, page or story, newest first: which version, published or a
 * draft, when and by whom, and which holds the words in the shop now and the draft waiting. View
 * opens the page as that version had it. Restore brings an older one back as a new version, after asking, and lists what will change in the settings (nothing
 * is lost: the version it replaces stays in the list). Long histories show the latest ten first, then the
 * rest of those read, then older ones as they are asked for.
 */
export function VersionHistory({ versions, of, viewHref, restore, outcome, title = 'Version history', initial = 10 }: VersionHistoryProps) {
  const [all, setAll] = useState(false)
  const unsaved = useUnsavedOnScreen()
  // Made for this list: the office keeps the editor it left mounted but hidden, so a fixed id would be on the page twice.
  const titleId = useId()
  // The older versions asked for, kept while the page refreshes the latest ones above them.
  const [older, setOlder] = useState<{ rows: HistoryRow[]; done: boolean }>({ rows: [], done: false })
  const [loading, startLoading] = useSending()
  const rows = [...versions, ...older.rows.filter((row) => !versions.some((v) => v.id === row.id))]
  const more = !older.done && versions.length >= HISTORY_PAGE
  const shown = all ? rows : rows.slice(0, initial)

  function showOlder() {
    startLoading(async () => {
      const result = await olderVersionsAction(of.kind, of.ref, rows.at(-1)!.id).catch((error: unknown) =>
        noAnswer(error, 'The older versions could not be loaded. Please check your connection and try again.'),
      )
      if (!result.ok) toast({ message: result.message })
      else setOlder((current) => ({ rows: [...current.rows, ...result.rows], done: result.rows.length < HISTORY_PAGE }))
    })
  }
  return (
    <section className={styles.history} aria-labelledby={titleId}>
      <h2 id={titleId} className={styles.title}>
        {title}
      </h2>
      <p className={styles.intro}>Every saved version is kept. {restore ? `You can restore any of them. ${outcome}` : null}</p>
      {versions.length === 0 ? <p className={styles.intro}>No versions saved yet.</p> : null}
      <ol className={styles.list}>
        {shown.map((row) => (
          <li key={row.id} className={styles.row}>
            <div className={styles.what}>
              <span className={styles.version}>
                Version <span className="num">{row.version}</span>
              </span>
              <span className={styles.label}>{row.label}</span>
              {row.mark ? <span className={styles.current}>{row.mark}</span> : null}
            </div>
            <p className={styles.meta}>
              {row.when}, {row.by}
            </p>
            <div className={styles.restore}>
              {viewHref ? (
                <a href={`${viewHref}${viewHref.includes('?') ? '&' : '?'}version=${row.id}`} target="_blank" rel="noopener" className={styles.view}>
                  View<span className="visually-hidden"> version {row.version} (opens in a new tab)</span>
                </a>
              ) : null}
              {restore && !row.current ? (
                <ConfirmDialog
                  title={`Restore version ${row.version}?`}
                  confirmLabel={`Restore version ${row.version}`}
                  pendingLabel="Restoring"
                  cancelLabel="Cancel"
                  trigger={{ label: 'Restore', variant: 'text', hiddenText: ` version ${row.version}` }}
                  hidden={{ ...restore.hidden, revision: String(row.id) }}
                  action={restore.action}
                  onDone={(result) => {
                    if (result.message) toast({ message: result.message })
                    restore.onRestored?.(result)
                  }}
                >
                  <p>
                    {row.sentence}, will be restored as a new version. {outcome} The current version stays in the history.
                  </p>
                  {unsaved ? <p>Your unsaved changes on this screen will be lost.</p> : null}
                  {of.ref.startsWith('settings.') || of.ref === 'size-charts' || of.ref === 'messages' ? <RestoreChanges documentKey={of.ref} revision={row.id} /> : null}
                </ConfirmDialog>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
      {rows.length > initial ? (
        <div className={styles.more}>
          {all && more ? (
            <Button type="button" variant="text" onClick={showOlder} loading={loading} loadingLabel="Loading older versions">
              Show older versions
            </Button>
          ) : null}
          <Button type="button" variant="text" onClick={() => setAll((v) => !v)} aria-expanded={all}>
            {all ? 'Show latest versions only' : more ? `Show the latest ${rows.length} versions` : `Show all ${rows.length} versions`}
          </Button>
        </div>
      ) : null}
    </section>
  )
}
