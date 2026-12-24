import type { ReactNode } from 'react'
import { Breadcrumbs, type BreadcrumbItem } from '@/ui/Breadcrumbs'
import styles from './PageHeader.module.css'

export interface PageHeadingProps {
  /** The page's h1: "Orders", "Order SF-0421". */
  title: ReactNode
  /** A line under the title: "Placed Thursday 29 October, 10:12 am by Ananya Rao". */
  description?: ReactNode
  /** Status chips beside the title (StatusChip). */
  status?: ReactNode
  /** The way back up: [{ label: 'Orders', href: '/admin/orders' }, { label: 'SF-0421' }]. */
  breadcrumbs?: BreadcrumbItem[]
  /** The page's actions, at the end of the title row on wide screens and under it on phones. One primary button at most. */
  actions?: ReactNode
  className?: string
}

/** What PageHeader draws. By itself only for the page that says another one could not be loaded, which the browser draws. */
export function PageHeading({ title, description, status, breadcrumbs, actions, className }: PageHeadingProps) {
  return (
    <header className={className ? `${styles.header} ${className}` : styles.header}>
      {breadcrumbs?.length ? <Breadcrumbs items={breadcrumbs} className={styles.crumbs} /> : null}
      <div className={styles.row}>
        <div className={styles.text}>
          <div className={styles.titleLine}>
            <h1 className={styles.title}>{title}</h1>
            {status ? <div className={styles.status}>{status}</div> : null}
          </div>
          {description ? <p className={styles.description}>{description}</p> : null}
        </div>
        {actions ? <div className={styles.actions}>{actions}</div> : null}
      </div>
    </header>
  )
}
