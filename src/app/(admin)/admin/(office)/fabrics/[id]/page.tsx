import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { countLabel } from '@/lib/admin-format'
import { rowIdIn } from '@/lib/ids'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { titleOf } from '@/server/admin/titles'
import { fabricFormValue, fabricWaits, getOfficeFabric, hiddenCategoriesOf } from '@/server/admin/site/fabrics'
import { fabricsSectionShown } from '@/server/fabric-places'
import { placesSentence, whereLinked } from '@/server/admin/site/usage'
import { AdminSection } from '@/ui/admin/AdminSection'
import { Chip } from '@/ui/admin/StatusChip'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import styles from '../../_catalogue/catalogue.module.css'
import { FabricVisibility } from '../../_catalogue/FabricVisibility'
import { WordHistory } from '../../_catalogue/WordHistory'
import { FabricEditor } from '../FabricEditor'
import { FabricRemoved } from './FabricRemoved'

/** Named in the browser tab, so several open at once can be told apart. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  return titleOf('fabric', (await params).id, 'Fabric', (name) => `${name}, fabric`)
}

/**
 * /admin/fabrics/<id>: one fabric's editor, the products made in it, Remove (only when none is)
 * and what was changed. Everyone in the office reads it; managers and owners change it.
 */
export default function FabricScreen({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton lines={16} />}>
      <Screen params={params} />
    </Suspense>
  )
}

async function Screen({ params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params
  const staff = await requireStaff('content.view', `/admin/fabrics/${encodeURIComponent(raw)}`)
  const id = rowIdIn(raw)
  if (id === null) notFound()
  const fabric = await getOfficeFabric(id)
  if (!fabric) notFound()
  const canEdit = can(staff.role, 'content.edit')
  const [links, section] = await Promise.all([whereLinked(`/fabrics/${fabric.slug}`), fabricsSectionShown()])
  const waits = fabricWaits(fabric, section)
  const hidden = fabric.hidden || waits !== null

  return (
    <>
      <SiteScreenHeader section="fabrics" title={fabric.name} trail={[{ label: 'Fabrics', href: '/admin/fabrics' }, { label: fabric.name }]} status={hidden ? <Chip tone="neutral">Hidden</Chip> : <Chip tone="positive">Visible</Chip>} shopHref={hidden ? null : `/fabrics/${fabric.slug}`} noLastChange />
      <AdminSection title="Details">
        <FabricEditor
          key={fabric.id}
          id={fabric.id}
          slug={fabric.slug}
          value={fabricFormValue(fabric)}
          version={fabric.version}
          taken={[]}
          canUpload={canEdit}
          readOnly={canEdit ? null : 'You can view this fabric. Only managers and owners can edit it.'}
        />
      </AdminSection>

      <AdminSection title="Visibility">
        <div className={styles.stack}>
          <p className={styles.note}>
            {fabric.hidden ? (
              `Hidden from the shop.${fabric.onSale ? ' Its products stay in the shop.' : ''}`
            ) : !section ? (
              <>
                Hidden, because the Fabrics section is hidden from the shop. To show it, open <Link href="/admin/site/fabrics">Site, Fabrics page</Link>.
              </>
            ) : fabric.hiddenWith.length ? (
              `Hidden, because its products are in ${hiddenCategoriesOf(fabric)} from the shop.`
            ) : (
              <>
                Visible to customers at <Link href={`/fabrics/${fabric.slug}`}>/fabrics/{fabric.slug}</Link>.
              </>
            )}
          </p>
          {canEdit ? <FabricVisibility fabric={fabric} waits={waits} /> : null}
        </div>
      </AdminSection>

      <AdminSection id="products-in-fabric" title="Products in this fabric">
        {fabric.products.length ? (
          <ul className={styles.note}>
            {fabric.products.map((p) => (
              <li key={p.slug}>
                <Link href={`/admin/products/${p.slug}`}>{p.name}</Link>
                {p.status === 'active' ? null : p.status === 'draft' ? ' (draft)' : ' (archived)'}
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.note}>No products in {fabric.name} yet. A product’s fabric is chosen in <Link href="/admin/products">Products</Link>.</p>
        )}
        <p className={styles.muted}>{countLabel(fabric.onSale, 'product')} in the shop.</p>
      </AdminSection>

      {canEdit ? (
        <AdminSection title="Remove">
          {fabric.products.length ? (
            <p className={styles.note}>
              {fabric.name} cannot be removed while {countLabel(fabric.products.length, 'product')} {fabric.products.length === 1 ? 'uses' : 'use'} it. Choose another fabric for {fabric.products.length === 1 ? 'it' : 'them'} first.
            </p>
          ) : links.length ? (
            <p className={styles.note}>
              {fabric.name} cannot be removed while {placesSentence(links)} {links.length === 1 ? 'links' : 'link'} to it. Change {links.length === 1 ? 'that link' : 'those links'} first.
            </p>
          ) : (
            <FabricRemoved id={fabric.id} name={fabric.name} slug={fabric.slug} version={fabric.version} />
          )}
        </AdminSection>
      ) : null}

      <WordHistory entity="fabric" entityId={fabric.slug} current={{ ...fabricFormValue(fabric) }} canEdit={canEdit} />
    </>
  )
}
