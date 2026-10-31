import type { CopyIssue } from '@/lib/site/copy-checks'
import { Notice } from '@/ui/Notice'
import styles from './CopyNotes.module.css'

export interface CopyNotesProps {
  /** House-style notes (checkCopy(...).notes, or a save's `notes`): kept or changed as the editor sees fit. */
  notes: readonly CopyIssue[]
  /**
   * Problems that stop saving, when they are not shown beside a field of their own (a list's rows
   * out of sight, say). Problems shown beside their fields need not be repeated here.
   */
  problems?: readonly CopyIssue[]
  /** What each field is called ("Long line", "Link's address"), by its path; the path's last part otherwise. */
  labelFor?: (path: string) => string
  className?: string
}

const fallbackLabel = (path: string) => {
  const last = path.split('.').filter((part) => !/^\d+$/.test(part)).at(-1) ?? path
  return last.charAt(0).toUpperCase() + last.slice(1).replace(/([A-Z])/g, ' $1').toLowerCase()
}

/**
 * What the checks found in the words (CONTENT.md, Checks before saving): problems that stop saving,
 * in madder and announced, and house-style notes (DESIGN.md §13: exclamation marks, [brackets],
 * words joined with a dot, words that describe the screen, the glossary, spelling) that the editor
 * may keep. Each says which field it is about. Nothing is shown when there is nothing to say.
 */
export function CopyNotes({ notes, problems = [], labelFor = fallbackLabel, className }: CopyNotesProps) {
  if (!notes.length && !problems.length) return null
  return (
    <div className={[styles.notes, className].filter(Boolean).join(' ')}>
      {problems.length ? (
        <Notice tone="error" title={problems.length === 1 ? 'One thing to change before saving.' : `${problems.length} things to change before saving.`}>
          <ul className={styles.list}>
            {problems.map((p, i) => (
              <li key={`${p.path}-${i}`}>
                <span className={styles.where}>{labelFor(p.path)}:</span> {p.message}
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}
      {notes.length ? (
        <div aria-live="polite">
          <Notice tone="info" title={notes.length === 1 ? 'A note on the house style.' : `${notes.length} notes on the house style.`}>
            <p className={styles.lead}>These do not stop saving. Change the words if the note is right, or keep them as they are.</p>
            <ul className={styles.list}>
              {notes.map((n, i) => (
                <li key={`${n.path}-${i}`}>
                  <span className={styles.where}>{labelFor(n.path)}:</span> {n.message}
                </li>
              ))}
            </ul>
          </Notice>
        </div>
      ) : null}
    </div>
  )
}
