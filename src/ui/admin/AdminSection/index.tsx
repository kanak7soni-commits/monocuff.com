import { useId, type ReactNode } from 'react'
import styles from './AdminSection.module.css'

export interface AdminSectionProps {
  /** "Payment", "Lines", "Internal notes". */
  title: string
  /** h2 on a page, h3 inside another section. */
  headingLevel?: 2 | 3
  /** A muted line under the heading. */
  description?: ReactNode
  /** Small actions at the end of the heading row ("Add note", "Download GST invoice"). */
  actions?: ReactNode
  /** Left out when the description and the actions say it all. */
  children?: ReactNode
  /** The heading's id (also the section's name); one is made when left out. */
  id?: string
  /** The first part of a list with pages (Pagination). */
  startsList?: boolean
  /** What the page answers a choice of dates with, read out once it is there: "1 to 24 December". */
  found?: string
  className?: string
}

/** A titled part of an office page, set apart by a hairline and space, never a box. */
export function AdminSection({ title, headingLevel = 2, description, actions, children, id, startsList, found, className }: AdminSectionProps) {
  const madeId = useId()
  const headingId = id ?? madeId
  const Heading = `h${headingLevel}` as const
  return (
    <section aria-labelledby={headingId} data-list={startsList ? '' : undefined} data-found={found} className={className ? `${styles.section} ${className}` : styles.section}>
      <div className={styles.head}>
        <Heading id={headingId} className={headingLevel === 2 ? styles.title : styles.subtitle}>
          {title}
        </Heading>
        {actions ? <div className={styles.actions}>{actions}</div> : null}
      </div>
      {description ? <p className={styles.description}>{description}</p> : null}
      {children ? <div className={styles.body}>{children}</div> : null}
    </section>
  )
}
