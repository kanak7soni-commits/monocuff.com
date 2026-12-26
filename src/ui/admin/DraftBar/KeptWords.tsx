'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { differs, keptEntry, keptKey, outlived, readKept, withKept, type DocumentPart, type Kept } from '@/lib/site/kept-words'
import { whenPhrase } from '@/lib/site/versions'
import { Button } from '@/ui/Button'
import { Notice } from '@/ui/Notice'
import styles from './DraftBar.module.css'
import type { DocumentState } from './useDocumentState'

export interface KeptWordsProps<T, P> {
  /** What is being written ("page-12", "home.men"): each has its own words. */
  id: string
  /** The staff member the page was drawn for, by their id: nobody else at this computer is offered the words. */
  staffId: string
  doc: DocumentState<T>
  /**
   * For a screen that edits one part of a document whose other parts have screens of their own (a
   * collection's words). Only this part is kept, and put back into the document as it is by then.
   * The same object at every render (a constant, or useMemo).
   */
  part?: DocumentPart<T, P>
  /** Said when the document has been saved since the words were typed. */
  savedAgain?: string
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

/** Removes the words of every editor that have been kept long enough. */
function sweep() {
  try {
    for (const key of Object.keys(localStorage)) if (outlived(key, localStorage.getItem(key))) localStorage.removeItem(key)
  } catch {}
}

const NEVER = () => () => {}
const OFFER = 'data-words-on-offer'

/** Whether an earlier visit's words are still on offer on the screen shown (a page kept behind it does not count). */
export function wordsOnOffer(): boolean {
  return [...document.querySelectorAll(`[${OFFER}]`)].some((offer) => offer.getClientRects().length > 0)
}

/**
 * Keeps an editor's unsaved words in this browser as they are typed, and offers them back to the same
 * person when it is next opened: after the browser's Back button, a closed tab or a computer that
 * stopped. Only what was changed goes back: whatever a colleague has saved since stays, and so does what has been typed
 * on this visit. Saved words, and words discarded here, are forgotten. While words are on offer
 * nothing is written over them, whatever is typed. Put it above the editor's form, for those who can
 * change it.
 */
export function KeptWords<T, P = T>(props: KeptWordsProps<T, P>) {
  const key = keptKey(props.staffId, props.id)
  // Another person, or another document: what was found for the last one goes with it.
  return <WordsKept key={key} entryKey={key} {...props} />
}

function WordsKept<T, P>({ entryKey: key, doc, part, savedAgain = 'It has been saved again since, so check them before you save.' }: KeptWordsProps<T, P> & { entryKey: string }) {
  const as = part ? 'part' : 'value'
  const entry = useSyncExternalStore(NEVER, () => read(key), () => null)
  // Once the offer is answered, or typing begins with none, the entry is this visit's own.
  const [own, setOwn] = useState(false)
  const found = own ? null : readKept<T | P>(entry, as)
  const [held, setHeld] = useState<Kept<T | P> | null>(null)
  const offer = own ? null : (held ?? (found && differs(found, part ? part.of(doc.value) : doc.value) ? found : null))
  if (!own && offer && !held) setHeld(offer)
  if (!own && !offer && doc.edited) setOwn(true)

  // An entry that cannot be offered (too old, or a whole document where only this part is kept) goes.
  const useless = !own && entry !== null && !found
  useEffect(() => {
    if (useless) store(key, null)
  }, [key, useless])
  useEffect(sweep, [])

  const { value, stored, version, edited } = doc
  useEffect(() => {
    if (!own || !edited) return
    const write = () => store(key, part ? keptEntry({ value: part.of(value), stored: part.of(stored), version }, as) : keptEntry({ value, stored, version }, as))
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
  }, [key, as, part, own, edited, value, stored, version])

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
        {offer.version < version ? ` ${savedAgain}` : ''}
        {offer.version < version || edited ? ' Only the parts you had changed are restored.' : ''}
      </p>
      <div className={styles.conflictActions} {...{ [OFFER]: '' }}>
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            doc.setValue((current) => (part ? part.into(current, withKept(offer as Kept<P>, part.of(current))) : withKept(offer as Kept<T>, current)))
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
