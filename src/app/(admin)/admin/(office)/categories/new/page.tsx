import type { Metadata } from 'next'
import { Suspense } from 'react'
import { requireStaff } from '@/server/admin/session'
import { listOfficeCategories } from '@/server/admin/site/categories'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { NewCategoryForm } from '../CategoryForm'

export const metadata: Metadata = { title: 'Add a category' }

/** /admin/categories/new: adds a category (a shirt type, at /men/ and its address). Managers and owners. */
export default function NewCategoryScreen() {
  return (
    <>
      <SiteScreenHeader section="categories" title="Add a category" trail={[{ label: 'Categories', href: '/admin/categories' }, { label: 'Add a category' }]} shopHref={null} noLastChange />
      <Suspense fallback={<Skeleton lines={12} />}>
        <Screen />
      </Suspense>
    </>
  )
}

async function Screen() {
  await requireStaff('content.edit', '/admin/categories/new')
  const rows = await listOfficeCategories()
  return <NewCategoryForm taken={rows.map((r) => r.slug)} />
}
