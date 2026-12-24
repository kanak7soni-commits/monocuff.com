import Link from 'next/link'
import { Typeset } from '@/ui/Typeset'
import styles from './Breadcrumbs.module.css'

export interface BreadcrumbItem {
  label: string
  href?: string
}

export interface BreadcrumbsProps {
  items: BreadcrumbItem[]
  className?: string
}

/** "Home / Oxford shirts". The last item is the current page (`aria-current="page"`). */
export function Breadcrumbs({ items, className }: BreadcrumbsProps) {
  if (items.length === 0) return null
  const last = items.length - 1
  return (
    <nav aria-label="Breadcrumb" className={className ? `${styles.nav} ${className}` : styles.nav}>
      <ol className={styles.list}>
        {items.map((item, index) => {
          const current = index === last
          return (
            <li key={`${index}-${item.label}`} className={styles.item}>
              {item.href && !current ? (
                <Link href={item.href} className={styles.link}>
                  <Typeset text={item.label} />
                </Link>
              ) : (
                <span className={current ? styles.current : undefined} aria-current={current ? 'page' : undefined}>
                  <Typeset text={item.label} />
                </span>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
