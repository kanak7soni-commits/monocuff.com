import type { Metadata } from 'next'
import { Suspense } from 'react'
import { requireStaff } from '@/server/admin/session'
import { listOfficeCategories } from '@/server/admin/site/categories'
import { Skeleton } from '@/ui/Skeleton'
import { FreshVisit } from '@/ui/useWhenHidden'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { NewCategoryForm } from '../CategoryForm'

export const metadata: Metadata = { title: 'Add category' }

/** /admin/categories/new: adds a category (a shirt type, at /men/ and its address). Managers and owners. */
export default function NewCategoryScreen() {
  return (
    <>
      <SiteScreenHeader section="categories" title="Add category" trail={[{ label: 'Categories', href: '/admin/categories' }, { label: 'Add category' }]} shopHref={null} noLastChange />
      <Suspense fallback={<Skeleton lines={12} />}>
        <Screen />
      </Suspense>
    </>
  )
}

async function Screen() {
  await requireStaff('content.edit', '/admin/categories/new')
  const rows = await listOfficeCategories()
  return (
    <FreshVisit>
      <NewCategoryForm taken={rows.map((r) => r.slug)} />
    </FreshVisit>
  )
}
