import type { ReactNode } from 'react'
import { PatternPaper } from '@/ui/PatternPaper'
import { Typeset } from '@/ui/Typeset'
import styles from './EmptyView.module.css'

export interface EmptyViewProps {
  /** The heading's id, which names the section. */
  id: string
  title: string
  /** One or two sentences under the heading. */
  text: string
  /** The way on: a link, or a list of them. */
  children?: ReactNode
  className?: string
}

/**
 * A page of the shop with nothing to list (an empty collection, filters no item matches, no fabric
 * shown): what it says and the way on, beside a paper pattern piece on pattern paper. The space above
 * and below it is the page's own.
 */
export function EmptyView({ id, title, text, children, className }: EmptyViewProps) {
  return (
    <section className={className ? `${styles.view} ${className}` : styles.view} aria-labelledby={id}>
      <div className={styles.text}>
        <h2 id={id} className={styles.title}>
          <Typeset text={title} />
        </h2>
        <p className={styles.lede}>
          <Typeset text={text} />
        </p>
        {children}
      </div>
      <div className={styles.figure} aria-hidden="true">
        <PatternPaper className={styles.paper}>
          <svg viewBox="0 0 200 240" className={styles.drawing} fill="none" stroke="currentColor">
            <path d="M52 24h56l10 28 34 14-8 150H58L46 66l-12-6z" strokeWidth="1.4" />
            <path d="M60 34h44l8 22 30 12-7 136H66L56 70l-10-5z" strokeWidth="1" strokeDasharray="4 4" />
            <path d="M100 96v86M94 108l6-12 6 12M94 170l6 12 6-12" strokeWidth="1" />
            <path d="M70 120l12 0M76 114l0 12" strokeWidth="1.4" className={styles.chalk} />
            <circle cx="84" cy="150" r="2.5" strokeWidth="1" />
            <circle cx="84" cy="172" r="2.5" strokeWidth="1" />
          </svg>
        </PatternPaper>
      </div>
    </section>
  )
}
