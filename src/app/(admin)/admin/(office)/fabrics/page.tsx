import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { Suspense } from 'react'
import { moveFabricAction } from '@/app/actions/admin/site/fabrics'
import { countLabel } from '@/lib/admin-format'
import { editorialImage } from '@/lib/images'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { fabricWaits, hiddenCategoriesOf, listOfficeFabrics, type OfficeFabric } from '@/server/admin/site/fabrics'
import { AdminSection } from '@/ui/admin/AdminSection'
import { DataTable } from '@/ui/admin/DataTable'
import { Chip } from '@/ui/admin/StatusChip'
import { Button } from '@/ui/Button'
import { Icon } from '@/ui/Icon'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../_shell/SiteScreen'
import { FabricVisibility } from '../_catalogue/FabricVisibility'
import { MoveButtons } from '../_catalogue/MoveButtons'
import styles from '../_catalogue/catalogue.module.css'
import fabricStyles from './fabrics.module.css'
import { hiddenFabricLine } from '@/lib/admin-sides'
import { fabricsSectionShown } from '@/server/fabric-places'
import { getShopScope } from '@/server/site/sides'

export const metadata: Metadata = { title: 'Fabrics' }

const PATH = '/admin/fabrics'

/**
 * /admin/fabrics: every fabric in its order (the order of /fabrics, Shop by fabric and the menus'
 * fabric column), with its swatch, its address and the items made in it. Everyone in the office
 * reads it; managers and owners add, change, reorder and remove fabrics.
 */
export default function FabricsScreen() {
  return (
    <>
      <SiteScreenHeader section="fabrics" />
      <Suspense fallback={<Skeleton lines={12} />}>
        <FabricsList />
      </Suspense>
    </>
  )
}

async function FabricsList() {
  const staff = await requireStaff('content.view', PATH)
  const [rows, scope, section] = await Promise.all([listOfficeFabrics(), getShopScope(), fabricsSectionShown()])
  // A fabric only the closed side's pieces use is hidden with it (spec/SIDES.md §9, §20.7).
  const hiddenWith = (row: OfficeFabric) => (scope.closed && row.activeSides.length === 1 && row.activeSides[0] === scope.closed ? scope.closed : null)
  /** Hidden itself, or with the section or the categories of its products. */
  const isHidden = (row: OfficeFabric) => row.hidden || fabricWaits(row, section) !== null
  const canEdit = can(staff.role, 'content.edit')
  return (
    <>
      <div className={styles.lead}>
        <p className={styles.note}>
          A product’s fabric is chosen in <Link href="/admin/products">Products</Link>. A fabric with no products in the shop keeps its page, without the product count and the “Used for” line. {section ? 'The Fabrics page has its own title and words in ' : 'The Fabrics section is hidden from the shop. To show it, open '}
          <Link href="/admin/site/fabrics">Site, Fabrics page</Link>.
          {canEdit ? null : ' You can view fabrics. Only managers and owners can edit them.'}
        </p>
        {canEdit ? (
          <Button href={`${PATH}/new`} icon={<Icon name="plus" size={16} />}>
            Add fabric
          </Button>
        ) : null}
      </div>
      <AdminSection title="Fabrics" description={`${countLabel(rows.length, 'fabric')}, shown in this order in the shop.`}>
        <DataTable<OfficeFabric>
          caption="Fabrics"
          rows={rows}
          isMuted={isHidden}
          rowKey={(row) => row.id}
          empty={<p className={styles.note}>No fabrics yet.</p>}
          columns={[
            {
              key: 'name',
              header: 'Fabric',
              width: '26%',
              phone: 'title',
              cell: (row) => {
                const image = editorialImage(row.swatch)
                return (
                  <span className={fabricStyles.named}>
                    <Image src={image.src} width={image.width} height={image.height} alt="" sizes="48px" className={fabricStyles.thumb} />
                    <Link href={`${PATH}/${row.id}`} className={styles.name}>
                      {row.name}
                    </Link>
                  </span>
                )
              },
            },
            { key: 'address', header: 'Web address', width: '20%', cell: (row) => <span className={styles.address}>/fabrics/{row.slug}</span> },
            { key: 'state', header: 'Visibility', width: '14%', cell: (row) => (isHidden(row) ? <Chip tone="neutral">Hidden</Chip> : <Chip tone="positive">Visible</Chip>) },
            {
              key: 'items',
              header: 'Products in the shop',
              width: '14%',
              cell: (row) => {
                const closed = hiddenWith(row)
                const reason = closed ? hiddenFabricLine(closed) : row.hiddenWith.length ? `Its products are in ${hiddenCategoriesOf(row)}.` : null
                return reason ? <span className={styles.muted}>{reason}</span> : countLabel(row.onSale, 'product')
              },
            },
            ...(canEdit
              ? [
                  { key: 'visibility', header: 'Show or hide', cell: (row: OfficeFabric) => <FabricVisibility fabric={row} waits={fabricWaits(row, section)} compact /> },
                  {
                    key: 'order',
                    header: 'Position',
                    cell: (row: OfficeFabric) => {
                      const index = rows.indexOf(row)
                      return <MoveButtons name={row.name} first={index === 0} last={index === rows.length - 1} action={moveFabricAction} hidden={{ id: String(row.id) }} />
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
