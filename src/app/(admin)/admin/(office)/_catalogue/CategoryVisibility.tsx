import { setCategoryHiddenAction } from '@/app/actions/admin/site/categories'
import { countLabel } from '@/lib/admin-format'
import type { OfficeCategory } from '@/server/admin/site/categories'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'

/** "The Crew Neck T-Shirt, The Heavyweight T-Shirt and The Striped T-Shirt", or the first five and how many more. */
function productNames(products: readonly { name: string }[]): string {
  const names = products.map((p) => p.name)
  const listed = names.length > 6 ? [...names.slice(0, 5), `${names.length - 5} more`] : names
  return listed.length < 2 ? (listed[0] ?? '') : `${listed.slice(0, -1).join(', ')} and ${listed.at(-1)}`
}

export interface CategoryVisibilityProps {
  category: Pick<OfficeCategory, 'id' | 'name' | 'path' | 'hidden' | 'published'>
  /** In a list's row the buttons read "Show" and "Hide"; screen readers hear which category. */
  compact?: boolean
}

/**
 * The one switch for a whole section of the shop (STITCHFORD.md §4.6): "Show on the shop" or "Hide
 * from the shop", each asked first, with what customers will see or no longer see: the category's
 * page, its links and its products, by name. Used in the list of categories and on a category's page.
 */
export function CategoryVisibility({ category, compact = false }: CategoryVisibilityProps) {
  const { name, path, published } = category
  const products = countLabel(published.length, 'product')
  const id = String(category.id)
  if (category.hidden) {
    return (
      <ConfirmDialog
        title={`Show ${name} on the shop?`}
        confirmLabel={`Show ${name}`}
        pendingLabel="Showing the category"
        trigger={{ label: compact ? 'Show' : 'Show on the shop', variant: 'secondary', hiddenText: compact ? ` ${name} on the shop` : undefined }}
        hidden={{ id, hidden: 'false' }}
        action={setCategoryHiddenAction}
      >
        <p>
          Customers will see it at once: the page at {path}, its links in the menus, Shop by category and search{published.length ? `, and its ${products}: ${productNames(published)}.` : '.'}
        </p>
        {published.length ? (
          <p>Customers who asked to be notified about a size that is in stock will receive their message now.</p>
        ) : (
          <p>
            <strong>No product in {name} is published yet, so its page will be empty.</strong> To have products on it from the start, publish them first: they go on sale when you show {name}.
          </p>
        )}
      </ConfirmDialog>
    )
  }
  return (
    <ConfirmDialog
      title={`Hide ${name} from the shop?`}
      confirmLabel={`Hide ${name}`}
      pendingLabel="Hiding the category"
      trigger={{ label: compact ? 'Hide' : 'Hide from the shop', variant: 'secondary', hiddenText: compact ? ` ${name} from the shop` : undefined }}
      hidden={{ id, hidden: 'true' }}
      action={setCategoryHiddenAction}
    >
      <p>
        Customers will no longer see the page at {path}, its links in the menus, Shop by category and search
        {published.length ? `, or its ${products}: ${productNames(published)}. ${published.length === 1 ? 'It also leaves' : 'They also leave'} New in, Sale and every page that shows ${published.length === 1 ? 'it' : 'them'}.` : '.'}
      </p>
      <p>Nothing is deleted, and you can show {name} again at any time. Orders already placed are not affected.</p>
    </ConfirmDialog>
  )
}
