import Image from 'next/image'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { addCategoryLinkAction } from '@/app/actions/admin/site/categories'
import { countLabel } from '@/lib/admin-format'
import type { OfficeCategory } from '@/server/admin/site/categories'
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
  /** The lists that link to it: "the menu", "the phone menu", "the footer". */
  menus: readonly string[]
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
}

/** What a category needs before customers find it, each point done or missing with the screen it is changed on. */
export function ReadyForShop({ category, introduction, picture, first, menus, canEdit }: ReadyForShopProps) {
  const published = category.published.length
  const drafts = category.products - published
  const editor = `/admin/site/collections/${category.side}/${category.slug}`
  const points: Point[] = [
    { name: 'Introduction', done: introduction !== null, says: introduction ?? 'A sentence or two at the top of its page.', screen: { label: 'Edit the introduction', href: editor } },
    {
      name: 'Products',
      done: published > 0,
      says: published ? `${countLabel(published, 'product')} published.` : drafts ? `${countLabel(drafts, 'product')} in draft. Publish at least one.` : 'The category appears in the menu and in Shop by category once a product in it is published.',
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
          <span>Your picture is shown beside it in the menu, and with a shared link.</span>
        </span>
      ) : first?.image ? (
        <span className={styles.product}>
          <span className={styles.productPhoto}>
            <Image src={first.image.src} alt="" width={48} height={60} sizes="48px" className={styles.productImage} />
          </span>
          <span>{first.name}, its first product, is shown beside it in the menu.</span>
        </span>
      ) : (
        'The photograph of its first product is shown beside it in the menu.'
      ),
      screen: published || picture ? { label: picture ? 'Change the picture' : 'Choose a picture', href: editor } : { label: 'Add product', href: `/admin/products/new?category=${category.id}` },
    },
    { name: 'Menu', done: menus.includes('the menu'), says: menus.includes('the menu') ? 'Linked from the menu.' : 'Not in the menu.', screen: { label: 'Open Menus and footer', href: '/admin/site/menus' }, add: 'menu' },
    { name: 'Footer', done: menus.includes('the footer'), says: menus.includes('the footer') ? 'Linked from the footer.' : 'Not in the footer. A footer link is optional.', screen: { label: 'Open Menus and footer', href: '/admin/site/menus' }, add: 'footer' },
  ]
  return (
    <AdminSection title="Ready for the shop" description="What customers need to find the category and shop from it.">
      <ul className={styles.ready}>
        {points.map((point) => (
          <li key={point.name} className={styles.readyPoint}>
            <Icon name={point.done ? 'check-circle' : 'info'} size={20} className={point.done ? styles.readyDone : styles.readyMissing} />
            <h3 className={styles.readyName}>
              {point.name}
              <span className="visually-hidden">: {point.done ? 'done' : 'missing'}</span>
            </h3>
            <div className={styles.readySays}>{point.says}</div>
            <div className={styles.readyAction}>
              {point.add && !point.done && canEdit ? (
                <ActionButton label={`Add to the ${point.add}`} pendingLabel={`Adding to the ${point.add}`} action={addCategoryLinkAction} hidden={{ id: String(category.id), where: point.add }} variant="secondary" />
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
