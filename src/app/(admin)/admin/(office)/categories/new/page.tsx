import type { Metadata } from 'next'
import { Suspense } from 'react'
import { requireStaff } from '@/server/admin/session'
import { listOfficeCategories } from '@/server/admin/site/categories'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { NewCategoryForm } from '../CategoryForm'

export const metadata: Metadata = { title: 'Add a category' }

/** /admin/categories/new (?side=women|men): adds a category to a side. Managers and owners. */
export default function NewCategoryScreen({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <>
      <SiteScreenHeader section="categories" title="Add a category" trail={[{ label: 'Categories', href: '/admin/categories' }, { label: 'Add a category' }]} shopHref={null} noLastChange />
      <Suspense fallback={<Skeleton lines={12} />}>
        <Screen searchParams={searchParams} />
      </Suspense>
    </>
  )
}

async function Screen({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireStaff('content.edit', '/admin/categories/new')
  const side = (await searchParams).side === 'men' ? 'men' : 'women'
  const rows = await listOfficeCategories()
  const taken = { women: rows.filter((r) => r.side === 'women').map((r) => r.slug), men: rows.filter((r) => r.side === 'men').map((r) => r.slug) }
  return <NewCategoryForm taken={taken} side={side} />
}
