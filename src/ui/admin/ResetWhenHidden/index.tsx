'use client'

import { Fragment, useRef, useState, type ReactNode } from 'react'
import { useWhenHidden } from '@/ui/useWhenHidden'
import styles from './ResetWhenHidden.module.css'

export { useWhenHidden }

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
