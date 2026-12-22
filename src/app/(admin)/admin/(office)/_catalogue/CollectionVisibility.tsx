import { setCollectionHiddenAction } from '@/app/actions/admin/site/collections'
import { countLabel } from '@/lib/admin-format'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'

/** What else goes with each collection while it is hidden. */
const ALSO_HIDDEN: Record<string, string> = {
  'new-in': ' The New in sections of the home page and search are also hidden.',
  sale: ' Its products keep their sale prices.',
}

export interface CollectionVisibilityProps {
  /** `products`: how many customers see in it. */
  collection: { slug: string; name: string; path: string; hidden: boolean; products: number }
  /** In a list's row the buttons read "Show" and "Hide"; screen readers hear which collection. */
  compact?: boolean
}

/** Shows a collection that is not a category in the shop or hides it, asked first as for a category (./CategoryVisibility.tsx). */
export function CollectionVisibility({ collection, compact = false }: CollectionVisibilityProps) {
  const { slug, name, path, hidden, products } = collection
  const verb = hidden ? 'Show' : 'Hide'
  const place = hidden ? 'in the shop' : 'from the shop'
  return (
    <ConfirmDialog
      title={`${verb} ${name} ${place}?`}
      confirmLabel={`${verb} ${name}`}
      pendingLabel={hidden ? 'Showing the collection' : 'Hiding the collection'}
      trigger={{ label: compact ? verb : `${verb} ${place}`, variant: 'secondary', hiddenText: compact ? ` ${name} ${place}` : undefined }}
      hidden={{ slug, hidden: String(!hidden) }}
      action={setCollectionHiddenAction}
    >
      {hidden ? (
        <>
          <p>
            Customers will see the page at {path}, with {countLabel(products, 'product')}, and any link to it in the menus and on other pages.
          </p>
          {slug !== 'new-in' && slug !== 'sale' ? <p>To add a link to the menu or the footer, open Site, Menus and footer.</p> : null}
        </>
      ) : (
        <>
          <p>
            Customers will no longer see the page at {path} or any link to it in the menus and on other pages.{ALSO_HIDDEN[slug] ?? ''}
          </p>
          <p>Its products stay in the shop, in their categories. You can show {name} again at any time.</p>
        </>
      )}
    </ConfirmDialog>
  )
}
