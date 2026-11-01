'use client'

import { useId, useState } from 'react'
import type { AdminResult } from '@/lib/admin-result'
import type { HistoryRow } from '@/lib/site/versions'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { Button } from '@/ui/Button'
import { toast } from '@/ui/Toast'
import styles from './VersionHistory.module.css'

export interface VersionHistoryProps {
  /** Newest first (historyRows() in src/lib/site/versions.ts, worked out on the server). */
  versions: readonly HistoryRow[]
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
  /** What restoring does here, in a sentence: "It goes on the shop at once." or "It becomes the draft, to check and publish." */
  outcome: string
  /** The heading ("Versions"). */
  title?: string
  /** How many are shown before "Show all versions" (10). */
  initial?: number
}

/**
 * Every version saved of a document, page or story, newest first: which version, published or a
 * draft, when and by whom. Restore brings an older one back as a new version, after asking (nothing
 * is lost: the version it replaces stays in the list). Long histories show the latest ten first.
 */
export function VersionHistory({ versions, restore, outcome, title = 'Versions', initial = 10 }: VersionHistoryProps) {
  const [all, setAll] = useState(false)
  // Made for this list: the office keeps the editor it left mounted but hidden, so a fixed id would be on the page twice.
  const titleId = useId()
  const shown = all ? versions : versions.slice(0, initial)
  return (
    <section className={styles.history} aria-labelledby={titleId}>
      <h2 id={titleId} className={styles.title}>
        {title}
      </h2>
      <p className={styles.intro}>Every saved version is kept. {restore ? `Restoring one keeps the version it replaces too. ${outcome}` : null}</p>
      {versions.length === 0 ? <p className={styles.intro}>No versions saved yet.</p> : null}
      <ol className={styles.list}>
        {shown.map((row) => (
          <li key={row.id} className={styles.row}>
            <div className={styles.what}>
              <span className={styles.version}>
                Version <span className="num">{row.version}</span>
              </span>
              <span className={styles.label}>{row.label}</span>
              {row.current ? <span className={styles.current}>Open now</span> : null}
            </div>
            <p className={styles.meta}>
              {row.when}, {row.by}
            </p>
            {restore && !row.current ? (
              <div className={styles.restore}>
                <ConfirmDialog
                  title={`Restore version ${row.version}?`}
                  confirmLabel={`Restore version ${row.version}`}
                  pendingLabel="Restoring"
                  cancelLabel="Keep what is there"
                  trigger={{ label: 'Restore', variant: 'text' }}
                  hidden={{ ...restore.hidden, revision: String(row.id) }}
                  action={restore.action}
                  onDone={(result) => {
                    if (result.message) toast({ message: result.message })
                    restore.onRestored?.(result)
                  }}
                >
                  <p>
                    Version {row.version} ({row.label.toLowerCase()}, {row.when}, {row.by}) comes back as a new version. {outcome} What is there now stays in the list.
                  </p>
                </ConfirmDialog>
              </div>
            ) : null}
          </li>
        ))}
      </ol>
      {versions.length > initial ? (
        <Button type="button" variant="text" onClick={() => setAll((v) => !v)} aria-expanded={all}>
          {all ? 'Show the latest versions only' : `Show all ${versions.length} versions`}
        </Button>
      ) : null}
    </section>
  )
}
