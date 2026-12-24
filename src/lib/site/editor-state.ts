/**
 * What an editor in the office holds while staff type and saves come back: the value on its screen,
 * the version it came from, and whether anything on it is unsaved. Pure: the hook
 * (`useDocumentState` in src/ui/admin/DraftBar) keeps it in React.
 */

export interface EditorState<T> {
  /** What the editor shows and will send. */
  value: T
  /** The version it holds, sent with every save. */
  version: number
  /** The stored version what is on screen came from. */
  loaded: number
  /** Something was changed since the editor opened or last saved. */
  edited: boolean
  /** The changes made so far. A save notes the count as it is sent: any made since are not in it. */
  changes: number
}

export type EditorChange<T> =
  /** Something was changed on the screen; without `next`, in a field that keeps its own value. */
  | { type: 'changed'; next?: (value: T) => T }
  /**
   * A save came back: `sentAt` is `changes` as it was when the form was sent. What was changed while
   * it was on its way is not saved: it stays on the screen, unsaved, on the new version. `apply` puts
   * in what the save itself changed ("Last updated").
   */
  | { type: 'saved'; version: number; sentAt: number; apply?: (value: T) => T }
  /** Another step on the same screen gave it a version and left its words alone (Unpublish): what is typed can still be saved. */
  | { type: 'moved'; version: number }
  /** Another stored value takes the place of what is on screen: a restored version, or a newer one that reached the page. */
  | { type: 'replaced'; value: T; version: number }

export function openEditor<T>(value: T, version: number): EditorState<T> {
  return { value, version, loaded: version, edited: false, changes: 0 }
}

export function changeEditor<T>(state: EditorState<T>, change: EditorChange<T>): EditorState<T> {
  switch (change.type) {
    case 'changed':
      return { ...state, value: change.next ? change.next(state.value) : state.value, edited: true, changes: state.changes + 1 }
    case 'saved':
      return {
        ...state,
        value: change.apply ? change.apply(state.value) : state.value,
        version: Math.max(state.version, change.version),
        edited: state.changes !== change.sentAt,
      }
    case 'moved':
      return { ...state, version: Math.max(state.version, change.version) }
    case 'replaced':
      return { ...state, value: change.value, version: Math.max(state.version, change.version), loaded: change.version, edited: false }
  }
}
