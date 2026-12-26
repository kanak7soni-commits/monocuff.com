'use client'

import { useReducer } from 'react'
import { changeEditor, openEditor, type EditorState } from '@/lib/site/editor-state'

export interface DocumentState<T> extends Omit<EditorState<T>, 'changes'> {
  /** Replaces the value (marks it edited). */
  setValue: (next: T | ((current: T) => T)) => void
  /**
   * Call with a save's result, in the `onSuccess` given to useAdminForm: the form now holds that
   * version, and what it was sent with is saved. Words typed since stay on the screen, still edited.
   * `apply` puts in what the save itself changed ("Last updated").
   */
  saved: (result: { version: number }, apply?: (value: T) => T) => void
  /** Call with the version that a step beside the form gave it without touching its words (Unpublish): saving them is then no conflict with oneself. */
  moved: (version: number) => void
  /** Shows a value the server sent back (a restored version, VersionHistory's `onRestored`) at its version. */
  replace: (value: T, version: number) => void
  /** Marks it edited: for a field that keeps its own value, or is sent beside the document. */
  touch: () => void
}

/**
 * The value and version an editor holds, kept right while the page refreshes around it. After a save
 * the server sends the page again with the new version: the editor moves on to it at once (from the
 * save's result, so a second save straight away is not refused as a conflict with oneself) and keeps
 * what is on screen, and what was typed while the save was on its way stays unsaved (`edited`, which
 * DraftBar and KeptWords go by). A newer version arriving from the server for another reason replaces
 * the value when nothing has been typed; when something has, both the words typed and the version they
 * were typed on are kept, so saving them is refused as a conflict (with who saved and when) rather than
 * silently writing over the newer version. `loaded` is the `key` of fields that keep their own value,
 * so that a newer version replaces theirs as well.
 *
 *   const doc = useDocumentState(props.value, props.version)
 *   const form = useAdminForm(saveAction, { onSuccess: (result) => { doc.saved(result); toast({ message: result.message }) } })
 *   <input type="hidden" name="version" value={doc.version} />
 *   <DraftBar version={doc.version} edited={doc.edited} … />
 */
export function useDocumentState<T>(stored: T, storedVersion: number): DocumentState<T> {
  const [state, change] = useReducer(changeEditor<T>, undefined, () => openEditor(stored, storedVersion))
  if (storedVersion > state.version && !state.edited) change({ type: 'replaced', value: stored, version: storedVersion })
  // `onSuccess` belongs to the render the form was sent from, so these are the value and the count of changes sent.
  const { changes: sentAt, ...held } = state
  return {
    ...held,
    setValue: (next) => change({ type: 'changed', next: typeof next === 'function' ? (next as (current: T) => T) : () => next }),
    touch: () => change({ type: 'changed' }),
    saved: (result, apply) => change({ type: 'saved', version: result.version, sent: held.value, sentAt, apply }),
    moved: (version) => change({ type: 'moved', version }),
    replace: (value, version) => change({ type: 'replaced', value, version }),
  }
}
