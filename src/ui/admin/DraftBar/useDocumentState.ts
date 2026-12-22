'use client'

import { useState } from 'react'

export interface DocumentState<T> {
  /** What the editor shows and will send. */
  value: T
  /** Replaces the value (marks it edited). */
  setValue: (next: T | ((current: T) => T)) => void
  /** The version the form holds: send it as `version` with every save. */
  version: number
  /** Call with a save's result: the form now holds that version, and what is on screen is what was saved. */
  saved: (result: { version: number }) => void
  /** Shows a value the server sent back (a restored version, VersionHistory's `onRestored`) at its version. */
  replace: (value: T, version: number) => void
  /** Something was changed since the editor opened or last saved. */
  edited: boolean
  /** The stored version what is on screen came from: the `key` of fields that keep their own value, so that a newer version replaces theirs as well. */
  loaded: number
  /** Marks it edited: the form's `onChange` while some of its fields keep their own value. */
  touch: () => void
}

/**
 * The value and version an editor holds, kept right while the page refreshes around it. After a save
 * the server sends the page again with the new version: the editor moves on to it at once (from the
 * save's result, so a second save straight away is not refused as a conflict with oneself) and keeps
 * what is on screen. A newer version arriving from the server for another reason replaces the value
 * when nothing has been typed; when something has, both the words typed and the version they were
 * typed on are kept, so saving them is refused as a conflict (with who saved and when) rather than
 * silently writing over the newer version.
 *
 *   const doc = useDocumentState(props.value, props.version)
 *   const form = useAdminForm(saveAction, { onSuccess: (result) => { doc.saved(result); toast({ message: result.message }) } })
 *   <input type="hidden" name="version" value={doc.version} />
 */
export function useDocumentState<T>(stored: T, storedVersion: number): DocumentState<T> {
  const [value, setRaw] = useState(stored)
  const [version, setVersion] = useState(storedVersion)
  const [edited, setEdited] = useState(false)
  const [loaded, setLoaded] = useState(storedVersion)
  if (storedVersion > version && !edited) {
    setVersion(storedVersion)
    setLoaded(storedVersion)
    setRaw(stored)
  }
  return {
    value,
    version,
    edited,
    loaded,
    touch: () => setEdited(true),
    setValue: (next) => {
      setEdited(true)
      setRaw(next)
    },
    saved: (result) => {
      setVersion((current) => Math.max(current, result.version))
      setEdited(false)
    },
    replace: (next, nextVersion) => {
      setRaw(next)
      setLoaded(nextVersion)
      setVersion((current) => Math.max(current, nextVersion))
      setEdited(false)
    },
  }
}
