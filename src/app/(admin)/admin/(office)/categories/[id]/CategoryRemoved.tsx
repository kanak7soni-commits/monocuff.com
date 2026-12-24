'use client'

import { removeCategoryAction } from '@/app/actions/admin/site/categories'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { useRouterHere } from '@/ui/admin/useRouterHere'
import { toast } from '@/ui/Toast'

/** Remove, asked first; once removed, back to the list (this category's screen has nothing left to show). */
export function CategoryRemoved({ id, name, version, path, menus }: { id: number; name: string; version: number; path: string | null; menus: readonly string[] }) {
  const router = useRouterHere()
  return (
    <ConfirmDialog
      title={`Remove ${name}?`}
      confirmLabel={`Remove ${name}`}
      pendingLabel="Removing category"
      trigger={{ label: 'Remove category', variant: 'text' }}
      hidden={{ id: String(id), version: String(version) }}
      action={removeCategoryAction}
      onDone={(result) => {
        toast({ message: result.message ?? `${name} removed.` })
        router.replace('/admin/categories')
      }}
    >
      <p>
        {path ? `The page at ${path} will no longer be available.` : null}
        {menus.length ? ` Its links in ${menus.join(', ').replace(/, ([^,]*)$/, ' and $1')} are also removed.` : null} This cannot be undone. To remove the category from the shop temporarily,
        hide it instead.
      </p>
    </ConfirmDialog>
  )
}
