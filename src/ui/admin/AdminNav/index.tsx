'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useId, type CSSProperties } from 'react'
import { isInSection } from '@/lib/admin-paths'
import styles from './AdminNav.module.css'

export interface AdminNavItem {
  key: string
  /** "Orders" */
  label: string
  /** "/admin/orders" */
  href: string
  /** What waits there: "3", read out as "3 orders to pack". */
  count?: { n: number; of: string }
}

export interface AdminNavGroup {
  key: string
  /** "Shop", "Catalogue", "Site", "Settings" */
  label: string
  /** Where the group's name leads on phones and tablets: its first section, or the overview of its screens. */
  href: string
  items: readonly AdminNavItem[]
}

export interface AdminNavProps {
  /** The groups of sections the staff member's role includes, in order (groupsFor(role) in src/server/admin/permissions.ts). */
  groups: readonly AdminNavGroup[]
  /** The landmark's name, the office's name. */
  label: string
}

function currentFor(item: AdminNavItem, pathname: string): 'page' | 'true' | undefined {
  if (pathname === item.href) return 'page'
  return isInSection(item.href, pathname) ? 'true' : undefined
}

function ItemLabel({ item: { label, count } }: { item: AdminNavItem }) {
  return (
    // One box, so the line under the current section stops before its count.
    <span>
      {label}
      {count ? (
        <span className={styles.count}>
          <span className="num">{count.n.toLocaleString('en-IN')}</span>
          <span className="visually-hidden"> {count.of}</span>
        </span>
      ) : null}
    </span>
  )
}

/**
 * The office's sections in their groups (Shop, Catalogue, Site, Settings). From 1080 px a column
 * on the left with every group and section, which stays in view while the page scrolls. Below
 * that, compact: the four groups in one row, then the sections of the group in use (four to a row
 * on phones, one row on tablets), so every section is at most two presses away and the page is
 * not pushed down by twenty-odd links. The current section is underlined with the thread and carries
 * `aria-current` ("page" on the section's own page, "true" on a page inside it, such as an
 * order), as does its group. Orders and Returns say how much waits there. Reads the path, so render it inside a Suspense boundary.
 */
export function AdminNav({ groups, label }: AdminNavProps) {
  const id = useId()
  const pathname = (usePathname() ?? '').replace(/\/+$/, '')
  const current =
    groups.find((g) => g.items.some((item) => isInSection(item.href, pathname))) ??
    groups.find((g) => g.href !== '/admin' && isInSection(g.href, pathname)) ??
    groups[0]
  if (!current) return null

  return (
    <nav aria-label={label} className={styles.nav}>
      <div className={styles.compact}>
        <ul className={styles.groups} style={{ '--groups': groups.length } as CSSProperties}>
          {groups.map((group) => (
            <li key={group.key} className={styles.item}>
              <Link
                href={group.href}
                className={styles.groupLink}
                aria-current={group.key === current.key ? (pathname === group.href ? 'page' : 'true') : undefined}
              >
                {group.label}
              </Link>
            </li>
          ))}
        </ul>
        <ul className={styles.list} aria-label={current.label} style={{ '--items': current.items.length } as CSSProperties}>
          {current.items.map((item) => (
            <li key={item.key} className={styles.item}>
              <Link href={item.href} className={styles.link} aria-current={currentFor(item, pathname)}>
                <ItemLabel item={item} />
              </Link>
            </li>
          ))}
        </ul>
      </div>

      <div className={styles.column}>
        {groups.map((group) => (
          <div key={group.key} className={styles.group}>
            <p id={`${id}-${group.key}`} className={styles.groupLabel}>
              {group.label}
            </p>
            <ul className={styles.columnList} aria-labelledby={`${id}-${group.key}`}>
              {group.items.map((item) => (
                <li key={item.key} className={styles.item}>
                  <Link href={item.href} className={styles.link} aria-current={currentFor(item, pathname)}>
                    <ItemLabel item={item} />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  )
}
