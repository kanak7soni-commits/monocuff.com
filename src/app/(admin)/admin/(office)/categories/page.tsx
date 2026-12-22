import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { countLabel } from '@/lib/admin-format'
import { moveCategoryAction } from '@/app/actions/admin/site/categories'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { listOfficeCategories, type OfficeCategory } from '@/server/admin/site/categories'
import { AdminSection } from '@/ui/admin/AdminSection'
import { DataTable } from '@/ui/admin/DataTable'
import { Chip } from '@/ui/admin/StatusChip'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../_shell/SiteScreen'
import { CategoryVisibility } from '../_catalogue/CategoryVisibility'
import { MoveButtons } from '../_catalogue/MoveButtons'
import styles from '../_catalogue/catalogue.module.css'

export const metadata: Metadata = { title: 'Categories' }

const PATH = '/admin/categories'

/**
 * /admin/categories: the shop's categories (Oxford shirts, T-shirts…) in their order, shown or
 * hidden, with the published products in each. Everyone in the office reads it; managers and owners
 * add, change, reorder, show or hide (a whole section with its products, STITCHFORD.md §4.6) and
 * remove them. The words beside a collection's heading are written in Site, Collections.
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
  const rows = await listOfficeCategories()
  const canEdit = can(staff.role, 'content.edit')

  return (
    <>
      <div className={styles.lead}>
        <p className={styles.note}>
          The order here is the order of Shop by category and the menu’s category panel. The links in the menu itself are set in <Link href="/admin/site/menus">Menus and footer</Link>, and the words beside
          each collection’s heading in <Link href="/admin/site/collections">Collections</Link>.
          {canEdit ? null : ' You can see the categories but not change them. Managers and owners can.'}
        </p>
        {canEdit ? (
          <Button href={`${PATH}/new`} icon={<Icon name="plus" size={16} />}>
            Add a category
          </Button>
        ) : null}
      </div>
      <AdminSection
        title="Categories"
        description="Each category is a page of the shop with its own products. Hide one to take the whole section off the shop, its products included, and show it again whenever you are ready to sell it."
      >
        <DataTable<OfficeCategory>
          caption="Categories"
          rows={rows}
          rowKey={(row) => row.id}
          empty={<p className={styles.note}>No categories here yet.</p>}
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
            { key: 'path', header: 'Address', width: '20%', cell: (row) => <span className={styles.address}>{row.path}</span> },
            {
              key: 'state',
              header: 'On the shop',
              width: '16%',
              cell: (row) => (row.hidden ? <Chip tone="neutral">Hidden</Chip> : <Chip tone="positive">On the shop</Chip>),
            },
            { key: 'items', header: 'Published products', width: '14%', cell: (row) => countLabel(row.published.length, 'product') },
            ...(canEdit
              ? [
                  { key: 'visibility', header: 'Show or hide', cell: (row: OfficeCategory) => <CategoryVisibility category={row} compact /> },
                  {
                    key: 'order',
                    header: 'Order',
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
    </>
  )
}
