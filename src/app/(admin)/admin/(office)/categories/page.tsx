import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { countLabel } from '@/lib/admin-format'
import { CATEGORY_SIDE_NAMES, type CategorySide } from '@/lib/site/catalogue'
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
import { MoveButtons } from '../_catalogue/MoveButtons'
import styles from '../_catalogue/catalogue.module.css'
import { categoriesOffLine, notOnShopLine } from '@/lib/admin-sides'
import { getShopScope } from '@/server/site/sides'

export const metadata: Metadata = { title: 'Categories' }

const PATH = '/admin/categories'

const SIDE_LINES: Record<CategorySide, string> = {
  women: 'The categories of the Women menu’s panels, the Women home page’s Shop by category, and search. Each is a collection at /women/ and its address.',
  men: 'The categories of the Men menu’s panels, the Men home page’s Shop by category, and search. Each is a collection at /men/ and its address.',
  unisex: 'Pieces for women and men, such as the Driving Gloves, belong to these. They have no page of their own: their pieces show in the Women and Men collections at the same address.',
}

/**
 * /admin/categories: each side's categories in their order, shown or hidden, with the items each
 * collection holds. Everyone in the office reads it; managers and owners add, change, reorder, hide
 * and remove them. The words beside a collection's heading are written in Site, Collections.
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
  const [rows, scope] = await Promise.all([listOfficeCategories(), getShopScope()])
  const canEdit = can(staff.role, 'content.edit')

  return (
    <>
      <div className={styles.lead}>
        <p className={styles.note}>
          The order here is the order of Shop by category and the menus’ category panels. The links in the Women and Men menus themselves are set in{' '}
          <Link href="/admin/site/menus">Menus and footer</Link>, and the words beside each collection’s heading in <Link href="/admin/site/collections">Collections</Link>.
          {canEdit ? null : ' You can see the categories but not change them. Managers and owners can.'}
        </p>
        {canEdit ? (
          <Button href={`${PATH}/new`} icon={<Icon name="plus" size={16} />}>
            Add a category
          </Button>
        ) : null}
      </div>
      {(['women', 'men', 'unisex'] as const).map((side) => {
        const list = rows.filter((row) => row.side === side)
        if (side === 'unisex' && !list.length) return null
        return (
          <AdminSection key={side} title={CATEGORY_SIDE_NAMES[side]} description={SIDE_LINES[side]}>
            {side === scope.closed ? (
              // A side that is off keeps its categories, editable, off the shop (spec/SIDES.md §20.1).
              <p className={styles.note}>
                {categoriesOffLine(scope.closed).text} <Link href="/admin/sides">{categoriesOffLine(scope.closed).link}</Link>
              </p>
            ) : null}
            <DataTable<OfficeCategory>
              caption={`${CATEGORY_SIDE_NAMES[side]} categories`}
              rows={list}
              rowKey={(row) => row.id}
              empty={<p className={styles.note}>No categories here yet.</p>}
              isMuted={(row) => row.hidden}
              columns={[
                {
                  key: 'name',
                  header: 'Category',
                  width: '28%',
                  phone: 'title',
                  cell: (row) => (
                    <Link href={`${PATH}/${row.id}`} className={styles.name}>
                      {row.name}
                    </Link>
                  ),
                },
                { key: 'path', header: 'Address', width: '24%', cell: (row) => <span className={styles.address}>{row.path ?? 'No page of its own'}</span> },
                {
                  key: 'state',
                  header: 'On the shop',
                  width: '18%',
                  cell: (row) =>
                    side === 'unisex' ? (
                      <span className={styles.muted}>{scope.only ? `In the ${scope.only === 'men' ? 'Men' : 'Women'} collections` : 'In both sides’ collections'}</span>
                    ) : side === scope.closed ? (
                      <span className={styles.muted}>{notOnShopLine(scope.closed)}</span>
                    ) : row.hidden ? (
                      <Chip tone="neutral">Hidden</Chip>
                    ) : (
                      <Chip tone="positive">On the shop</Chip>
                    ),
                },
                { key: 'items', header: 'Items on sale', width: '14%', cell: (row) => countLabel(row.onSale, 'item') },
                ...(canEdit
                  ? [
                      {
                        key: 'order',
                        header: 'Order',
                        cell: (row: OfficeCategory) => {
                          const index = list.indexOf(row)
                          return <MoveButtons name={row.name} first={index === 0} last={index === list.length - 1} action={moveCategoryAction} hidden={{ id: String(row.id) }} />
                        },
                      },
                    ]
                  : []),
              ]}
            />
          </AdminSection>
        )
      })}
    </>
  )
}
