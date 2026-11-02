'use client'

import { useRouter } from 'next/navigation'
import { removeCategoryAction } from '@/app/actions/admin/site/categories'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { toast } from '@/ui/Toast'

/** Remove, asked first; once removed, back to the list (this category's screen has nothing left to show). */
export function CategoryRemoved({ id, name, version, path, menus }: { id: number; name: string; version: number; path: string | null; menus: readonly string[] }) {
  const router = useRouter()
  return (
    <ConfirmDialog
      title={`Remove ${name}?`}
      confirmLabel={`Remove ${name}`}
      pendingLabel="Removing the category"
      trigger={{ label: 'Remove category', variant: 'text' }}
      hidden={{ id: String(id), version: String(version) }}
      action={removeCategoryAction}
      onDone={(result) => {
        toast({ message: result.message ?? `${name} removed.` })
        router.replace('/admin/categories')
      }}
    >
      <p>
        {path ? `Its page at ${path} will answer “not found”.` : null}
        {menus.length ? ` Its links in ${menus.join(', ').replace(/, ([^,]*)$/, ' and $1')} are removed too.` : null} This cannot be undone: to bring it back you would add it again. To take it off the shop for
        a while, hide it instead.
      </p>
    </ConfirmDialog>
  )
}
