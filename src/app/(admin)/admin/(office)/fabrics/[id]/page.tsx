import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { countLabel } from '@/lib/admin-format'
import { listActions } from '@/server/admin/audit'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { fabricFormValue, getOfficeFabric } from '@/server/admin/site/fabrics'
import { placesSentence, whereLinked } from '@/server/admin/site/usage'
import { AdminSection } from '@/ui/admin/AdminSection'
import { Timeline } from '@/ui/admin/Timeline'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import styles from '../../_catalogue/catalogue.module.css'
import { FabricEditor } from '../FabricEditor'
import { FabricRemoved } from './FabricRemoved'

export const metadata: Metadata = { title: 'Fabric' }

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
  const id = Number(raw)
  if (!Number.isInteger(id) || id <= 0 || id > 2_147_483_647) notFound()
  const fabric = await getOfficeFabric(id)
  if (!fabric) notFound()
  const canEdit = can(staff.role, 'content.edit')
  const [links, history] = await Promise.all([whereLinked(`/fabrics/${fabric.slug}`), listActions({ entity: 'fabric', entityId: fabric.slug }, { limit: 30 })])

  return (
    <>
      <SiteScreenHeader section="fabrics" title={fabric.name} trail={[{ label: 'Fabrics', href: '/admin/fabrics' }, { label: fabric.name }]} shopHref={`/fabrics/${fabric.slug}`} noLastChange />
      <FabricEditor
        key={fabric.id}
        id={fabric.id}
        slug={fabric.slug}
        value={fabricFormValue(fabric)}
        version={fabric.version}
        taken={[]}
        canUpload={canEdit}
        readOnly={canEdit ? null : 'You can see this fabric but not change it. Managers and owners can.'}
      />

      <AdminSection title="Products made in it">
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
          <p className={styles.note}>No product is made in {fabric.name} yet. Choose it as a product’s fabric in <Link href="/admin/products">Products</Link>.</p>
        )}
        <p className={styles.muted}>{countLabel(fabric.onSale, 'item')} on sale.</p>
      </AdminSection>

      {canEdit ? (
        <AdminSection title="Remove">
          {fabric.products.length ? (
            <p className={styles.note}>
              {fabric.name} cannot be removed while {countLabel(fabric.products.length, 'product')} {fabric.products.length === 1 ? 'is' : 'are'} made in it. Choose another fabric for {fabric.products.length === 1 ? 'it' : 'them'} first.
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
