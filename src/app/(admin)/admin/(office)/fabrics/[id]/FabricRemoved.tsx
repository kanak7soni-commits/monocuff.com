'use client'

import { removeFabricAction } from '@/app/actions/admin/site/fabrics'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { useRouterHere } from '@/ui/admin/useRouterHere'
import { toast } from '@/ui/Toast'

/** Remove, asked first; once removed, back to the list. */
export function FabricRemoved({ id, name, slug, version }: { id: number; name: string; slug: string; version: number }) {
  const router = useRouterHere()
  return (
    <ConfirmDialog
      title={`Remove ${name}?`}
      confirmLabel={`Remove ${name}`}
      pendingLabel="Removing fabric"
      trigger={{ label: 'Remove fabric', variant: 'text' }}
      hidden={{ id: String(id), version: String(version) }}
      action={removeFabricAction}
      onDone={(result) => {
        toast({ message: result.message ?? `${name} removed.` })
        router.replace('/admin/fabrics')
      }}
    >
      <p>
        The page at /fabrics/{slug} will no longer be available, and the fabric is removed from the Fabrics page, Shop by fabric, the menus and search. Its swatch photograph stays in the library. This cannot be
        undone.
      </p>
    </ConfirmDialog>
  )
}
