import Link from 'next/link'
import { Suspense, type ReactNode } from 'react'
import { changedLine } from '@/lib/site/versions'
import { ADMIN_GROUPS, can, GROUP_INTROS, sectionsInGroup, type AdminGroupKey } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { lastChanges, SECTION_SOURCES } from '@/server/admin/site/overview'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Skeleton } from '@/ui/Skeleton'
import styles from './GroupOverview.module.css'

/**
 * /admin/site and /admin/settings: every screen of the group with what it changes on the shop and
 * when it was last changed (after `children`, what waits to be done in it), the way phones and tablets reach the group (its name in the navigation).
 */
export function GroupOverview({ group, children }: { group: AdminGroupKey; children?: ReactNode }) {
  const { label, href } = ADMIN_GROUPS.find((g) => g.key === group)!
  return (
    <>
      <PageHeader title={label} description={GROUP_INTROS[group]} />
      <Suspense fallback={<Skeleton lines={10} />}>
        {children}
        <Screens group={group} href={href} />
      </Suspense>
    </>
  )
}

async function Screens({ group, href }: { group: AdminGroupKey; href: string }) {
  const staff = await requireStaff('content.view', href)
  const sections = sectionsInGroup(group).filter((s) => can(staff.role, s.permission))
  const changes = await lastChanges(sections).catch(() => ({}) as Awaited<ReturnType<typeof lastChanges>>)
  return (
    <ul className={styles.list}>
      {sections.map((section) => {
        const change = changes[section.key]
        return (
          <li key={section.key} className={styles.row}>
            <h2 className={styles.title}>
              <Link href={section.href}>{section.label}</Link>
            </h2>
            {'description' in section ? <p className={styles.description}>{section.description}</p> : null}
            {SECTION_SOURCES[section.key] ? <p className={styles.changed}>{changedLine(change?.at ?? null, change?.by ?? null)}</p> : null}
          </li>
        )
      })}
    </ul>
  )
}
