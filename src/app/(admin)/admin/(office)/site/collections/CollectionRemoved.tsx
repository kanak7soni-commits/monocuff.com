'use client'

import { useRouter } from 'next/navigation'
import { removeCollectionAction } from '@/app/actions/admin/site/collections'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { toast } from '@/ui/Toast'

/** Remove a hand-picked collection, asked first; once removed, back to the list of categories. */
export function CollectionRemoved({ slug, name, path, version }: { slug: string; name: string; path: string; version: number }) {
  const router = useRouter()
  return (
    <ConfirmDialog
      title={`Remove ${name}?`}
      confirmLabel={`Remove ${name}`}
      pendingLabel="Removing the collection"
      trigger={{ label: 'Remove collection', variant: 'text' }}
      hidden={{ slug, version: String(version) }}
      action={removeCollectionAction}
      onDone={(result) => {
        toast({ message: result.message ?? `${name} removed.` })
        router.replace('/admin/categories')
      }}
    >
      <p>
        The page at {path} will no longer be available, and its introduction, its Shop the look section and its links in the menus are also removed. Its products stay in the shop. This cannot be undone. To
        take the collection off the shop temporarily, hide it instead.
      </p>
    </ConfirmDialog>
  )
}
