import { setFabricHiddenAction } from '@/app/actions/admin/site/fabrics'
import { countLabel } from '@/lib/admin-format'
import type { OfficeFabric } from '@/server/admin/site/fabrics'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'

export interface FabricVisibilityProps {
  fabric: Pick<OfficeFabric, 'id' | 'name' | 'slug' | 'hidden' | 'onSale'>
  /** "when you show T-shirts, the category of its products", while something else keeps it off the shop (`fabricWaits`). */
  waits: string | null
  /** In a list's row the buttons read "Show" and "Hide"; screen readers hear which fabric. */
  compact?: boolean
}

/** Shows a fabric in the shop or hides it, asked first as for a category (./CategoryVisibility.tsx). */
export function FabricVisibility({ fabric, waits, compact = false }: FabricVisibilityProps) {
  const { id, name, slug, hidden, onSale } = fabric
  const verb = hidden ? 'Show' : 'Hide'
  const place = hidden ? 'in the shop' : 'from the shop'
  return (
    <ConfirmDialog
      title={`${verb} ${name} ${place}?`}
      confirmLabel={`${verb} ${name}`}
      pendingLabel={hidden ? 'Showing the fabric' : 'Hiding the fabric'}
      trigger={{ label: compact ? verb : `${verb} ${place}`, variant: 'secondary', hiddenText: compact ? ` ${name} ${place}` : undefined }}
      hidden={{ id: String(id), hidden: String(!hidden) }}
      action={setFabricHiddenAction}
    >
      {hidden ? (
        <p>
          Customers will see the page at /fabrics/{slug}, and the fabric on the Fabrics page, in the menu and in search{waits ? `, ${waits}` : ''}.
        </p>
      ) : (
        <>
          <p>Customers will no longer see the page at /fabrics/{slug}, or the fabric on the Fabrics page or the home page, in the menu or in search.</p>
          <p>
            {onSale ? `Its ${countLabel(onSale, 'product')} ${onSale === 1 ? 'stays' : 'stay'} in the shop, and the Fabric filter still lists it. ` : ''}You can show {name} again at any time.
          </p>
        </>
      )}
    </ConfirmDialog>
  )
}
