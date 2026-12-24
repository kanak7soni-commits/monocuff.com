'use client'

import { removeDiscountAction } from '@/app/actions/admin/discounts'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { useRouterHere } from '@/ui/admin/useRouterHere'
import { toast } from '@/ui/Toast'

/** Remove, asked first; once removed, back to the list. */
export function RemoveDiscount({ id, name, version }: { id: number; name: string; version: number }) {
  const router = useRouterHere()
  return (
    <ConfirmDialog
      title={`Remove ${name}?`}
      confirmLabel={`Remove ${name}`}
      pendingLabel="Removing discount"
      trigger={{ label: 'Remove discount', variant: 'text' }}
      hidden={{ id: String(id), version: String(version) }}
      action={removeDiscountAction}
      onDone={(result) => {
        toast({ message: result.message ?? `${name} removed.` })
        router.replace('/admin/discounts')
      }}
    >
      <p>Customers can no longer use it. This cannot be undone.</p>
    </ConfirmDialog>
  )
}
