'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import styles from './ReadMore.module.css'

/**
 * A paragraph that shows its first two lines on phones, with Read more at their end when there are more
 * of them (Read less, below, puts them away again), and all of it from 768 px. Without JavaScript it
 * shows in full. It goes on the page's own ground, which Read more is laid on.
 */
export function ReadMore({ children, className }: { children: ReactNode; className?: string }) {
  const id = useId()
  const text = useRef<HTMLParagraphElement>(null)
  const [open, setOpen] = useState(false)
  const [cut, setCut] = useState(false)

  useEffect(() => {
    const element = text.current
    if (!element || open) return
    const observer = new ResizeObserver(() => setCut(element.scrollHeight > element.clientHeight + 1))
    observer.observe(element)
    return () => observer.disconnect()
  }, [open])

  return (
    <div className={className ? `${styles.frame} ${className}` : styles.frame}>
      <p id={id} ref={text} className={styles.text} data-open={open || undefined}>
        {children}
      </p>
      {cut ? (
        <button type="button" className={styles.more} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          {open ? 'Read less' : 'Read more'}
        </button>
      ) : null}
    </div>
  )
}
