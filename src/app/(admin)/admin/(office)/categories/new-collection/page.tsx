import type { Metadata } from 'next'
import { Suspense } from 'react'
import { requireStaff } from '@/server/admin/session'
import { takenAddresses } from '@/server/admin/site/paths'
import { Skeleton } from '@/ui/Skeleton'
import { FreshVisit } from '@/ui/useWhenHidden'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { NewCollectionForm } from './NewCollectionForm'

export const metadata: Metadata = { title: 'Add hand-picked collection' }

const PATH = '/admin/categories/new-collection'

/** /admin/categories/new-collection: adds a collection of products the owner chooses ("The office edit"). Managers and owners. */
export default function NewCollectionScreen() {
  return (
    <>
      <SiteScreenHeader
        section="categories"
        title="Add hand-picked collection"
        trail={[{ label: 'Categories', href: '/admin/categories' }, { label: 'Add hand-picked collection' }]}
        shopHref={null}
        noLastChange
      />
      <Suspense fallback={<Skeleton lines={12} />}>
        <Screen />
      </Suspense>
    </>
  )
}

async function Screen() {
  await requireStaff('content.edit', PATH)
  const taken = await takenAddresses()
  return (
    <FreshVisit>
      <NewCollectionForm taken={taken} />
    </FreshVisit>
  )
}
