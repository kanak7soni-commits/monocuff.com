import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { countLabel } from '@/lib/admin-format'
import { moveCategoryAction } from '@/app/actions/admin/site/categories'
import { moveCollectionAction } from '@/app/actions/admin/site/collections'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { linksOfCategories, listOfficeCategories, type OfficeCategory } from '@/server/admin/site/categories'
import { listStandingCollections, type OfficeStandingCollection } from '@/server/admin/site/collections'
import { listPickedCollections, type OfficePickedCollection } from '@/server/admin/site/picked-collections'
import { getShopStatus } from '@/server/shop-status'
import { AdminSection } from '@/ui/admin/AdminSection'
import { DataTable } from '@/ui/admin/DataTable'
import { Chip } from '@/ui/admin/StatusChip'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../_shell/SiteScreen'
import { CategoryVisibility } from '../_catalogue/CategoryVisibility'
import { CollectionVisibility } from '../_catalogue/CollectionVisibility'
import { MoveButtons } from '../_catalogue/MoveButtons'
import styles from '../_catalogue/catalogue.module.css'

export const metadata: Metadata = { title: 'Categories' }

const PATH = '/admin/categories'

/**
 * /admin/categories: the shop's categories (Oxford shirts, T-shirts…) in their order, shown or
 * hidden, with the published products in each. Everyone in the office reads it; managers and owners
 * add, change, reorder, show or hide (a whole section with its products, STITCHFORD.md §4.6) and
 * remove them. The hand-picked collections follow, then New in, Sale and All products, shown or hidden the same way. The words beside a collection's heading are written in Site, Collections.
 */
export default function CategoriesScreen() {
  return (
    <>
      <SiteScreenHeader section="categories" />
      <Suspense fallback={<Skeleton lines={14} />}>
        <CategoriesList />
      </Suspense>
    </>
  )
}

async function CategoriesList() {
  const staff = await requireStaff('content.view', PATH)
  const [rows, picked, standing, shop] = await Promise.all([listOfficeCategories(), listPickedCollections(), listStandingCollections(), getShopStatus()])
  const links = await linksOfCategories(rows)
  const canEdit = can(staff.role, 'content.edit')

  return (
    <>
      <div className={styles.lead}>
        <p className={styles.note}>
          Categories appear in this order in the menu and in Shop by category. Edit menu links in <Link href="/admin/site/menus">Menus and footer</Link>, and collection introductions in{' '}
          <Link href="/admin/site/collections">Collections</Link>.
          {canEdit ? null : ' You can view categories. Only managers and owners can edit them.'}
        </p>
        {canEdit ? (
          <Button href={`${PATH}/new`} icon={<Icon name="plus" size={16} />}>
            Add category
          </Button>
        ) : null}
      </div>
      <AdminSection
        title="Categories"
        description="Each category has its own page in the shop. Hiding a category also hides its products, and you can show it again at any time."
      >
        <DataTable<OfficeCategory>
          caption="Categories"
          rows={rows}
          rowKey={(row) => row.id}
          empty={<p className={styles.note}>No categories yet.</p>}
          isMuted={(row) => row.hidden}
          columns={[
            {
              key: 'name',
              header: 'Category',
              width: '22%',
              phone: 'title',
              cell: (row) => (
                <Link href={`${PATH}/${row.id}`} className={styles.name}>
                  {row.name}
                </Link>
              ),
            },
            { key: 'path', header: 'Web address', width: '20%', cell: (row) => <span className={styles.address}>{row.path}</span> },
            {
              key: 'state',
              header: 'Visibility',
              width: '16%',
              cell: (row) => (row.hidden ? <Chip tone="neutral">Hidden</Chip> : <Chip tone="positive">Visible</Chip>),
            },
            { key: 'items', header: 'Published products', width: '14%', cell: (row) => countLabel(row.published.length, 'product') },
            ...(canEdit
              ? [
                  { key: 'visibility', header: 'Show or hide', cell: (row: OfficeCategory) => <CategoryVisibility category={row} links={links.get(row.path ?? '') ?? []} shopOpen={shop.mode === 'open'} compact /> },
                  {
                    key: 'order',
                    header: 'Position',
                    cell: (row: OfficeCategory) => {
                      const index = rows.indexOf(row)
                      return <MoveButtons name={row.name} first={index === 0} last={index === rows.length - 1} action={moveCategoryAction} hidden={{ id: String(row.id) }} />
                    },
                  },
                ]
              : []),
          ]}
        />
      </AdminSection>
      <AdminSection
        title="Hand-picked collections"
        description="Pages of products you choose from any category, such as The Office Edit. They are listed after the categories."
        actions={
          canEdit ? (
            <Button href={`${PATH}/new-collection`} variant="secondary" icon={<Icon name="plus" size={16} />}>
              Add hand-picked collection
            </Button>
          ) : undefined
        }
      >
        <DataTable<OfficePickedCollection>
          caption="Hand-picked collections"
          rows={picked}
          rowKey={(row) => row.slug}
          empty={<p className={styles.note}>No hand-picked collections yet.</p>}
          isMuted={(row) => row.hidden}
          columns={[
            {
              key: 'name',
              header: 'Collection',
              width: '22%',
              phone: 'title',
              cell: (row) => (
                <Link href={`/admin/site/collections${row.path}`} className={styles.name}>
                  {row.name}
                </Link>
              ),
            },
            { key: 'path', header: 'Web address', width: '20%', cell: (row) => <span className={styles.address}>{row.path}</span> },
            { key: 'state', header: 'Visibility', width: '16%', cell: (row) => (row.hidden ? <Chip tone="neutral">Hidden</Chip> : <Chip tone="positive">Visible</Chip>) },
            { key: 'items', header: 'Published products', width: '14%', cell: (row) => countLabel(row.products, 'product') },
            ...(canEdit
              ? [
                  { key: 'visibility', header: 'Show or hide', cell: (row: OfficePickedCollection) => <CollectionVisibility collection={row} compact /> },
                  {
                    key: 'order',
                    header: 'Position',
                    cell: (row: OfficePickedCollection) => {
                      const index = picked.indexOf(row)
                      return <MoveButtons name={row.name} first={index === 0} last={index === picked.length - 1} action={moveCollectionAction} hidden={{ slug: row.slug }} />
                    },
                  },
                ]
              : []),
          ]}
        />
      </AdminSection>
      <AdminSection title="New in, Sale and All products" description="These collections bring together products from every category. Open one to rename it or to put its products in order.">
        <DataTable<OfficeStandingCollection>
          caption="New in, Sale and All products"
          rows={standing}
          rowKey={(row) => row.slug}
          isMuted={(row) => row.hidden}
          columns={[
            {
              key: 'name',
              header: 'Collection',
              width: '22%',
              phone: 'title',
              cell: (row) => (
                <Link href={`/admin/site/collections${row.path}`} className={styles.name}>
                  {row.name}
                </Link>
              ),
            },
            { key: 'path', header: 'Web address', width: '20%', cell: (row) => <span className={styles.address}>{row.path}</span> },
            { key: 'state', header: 'Visibility', width: '16%', cell: (row) => (row.hidden ? <Chip tone="neutral">Hidden</Chip> : <Chip tone="positive">Visible</Chip>) },
            { key: 'items', header: 'Products', width: '14%', cell: (row) => countLabel(row.products, 'product') },
            ...(canEdit ? [{ key: 'visibility', header: 'Show or hide', cell: (row: OfficeStandingCollection) => <CollectionVisibility collection={row} compact /> }] : []),
          ]}
        />
      </AdminSection>
    </>
  )
}
