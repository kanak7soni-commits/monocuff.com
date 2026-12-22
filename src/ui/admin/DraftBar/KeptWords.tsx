'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { differs, keptEntry, keptKey, readKept } from '@/lib/site/kept-words'
import { whenPhrase } from '@/lib/site/versions'
import { Button } from '@/ui/Button'
import { Notice } from '@/ui/Notice'
import styles from './DraftBar.module.css'
import { markEdited } from './LeaveGuard'
import type { DocumentState } from './useDocumentState'

export interface KeptWordsProps<T> {
  /** What is being written ("page-12", "home.men"): each has its own words. */
  id: string
  /** The id of the editor's <form>, told when the words come back so its bar says they are unsaved. */
  form: string
  doc: Pick<DocumentState<T>, 'value' | 'version' | 'edited' | 'setValue'>
}

/** Storage can be full, or off in a private window: the editor then works as it does without it. */
function store(key: string, entry: string | null) {
  try {
    if (entry === null) localStorage.removeItem(key)
    else localStorage.setItem(key, entry)
  } catch {}
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

const NEVER = () => () => {}

/**
 * Keeps an editor's unsaved words in this browser as they are typed, and offers them back when it is
 * next opened: after the browser's Back button, a closed tab or a computer that stopped. Saved
 * words, and words discarded here, are forgotten. While words are on offer nothing is written over
 * them, whatever is typed. Put it above the editor's form, for those who can change it.
 */
export function KeptWords<T>({ id, form, doc }: KeptWordsProps<T>) {
  const key = keptKey(id)
  const entry = useSyncExternalStore(NEVER, () => read(key), () => null)
  // Once the offer is answered, or typing begins with none, the entry is this visit's own.
  const [own, setOwn] = useState(false)
  const found = own ? null : readKept<T>(entry)
  const [held, setHeld] = useState<ReturnType<typeof readKept<T>>>(null)
  const offer = own ? null : (held ?? (found && differs(found, doc.value) ? found : null))
  if (!own && offer && !held) setHeld(offer)
  if (!own && !offer && doc.edited) setOwn(true)

  const { value, version, edited } = doc
  useEffect(() => {
    if (!own || !edited) return
    const write = () => store(key, keptEntry(value, version))
    // A moment after the last key, and at once when the tab closes or the screen is left.
    let done = false
    const timer = setTimeout(() => {
      done = true
      write()
    }, 400)
    window.addEventListener('pagehide', write)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pagehide', write)
      if (!done) write()
    }
  }, [key, own, edited, value, version])

  // Saved, or another version brought back: nothing unsaved is left to keep.
  const wasEdited = useRef(false)
  useEffect(() => {
    if (wasEdited.current && !edited && own) store(key, null)
    wasEdited.current = edited
  }, [key, own, edited])

  if (!offer) return null
  return (
    <Notice tone="info" title="You have unsaved changes on this screen.">
      <p>
        They were typed {whenPhrase(offer.at)} and are kept in this browser only.
        {offer.version < version ? ' It has been saved again since, so check them before you save.' : ''}
        {edited ? ' Restoring them replaces what you have typed now.' : ''}
      </p>
      <div className={styles.conflictActions}>
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            doc.setValue(offer.value)
            markEdited(form)
            setOwn(true)
          }}
        >
          Restore changes
        </Button>
        <Button
          type="button"
          variant="text"
          onClick={() => {
            store(key, null)
            setOwn(true)
          }}
        >
          Discard changes
        </Button>
      </div>
    </Notice>
  )
}
