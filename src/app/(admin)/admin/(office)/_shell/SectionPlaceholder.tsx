import { Suspense } from 'react'
import type { Permission } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Notice } from '@/ui/Notice'
import { Skeleton } from '@/ui/Skeleton'

export interface SectionPlaceholderProps {
  title: string
  /** What opens the section (its view permission). */
  permission: Permission
  /** The page's own address, to come back to after signing in. */
  path: string
  /** A line under the title. */
  description?: string
}

/**
 * A section of the office that is still being built: its title, and a note once the staff
 * member's access is checked. Each section's assignment replaces its page.tsx with the real one.
 */
export function SectionPlaceholder({ title, permission, path, description }: SectionPlaceholderProps) {
  return (
    <>
      <PageHeader title={title} description={description} />
      <Suspense fallback={<Skeleton lines={2} width="40%" />}>
        <Checked permission={permission} path={path} />
      </Suspense>
    </>
  )
}

async function Checked({ permission, path }: { permission: Permission; path: string }) {
  await requireStaff(permission, path)
  return <Notice tone="info">This section is being set up.</Notice>
}
