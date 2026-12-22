import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { countLabel } from '@/lib/admin-format'
import { listActions } from '@/server/admin/audit'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { categoryLinks, getOfficeCategory, menuLinksTo } from '@/server/admin/site/categories'
import { placesSentence, type Place } from '@/server/admin/site/usage'
import { AdminSection } from '@/ui/admin/AdminSection'
import { Chip } from '@/ui/admin/StatusChip'
import { Timeline } from '@/ui/admin/Timeline'
import { Button } from '@/ui/Button'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { CategoryVisibility } from '../../_catalogue/CategoryVisibility'
import styles from '../../_catalogue/catalogue.module.css'
import { CategoryDetailsForm } from '../CategoryForm'
import { CategoryRemoved } from './CategoryRemoved'

export const metadata: Metadata = { title: 'Category' }

/**
 * /admin/categories/<id>: one category: its name and description (saved at once), its address
 * (fixed), whether it is on the shop (show or hide the whole section, its products included), its
 * preview, its products, Remove (only when no product is in it) and what was changed. Everyone in
 * the office reads it; managers and owners change it.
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
  const onShop = !category.hidden
  const published = category.published.length
  const productsHref = `/admin/products?category=${category.id}`

  return (
    <>
      <SiteScreenHeader
        section="categories"
        title={category.name}
        trail={[{ label: 'Categories', href: '/admin/categories' }, { label: category.name }]}
        shopHref={onShop ? category.path : null}
        status={category.hidden ? <Chip tone="neutral">Hidden</Chip> : <Chip tone="positive">On the shop</Chip>}
        noLastChange
      />

      <AdminSection title="Name and description">
        <div className={styles.addressLine}>
          <span className={styles.muted}>Address</span>
          <span className={styles.address}>{category.path}</span>
        </div>
        <p className={`${styles.note} ${styles.addressNote}`}>
          The address stays as it is: menus, pages and search engines link to it. The words beside the collection’s heading, and its shop-the-look row, are written in{' '}
          <Link href="/admin/site/collections">Site, Collections</Link>.
        </p>
        <CategoryDetailsForm
          key={category.id}
          id={category.id}
          value={{ name: category.name, description: category.description }}
          version={category.version}
          readOnly={canEdit ? null : 'You can see this category but not change it. Managers and owners can.'}
        />
      </AdminSection>

      <AdminSection title="Show or hide">
        <div className={styles.stack}>
          {category.hidden ? (
            <p className={styles.note} data-testid="hidden-category-note">
              Hidden from the shop. Customers cannot see its page at {category.path}, its links or {published === 0 ? 'any product you publish in it' : published === 1 ? 'its product' : `its ${published} published products`}. Prepare it here for as long as you
              need, then show it: everything goes on the shop together.
            </p>
          ) : (
            <p className={styles.note}>
              On the shop at <a href={category.path!} target="_blank" rel="noopener" className={styles.inlineLink}>{category.path}<span className="visually-hidden"> (opens in a new tab)</span></a>
              {menus.length ? `, linked from ${menus.join(', ').replace(/, ([^,]*)$/, ' and $1')}` : ', not linked from the menus'}.
            </p>
          )}
          {links.length ? (
            <p className={styles.note} data-testid="category-links">
              Also linked from <PlaceLinks places={links} />. {category.hidden ? `${links.length === 1 ? 'That link is' : 'Those links are'} left out of the shop while the category is hidden.` : ''}
            </p>
          ) : null}
          <div className={styles.buttons}>
            {canEdit ? <CategoryVisibility category={category} /> : null}
            <Button href={`/admin/preview/collections/${category.side}/${category.slug}?from=category`} variant="text">
              Preview the page
            </Button>
          </div>
        </div>
      </AdminSection>

      <AdminSection title="Products">
        <p className={styles.note}>
          {category.products === 0
            ? `No product is in ${category.name} yet. To add one, choose ${category.name} as its category.`
            : `${countLabel(category.products, 'product')} ${category.products === 1 ? 'is' : 'are'} in ${category.name}, ${published === category.products ? (published === 1 ? 'and it is published' : 'all published') : `${published} published`}${category.hidden && published ? `. ${published === 1 ? 'It goes' : 'They go'} on sale when you show ${category.name}` : ''}.`}{' '}
          <Link href={category.products === 0 ? '/admin/products/new' : productsHref}>{category.products === 0 ? 'Add a product' : `Open ${category.products === 1 ? 'it' : `the ${category.products}`} in Products`}</Link>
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
          empty="Not changed in the office yet."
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
