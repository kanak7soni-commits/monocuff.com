'use client'

import { createContext, Fragment, useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'

/**
 * Runs `callback` when the component's page is hidden or left. The router keeps recently visited
 * pages in the document, hidden, and hiding one runs its effects' clean-ups; React's development
 * check does the same to every component as it first appears, and shows it again at once. The
 * callback therefore waits a moment and is dropped if the component is shown again in the
 * meantime, so the development check never clears a form typed into before the page was
 * interactive, or closes a dialog opened from the start.
 */
export function useWhenHidden(callback: () => void): void {
  const latest = useRef(callback)
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null)
  useLayoutEffect(() => {
    latest.current = callback
  })
  useLayoutEffect(() => {
    if (pending.current) {
      clearTimeout(pending.current)
      pending.current = null
    }
    return () => {
      pending.current = setTimeout(() => {
        pending.current = null
        latest.current()
      }, 0)
    }
  }, [])
}

/** Whether the component is on the screen: its page may have been left (it stays in the document, hidden) before an answer comes. */
export function useOnScreen(): RefObject<boolean> {
  const onScreen = useRef(false)
  useLayoutEffect(() => {
    onScreen.current = true
    return () => {
      onScreen.current = false
    }
  }, [])
  return onScreen
}

/**
 * For a form that answers in its own place once it has been sent ("Your pickup is booked"). A visited
 * page is kept as it was, so without this the next visit would still show the answer. Give the form
 * `key={visit}` and call `finish()` when it has been sent: it starts afresh once its page is left. A
 * form left half-way keeps what was typed.
 */
export function useFreshVisit(): { visit: number; finish: () => void } {
  const [visit, setVisit] = useState(0)
  const finished = useRef(false)
  const onScreen = useOnScreen()
  useWhenHidden(() => {
    if (!finished.current) return
    finished.current = false
    setVisit((n) => n + 1)
  })
  const finish = useCallback(() => {
    // Left already, before its answer came.
    if (!onScreen.current) return setVisit((n) => n + 1)
    finished.current = true
  }, [onScreen])
  return { visit, finish }
}

const Finished = createContext<() => void>(() => {})

/** Says that what the page is for has been done: the FreshVisit around it, if there is one, starts afresh once the page is left. */
export const useFinished = () => useContext(Finished)

/**
 * `useFreshVisit` around a page's own form: the office's "Add product" and the like. Its forms say
 * they are done by themselves (useAdminForm), so the next visit opens an empty form, not the one
 * just added; a form left half-way keeps what was typed.
 */
export function FreshVisit({ children }: { children: ReactNode }) {
  const { visit, finish } = useFreshVisit()
  return (
    <Finished value={finish}>
      <Fragment key={visit}>{children}</Fragment>
    </Finished>
  )
}
