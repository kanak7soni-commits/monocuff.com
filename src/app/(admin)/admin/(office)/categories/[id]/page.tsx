import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { setCategoryHiddenAction } from '@/app/actions/admin/site/categories'
import { countLabel } from '@/lib/admin-format'
import { CATEGORY_SIDE_NAMES } from '@/lib/site/catalogue'
import { listActions } from '@/server/admin/audit'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { categoryLinks, getOfficeCategory, menuLinksTo } from '@/server/admin/site/categories'
import { placesSentence, type Place } from '@/server/admin/site/usage'
import { ActionButton } from '@/ui/admin/ActionButton'
import { AdminSection } from '@/ui/admin/AdminSection'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { Chip } from '@/ui/admin/StatusChip'
import { Timeline } from '@/ui/admin/Timeline'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import styles from '../../_catalogue/catalogue.module.css'
import { CategoryDetailsForm } from '../CategoryForm'
import { CategoryRemoved } from './CategoryRemoved'

export const metadata: Metadata = { title: 'Category' }

/**
 * /admin/categories/<id>: one category: its name and description (saved at once), its address
 * (fixed), whether it is on the shop (hide and show), its products, Remove (only when no product
 * is in it) and what was changed. Everyone in the office reads it; managers and owners change it.
 */
export default function CategoryScreen({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton lines={14} />}>
      <Screen params={params} />
    </Suspense>
  )
}

async function Screen({ params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params
  const staff = await requireStaff('content.view', `/admin/categories/${encodeURIComponent(raw)}`)
  const id = Number(raw)
  if (!Number.isInteger(id) || id <= 0 || id > 2_147_483_647) notFound()
  const category = await getOfficeCategory(id)
  if (!category) notFound()
  const canEdit = can(staff.role, 'content.edit')
  const [links, menus, history] = await Promise.all([categoryLinks(category), category.path ? menuLinksTo(category.path) : Promise.resolve([]), listActions({ entity: 'category', entityId: id }, { limit: 30 })])
  const side = CATEGORY_SIDE_NAMES[category.side]
  const onShop = category.side !== 'unisex' && !category.hidden
  const productsHref = `/admin/products?category=${category.id}`

  return (
    <>
      <SiteScreenHeader
        section="categories"
        title={category.name}
        trail={[{ label: 'Categories', href: '/admin/categories' }, { label: `${category.name} (${side.toLowerCase()})` }]}
        shopHref={onShop ? category.path : null}
        status={category.side === 'unisex' ? <Chip tone="neutral">For women and men</Chip> : category.hidden ? <Chip tone="neutral">Hidden</Chip> : <Chip tone="positive">On the shop</Chip>}
        noLastChange
      />

      <AdminSection title="Name and description">
        <div className={styles.addressLine}>
          <span className={styles.muted}>Address</span>
          <span className={styles.address}>{category.path ?? 'No page of its own: its pieces show in the Women and Men collections at the same address.'}</span>
        </div>
        <p className={`${styles.note} ${styles.addressNote}`}>
          The address stays as it is: menus, pages and search engines link to it. The words beside the collection’s heading, and its shop-the-look row, are written in{' '}
          <Link href="/admin/site/collections">Site, Collections</Link>.
        </p>
        <CategoryDetailsForm
          key={category.id}
          id={category.id}
          side={category.side}
          value={{ name: category.name, description: category.description }}
          version={category.version}
          readOnly={canEdit ? null : 'You can see this category but not change it. Managers and owners can.'}
        />
      </AdminSection>

      {category.side === 'unisex' ? null : (
        <AdminSection title="On the shop">
          <div className={styles.stack}>
            {category.hidden ? (
              <>
                <p className={styles.note}>
                  Hidden. Its page at {category.path} answers “not found”, and it is left out of the {side} menu, Shop by category, search and the sitemap. Its products are still on sale on their own pages, in New
                  in, Sale and search.
                </p>
                {links.length ? (
                  <p className={styles.note} data-testid="hidden-category-links">
                    {links.length === 1 ? 'A link' : 'Links'} to it in the words of <PlaceLinks places={links} /> {links.length === 1 ? 'leads' : 'lead'} to “not found” while it is hidden. Change{' '}
                    {links.length === 1 ? 'that link' : 'those links'}, or show the category again.
                  </p>
                ) : null}
              </>
            ) : (
              <p className={styles.note}>
                On the shop at <a href={category.path!} target="_blank" rel="noopener" className={styles.inlineLink}>{category.path}<span className="visually-hidden"> (opens in a new tab)</span></a>
                {menus.length ? `, linked from ${menus.join(', ').replace(/, ([^,]*)$/, ' and $1')}` : ', not linked from the menus'}.
              </p>
            )}
            {canEdit ? (
              category.hidden ? (
                <ActionButton label="Show on the shop" pendingLabel="Showing it on the shop" action={setCategoryHiddenAction} hidden={{ id: String(category.id), hidden: 'false' }} variant="secondary" />
              ) : (
                <ConfirmDialog
                  title={`Hide ${category.name}?`}
                  confirmLabel={`Hide ${category.name}`}
                  pendingLabel="Hiding the category"
                  trigger={{ label: 'Hide from the shop', variant: 'secondary' }}
                  hidden={{ id: String(category.id), hidden: 'true' }}
                  action={setCategoryHiddenAction}
                >
                  <p>
                    Its page at {category.path} will answer “not found” at once, and it leaves the {side} menu, Shop by category, search and the sitemap. Its {countLabel(category.onSale, 'item')} stay on sale on
                    their own pages, in New in, Sale and search. Nothing is deleted: show it again at any time and everything comes back as it was.
                  </p>
                  {links.length ? <p>{placesSentence(links)} {links.length === 1 ? 'links' : 'link'} to it in the words of the page; those links will lead to “not found” while it is hidden.</p> : null}
                </ConfirmDialog>
              )
            ) : null}
          </div>
        </AdminSection>
      )}

      <AdminSection title="Products">
        <p className={styles.note}>
          {category.products === 0 ? `No product is in ${category.name} yet. Choose it as a product’s category in Products.` : `${countLabel(category.products, 'product')} ${category.products === 1 ? 'is' : 'are'} in ${category.name}, ${countLabel(category.onSale, 'item')} on sale in its collection.`}{' '}
          <Link href={category.products === 0 ? '/admin/products' : productsHref}>{category.products === 0 ? 'Open Products' : `See ${category.products === 1 ? 'it' : `the ${category.products}`} in Products`}</Link>
        </p>
      </AdminSection>

      {canEdit ? (
        <AdminSection title="Remove">
          {category.products > 0 ? (
            <p className={styles.note}>
              {category.name} cannot be removed while {countLabel(category.products, 'product')} {category.products === 1 ? 'is' : 'are'} in it. <Link href={productsHref}>Move {category.products === 1 ? 'it' : 'them'} to another category</Link> first, or hide it instead.
            </p>
          ) : links.length ? (
            <p className={styles.note}>
              {category.name} cannot be removed while {placesSentence(links)} {links.length === 1 ? 'links' : 'link'} to it. Change {links.length === 1 ? 'that link' : 'those links'} first, or hide it instead.
            </p>
          ) : (
            <CategoryRemoved id={category.id} name={category.name} version={category.version} path={category.path} menus={menus} />
          )}
        </AdminSection>
      ) : null}

      <div className={styles.history}>
        <Timeline
          heading="Changes"
          entries={history.map((entry) => ({ id: entry.id, at: entry.createdAt, title: entry.label, by: entry.staff.name }))}
          empty="No changes made in the office yet."
        />
      </div>
    </>
  )
}

/** "About us (page) and the women’s home page", each linked to where it is changed in the office. */
function PlaceLinks({ places }: { places: readonly Place[] }) {
  const unique = places.filter((place, index) => places.findIndex((p) => p.label === place.label) === index)
  return (
    <>
      {unique.map((place, index) => (
        <span key={place.label}>
          {index === 0 ? '' : index === unique.length - 1 ? ' and ' : ', '}
          <Link href={place.officeHref}>{place.label}</Link>
        </span>
      ))}
    </>
  )
}
