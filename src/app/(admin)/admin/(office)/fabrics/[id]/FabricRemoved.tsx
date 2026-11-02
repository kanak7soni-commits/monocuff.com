'use client'

import { useRouter } from 'next/navigation'
import { removeFabricAction } from '@/app/actions/admin/site/fabrics'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { toast } from '@/ui/Toast'

/** Remove, asked first; once removed, back to the list. */
export function FabricRemoved({ id, name, slug, version }: { id: number; name: string; slug: string; version: number }) {
  const router = useRouter()
  return (
    <ConfirmDialog
      title={`Remove ${name}?`}
      confirmLabel={`Remove ${name}`}
      pendingLabel="Removing the fabric"
      trigger={{ label: 'Remove fabric', variant: 'text' }}
      hidden={{ id: String(id), version: String(version) }}
      action={removeFabricAction}
      onDone={(result) => {
        toast({ message: result.message ?? `${name} removed.` })
        router.replace('/admin/fabrics')
      }}
    >
      <p>
        Its page at /fabrics/{slug} will answer “not found”, and it leaves /fabrics, Shop by fabric, the menus and search. Its swatch photograph stays in the library. This cannot be undone: to bring it back
        you would add it again.
      </p>
    </ConfirmDialog>
  )
}
