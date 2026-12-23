import Image from 'next/image'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { addCategoryLinkAction } from '@/app/actions/admin/site/categories'
import { countLabel } from '@/lib/admin-format'
import { newProductValues } from '@/lib/admin-products'
import { itemWord, nameSaysType } from '@/lib/product-page'
import type { OfficeCategory } from '@/server/admin/site/categories'
import type { MenuLinks } from '@/server/admin/site/menu-links'
import type { PickedProduct } from '@/server/admin/site/products'
import { ActionButton } from '@/ui/admin/ActionButton'
import { AdminSection } from '@/ui/admin/AdminSection'
import { Icon } from '@/ui/Icon'
import styles from '../../_catalogue/catalogue.module.css'

export interface ReadyForShopProps {
  category: OfficeCategory
  /** Its introduction on its page, the category's description when it has none of its own; null for neither. */
  introduction: string | null
  /** The picture chosen for it (Site, Collections), shown in the menu's panel in place of its first product. */
  picture: { src: string; alt: string; width?: number; height?: number } | null
  /** The product shown beside it in the menu: its first. */
  first: PickedProduct | null
  /** Where the menus link to it. */
  menus: MenuLinks
  canEdit: boolean
}

interface Point {
  name: string
  done: boolean
  says: ReactNode
  /** Where it is changed. */
  screen: { label: string; href: string }
  /** What adds it here at once. */
  add?: 'menu' | 'footer'
  /** The category is ready without it. */
  optional?: true
}

/** What a category needs before customers find it, each point done or missing with the screen it is changed on. */
export function ReadyForShop({ category, introduction, picture, first, menus, canEdit }: ReadyForShopProps) {
  const published = category.published.length
  const drafts = category.products - published
  const editor = `/admin/site/collections/${category.side}/${category.slug}`
  /** Whether customers find its link in the menu or the footer. One kept hidden there is shown again in Menus and footer; without one, it is added here. */
  const linked = (add: 'menu' | 'footer', optional = ''): Pick<Point, 'done' | 'says' | 'add'> => {
    const list = `the ${add}`
    if (menus.shown.includes(list)) return { done: true, says: `Linked from ${list}.` }
    if (menus.lists.includes(list)) return { done: false, says: `Its link in ${list} is hidden.${optional}` }
    return { done: false, says: `Not in ${list}.${optional}`, add }
  }
  // What customers read each item is: a word nobody chose is right only for shirts.
  const type = itemWord(undefined, category, newProductValues(category).sizeSystem)
  const typed = category.itemName !== null || nameSaysType(category.name, type)
  const typeShown = `Customers see “${type}” in Product details, the size guide and delivery information.`
  const beside = menus.shown.includes('the menu') ? 'is shown beside the category in the menu' : 'will be shown beside the category once it is in the menu'
  const points: Point[] = [
    {
      name: 'Product type',
      done: typed,
      says: typed ? typeShown : `${typeShown} ${type === 'Shirt' ? 'Enter another product type if these are not shirts.' : 'Enter the product type, for example Trousers.'}`,
      // The field in this page's form (../CategoryForm.tsx).
      screen: { label: 'Edit the product type', href: '#category-product-type' },
    },
    { name: 'Introduction', done: introduction !== null, says: introduction ?? 'A sentence or two at the top of its page.', screen: { label: 'Edit the introduction', href: editor } },
    {
      name: 'Products',
      done: published > 0,
      says: published ? `${countLabel(published, 'product')} published.` : drafts ? `${countLabel(drafts, 'product')} in draft. Publish at least one.` : 'The category is listed in Shop by category and in search once a product in it is published.',
      screen: category.products ? { label: 'View products', href: `/admin/products?category=${category.id}` } : { label: 'Add product', href: `/admin/products/new?category=${category.id}` },
    },
    {
      name: 'Picture',
      done: Boolean(picture ?? first?.image),
      says: picture ? (
        <span className={styles.product}>
          <span className={styles.productPhoto}>
            <Image src={picture.src} alt="" width={48} height={60} sizes="48px" className={styles.productImage} />
          </span>
          <span>Your picture {beside}, and when a link to the category is shared.</span>
        </span>
      ) : first?.image ? (
        <span className={styles.product}>
          <span className={styles.productPhoto}>
            <Image src={first.image.src} alt="" width={48} height={60} sizes="48px" className={styles.productImage} />
          </span>
          <span>{first.name}, its first product, {beside}.</span>
        </span>
      ) : (
        `The photograph of its first product ${beside}.`
      ),
      screen: published || picture ? { label: picture ? 'Change the picture' : 'Choose a picture', href: editor } : { label: 'Add product', href: `/admin/products/new?category=${category.id}` },
    },
    { name: 'Menu', ...linked('menu'), screen: { label: 'Open Menus and footer', href: '/admin/site/menus' } },
    { name: 'Footer', ...linked('footer', ' A footer link is optional.'), optional: true, screen: { label: 'Open Menus and footer', href: '/admin/site/menus' } },
  ]
  return (
    <AdminSection title="Ready for the shop" description="What customers need to find the category and shop from it.">
      <ul className={styles.ready}>
        {points.map((point) => (
          <li key={point.name} className={styles.readyPoint}>
            <Icon name={point.done ? 'check-circle' : 'info'} size={20} className={point.done ? styles.readyDone : styles.readyMissing} />
            <h3 className={styles.readyName}>
              {point.name}
              <span className="visually-hidden">: {point.done ? 'done' : point.optional ? 'optional' : 'missing'}</span>
            </h3>
            <div className={styles.readySays}>{point.says}</div>
            <div className={styles.readyAction}>
              {point.add && canEdit ? (
                <ActionButton label={`Add to the ${point.add}`} pendingLabel={`Adding to the ${point.add}`} action={addCategoryLinkAction} hidden={{ id: String(category.id), where: point.add }} variant="secondary" />
              ) : point.screen.href.startsWith('#') ? (
                // Next's link moves the page once for an address with a #; the browser's own does so each time.
                <a href={point.screen.href}>{point.screen.label}</a>
              ) : (
                <Link href={point.screen.href}>{point.screen.label}</Link>
              )}
            </div>
          </li>
        ))}
      </ul>
    </AdminSection>
  )
}
