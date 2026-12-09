import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { ADMIN_HOME } from '@/lib/admin-paths'
import { ADMIN_SECTIONS, ROLE_LABELS, can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Button } from '@/ui/Button'
import { Skeleton } from '@/ui/Skeleton'
import styles from './no-access.module.css'

export const metadata: Metadata = { title: 'Not available to your role' }

type SearchParams = Promise<Record<string, string | string[] | undefined>>

/** Where a page the staff member's role does not include sends them (/admin/no-access?section=staff). */
export default function NoAccessPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <>
      <PageHeader title="Not available to your role" />
      <Suspense fallback={<Skeleton lines={2} width="50%" />}>
        <Explanation searchParams={searchParams} />
      </Suspense>
    </>
  )
}

async function Explanation({ searchParams }: { searchParams: SearchParams }) {
  const [staff, params] = await Promise.all([requireStaff(null, '/admin/no-access'), searchParams])
  const asked = typeof params.section === 'string' ? ADMIN_SECTIONS.find((s) => s.key === params.section) : undefined
  const role = ROLE_LABELS[staff.role].toLowerCase()
  // From an old link, for a role that has the section now (the proxy usually sends them on first).
  if (asked && can(staff.role, asked.permission)) redirect(asked.href)
  return (
    <div className={styles.body}>
      <p>
        {asked ? `${asked.label} is not part of the ${role} role.` : `That page is not part of the ${role} role.`} If you need it for
        your work, ask an owner.
      </p>
      <div>
        <Button href={ADMIN_HOME} variant="secondary">
          Go to the overview
        </Button>
      </div>
    </div>
  )
}
