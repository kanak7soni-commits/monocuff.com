import { setCategoryHiddenAction } from '@/app/actions/admin/site/categories'
import { countLabel } from '@/lib/admin-format'
import type { OfficeCategory } from '@/server/admin/site/categories'
import type { Place } from '@/server/admin/site/usage'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { LinkedFrom } from '@/ui/admin/LinkedFrom'

/** "The Crew Neck T-Shirt, The Heavyweight T-Shirt and The Striped T-Shirt", or the first five and how many more. */
function productNames(products: readonly { name: string }[]): string {
  const names = products.map((p) => p.name)
  const listed = names.length > 6 ? [...names.slice(0, 5), `${names.length - 5} more`] : names
  return listed.length < 2 ? (listed[0] ?? '') : `${listed.slice(0, -1).join(', ')} and ${listed.at(-1)}`
}

export interface CategoryVisibilityProps {
  category: Pick<OfficeCategory, 'id' | 'name' | 'path' | 'hidden' | 'published'>
  /** What links to its page, the menus apart. */
  links: readonly Place[]
  /** Whether customers can order now: while they cannot, those waiting for a size are told once the shop is open. */
  shopOpen: boolean
  /** In a list's row the buttons read "Show" and "Hide"; screen readers hear which category. */
  compact?: boolean
}

/**
 * The one switch for a whole section of the shop (STITCHFORD.md §4.6): "Show in the shop" or "Hide
 * from the shop", each asked first, with what customers will see or no longer see: the category's
 * page, its links and its products, by name. Used in the list of categories and on a category's page.
 */
export function CategoryVisibility({ category, links, shopOpen, compact = false }: CategoryVisibilityProps) {
  const { name, path, published } = category
  const products = countLabel(published.length, 'product')
  const id = String(category.id)
  if (category.hidden) {
    return (
      <ConfirmDialog
        title={`Show ${name} in the shop?`}
        confirmLabel={`Show ${name}`}
        pendingLabel="Showing category"
        trigger={{ label: compact ? 'Show' : 'Show in the shop', variant: 'secondary', hiddenText: compact ? ` ${name} in the shop` : undefined }}
        hidden={{ id, hidden: 'false' }}
        action={setCategoryHiddenAction}
      >
        {published.length ? (
          <>
            <p>
              Customers will see the page at {path}, any link to it in the menus and on other pages, the category in Shop by category and in search, and its {products}: {productNames(published)}.
            </p>
            <p>A message will be queued for each customer who asked to be notified about a size that is now in stock{shopOpen ? '' : ', once the shop is open'}.</p>
          </>
        ) : (
          <>
            <p>
              Customers will see the page at {path} and any link to it in the menus and on other pages.
            </p>
            <p>
              <strong>{name} has no published products, so its page will be empty.</strong> Publish products first, and they will appear in the shop when you show {name}.
            </p>
          </>
        )}
      </ConfirmDialog>
    )
  }
  return (
    <ConfirmDialog
      title={`Hide ${name} from the shop?`}
      confirmLabel={`Hide ${name}`}
      pendingLabel="Hiding category"
      trigger={{ label: compact ? 'Hide' : 'Hide from the shop', variant: 'secondary', hiddenText: compact ? ` ${name} from the shop` : undefined }}
      hidden={{ id, hidden: 'true' }}
      action={setCategoryHiddenAction}
    >
      <p>
        Customers will no longer see the page at {path}, its links in the menus, Shop by category and search
        {published.length ? `, or its ${products}: ${productNames(published)}. ${published.length === 1 ? 'It is' : 'They are'} also removed from New in, Sale and all other pages.` : '.'}
      </p>
      <p>Nothing is deleted, and you can show {name} again at any time. Existing orders are not affected.</p>
      <LinkedFrom places={links}>Until you show {name} again, menu links and buttons to it are hidden. Where a text links to it, the words stay without the link.</LinkedFrom>
    </ConfirmDialog>
  )
}
