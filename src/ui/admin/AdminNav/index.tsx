'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { CSSProperties } from 'react'
import { isInSection } from '@/lib/admin-paths'
import styles from './AdminNav.module.css'

export interface AdminNavItem {
  key: string
  /** "Orders" */
  label: string
  /** "/admin/orders" */
  href: string
}

export interface AdminNavProps {
  /** The sections the staff member's role includes, in order (sectionsFor(role) in src/server/admin/permissions.ts). */
  items: readonly AdminNavItem[]
  /** The landmark's name, the office's name. */
  label: string
}

/**
 * The office's sections: a column on the left from 1080 px, and a compact grid of every section
 * under the header below that (four to a row on phones, one row on tablets), so nothing is
 * hidden behind a menu while packing. The current section is underlined in madder and carries
 * `aria-current` ("page" on the section's own list, "true" on a page inside it, such as an order).
 * Read the path, so render it inside a Suspense boundary.
 */
export function AdminNav({ items, label }: AdminNavProps) {
  const pathname = (usePathname() ?? '').replace(/\/+$/, '')
  return (
    <nav aria-label={label} className={styles.nav}>
      <ul className={styles.list} style={{ '--items': items.length } as CSSProperties}>
        {items.map((item) => {
          const exact = pathname === item.href
          const current = exact ? 'page' : isInSection(item.href, pathname) ? 'true' : undefined
          return (
            <li key={item.key} className={styles.item}>
              <Link href={item.href} className={styles.link} aria-current={current}>
                {item.label}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
