'use client'

import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import styles from './ResetWhenHidden.module.css'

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

/**
 * Starts its forms afresh whenever the page is left. The router keeps recently visited pages in
 * the document, hidden, to return to them quickly; for a form holding a password that is the
 * wrong thing: what was typed is cleared as soon as the page is hidden (so it never waits in a
 * hidden page), and the forms are rebuilt, with no old answer, for the next visit.
 */
export function ResetWhenHidden({ children }: { children: ReactNode }) {
  const [generation, setGeneration] = useState(0)
  // The last node this rendered into: a hidden page's refs may be detached by the time it is cleared.
  const box = useRef<HTMLDivElement | null>(null)
  useWhenHidden(() => {
    box.current?.querySelectorAll('form').forEach((form) => form.reset())
    setGeneration((n) => n + 1)
  })
  return (
    <div
      ref={(node) => {
        if (node) box.current = node
      }}
      className={styles.contents}
    >
      <Fragment key={generation}>{children}</Fragment>
    </div>
  )
}
