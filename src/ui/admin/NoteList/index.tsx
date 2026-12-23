import type { ReactNode } from 'react'
import { formatStamp } from '@/lib/admin-format'
import styles from './NoteList.module.css'

export interface OfficeNote {
  id: number
  body: string
  createdAt: Date
  staffName: string
}

/** Internal notes, newest first: on an order, a return, a customer or a complaint. `actions` is what can be done with a note, under its writer. */
export function NoteList<Note extends OfficeNote>({ notes, now, empty, actions }: { notes: readonly Note[]; now: Date; empty?: string; actions?: (note: Note) => ReactNode }) {
  if (!notes.length) return empty ? <p className={styles.by}>{empty}</p> : null
  return (
    <ul className={styles.notes}>
      {notes.map((note) => (
        <li key={note.id} className={styles.note}>
          <p className={styles.body}>{note.body}</p>
          <p className={styles.by}>
            {note.staffName}, {formatStamp(note.createdAt, now)}
          </p>
          {actions?.(note)}
        </li>
      ))}
    </ul>
  )
}
