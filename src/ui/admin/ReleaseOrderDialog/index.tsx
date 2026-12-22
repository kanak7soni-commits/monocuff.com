import { releaseUnpaidOrderAction } from '@/app/actions/admin/orders'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'

/** Release the items of an order still waiting for its payment: the Overview and the order's own page offer it. */
export function ReleaseOrderDialog({ number, payable, variant }: { number: string; /** There is still time to pay. */ payable: boolean; variant: 'secondary' | 'text' }) {
  return (
    <ConfirmDialog
      trigger={{ label: 'Release the items', variant, hiddenText: ` of order ${number}` }}
      title={`Release the items of order ${number}?`}
      confirmLabel="Release the items"
      pendingLabel="Releasing the items"
      hidden={{ number }}
      action={releaseUnpaidOrderAction}
    >
      <p>
        The order is cancelled and its items return to stock.
        {payable ? ' The customer may still be paying.' : null} A payment that arrives later is marked as a refund due.
      </p>
    </ConfirmDialog>
  )
}
