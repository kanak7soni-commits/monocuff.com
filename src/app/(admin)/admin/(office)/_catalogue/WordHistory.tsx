import { putWordBackAction } from '@/app/actions/admin/site/word-history'
import { wordChanges } from '@/lib/site/word-history'
import { listActions } from '@/server/admin/audit'
import { historyIds, type WordOwner } from '@/server/admin/site/word-history'
import { ActionButton } from '@/ui/admin/ActionButton'
import { Timeline } from '@/ui/admin/Timeline'
import styles from './catalogue.module.css'

export interface WordHistoryProps {
  entity: WordOwner
  entityId: string
  /** Its names and words now, by field: one that already reads as an entry had it needs no Put back. */
  current: Readonly<Record<string, unknown>>
  canEdit: boolean
}

const quoted = (text: string | null) => (text ? `“${text}”` : 'blank')

/** The History of a category, a fabric or a collection: what changed, by whom, and each name and text from … to …, with Put back. */
export async function WordHistory({ entity, entityId, current, canEdit }: WordHistoryProps) {
  const history = await listActions({ entity, entityId: await historyIds(entity, entityId) }, { limit: 30 })
  return (
    <div className={styles.history}>
      <Timeline
        heading="History"
        entries={history.map((entry) => {
          const { words, others } = wordChanges(entry.detail)
          return {
            id: entry.id,
            at: entry.createdAt,
            title: entry.label,
            by: entry.staff.name,
            detail:
              words.length || others.length ? (
                <ul className={styles.changes}>
                  {words.map((word) => (
                    <li key={word.field} className={styles.change}>
                      <span>
                        {word.label}: from {quoted(word.from)} to {quoted(word.to)}
                      </span>
                      {/* A name is never blank, so there is nothing to put back before the first one. */}
                      {canEdit && (word.from ?? '') !== (current[word.field] ?? '') && (word.from || word.field !== 'name') ? (
                        <ActionButton label="Put back" hiddenText={` ${word.label.toLowerCase()} ${quoted(word.from)}`} pendingLabel="Putting it back" action={putWordBackAction} hidden={{ entity, entityId, entry: String(entry.id), field: word.field }} variant="text" />
                      ) : null}
                    </li>
                  ))}
                  {others.map((name) => (
                    <li key={name}>{name}</li>
                  ))}
                </ul>
              ) : undefined,
          }
        })}
        empty="No changes yet."
      />
    </div>
  )
}
