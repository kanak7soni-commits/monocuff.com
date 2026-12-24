import type { ReactNode } from 'react'
import { Icon } from '@/ui/Icon'
import { Typeset } from '@/ui/Typeset'
import styles from './Accordion.module.css'

export interface AccordionItem {
  /** Also the panel's id, so a link such as `#fabric-care` can point at it. */
  id: string
  title: string
  content: ReactNode
  defaultOpen?: boolean
}

export interface AccordionProps {
  items: AccordionItem[]
  className?: string
}

/**
 * Hairline rows built on `<details>`/`<summary>`, so they open and close without JavaScript.
 * Plus opens a panel and minus closes it; several panels can be open at once.
 */
export function Accordion({ items, className }: AccordionProps) {
  return (
    <div className={className ? `${styles.accordion} ${className}` : styles.accordion}>
      {items.map((item) => (
        <details key={item.id} id={item.id} className={styles.item} open={item.defaultOpen}>
          <summary className={styles.summary}>
            <span className={styles.title}>
              <Typeset text={item.title} />
            </span>
            <span className={styles.marker}>
              <Icon name="plus" size={18} className={styles.plus} />
              <Icon name="minus" size={18} className={styles.minus} />
            </span>
          </summary>
          <div className={styles.content}>{item.content}</div>
        </details>
      ))}
    </div>
  )
}
