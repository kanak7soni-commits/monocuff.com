'use client'

import { removeCollectionAction } from '@/app/actions/admin/site/collections'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { useRouterHere } from '@/ui/admin/useRouterHere'
import { toast } from '@/ui/Toast'

/** Remove a hand-picked collection, asked first; once removed, back to the list of categories. */
export function CollectionRemoved({ slug, name, path, version }: { slug: string; name: string; path: string; version: number }) {
  const router = useRouterHere()
  return (
    <ConfirmDialog
      title={`Remove ${name}?`}
      confirmLabel={`Remove ${name}`}
      pendingLabel="Removing collection"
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
        remove the collection from the shop temporarily, hide it instead.
      </p>
    </ConfirmDialog>
  )
}
