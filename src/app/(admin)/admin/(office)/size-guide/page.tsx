import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { historyRows } from '@/lib/site/versions'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { chartUses, usedBy } from '@/server/admin/size-charts'
import { documentHistory, readDocument } from '@/server/admin/site/documents'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../_shell/SiteScreen'
import styles from '../_catalogue/catalogue.module.css'
import { SizeChartsEditor } from './SizeChartsEditor'

export const metadata: Metadata = { title: 'Size guide' }

/**
 * /admin/size-guide: the size charts of shirts and T-shirts and those the owner adds for other
 * garments (the `size-charts` document). Everyone in the office
 * reads it; managers and owners change it and restore an earlier version. New products start with
 * its sizes. The words of the size guide page around the chart are in Site, Pages.
 */
export default function SizeGuideScreen() {
  return (
    <>
      <SiteScreenHeader section="size-guide" />
      <Suspense fallback={<Skeleton lines={20} />}>
        <Editor />
      </Suspense>
    </>
  )
}

async function Editor() {
  const staff = await requireStaff('content.view', '/admin/size-guide')
  const [document, history, uses] = await Promise.all([readDocument('size-charts'), documentHistory('size-charts'), chartUses()])
  const canEdit = can(staff.role, 'content.edit')
  return (
    <>
      <p className={styles.note}>
        These charts appear on <a href="/help/size-guide" target="_blank" rel="noopener">the size guide page<span className="visually-hidden"> (opens in a new tab)</span></a> and in the size guide on product pages,
        where the size finder also uses them. Edit the text around the charts in <Link href="/admin/site/pages">Site, Pages</Link> (Size guide). You can add measurements, such as collar,
        below each chart.
      </p>
      <p className={styles.note}>
        Garment measurements on a product page are the product’s own, so a change to these charts does not change them. Edit them in the product’s details in <Link href="/admin/products">Products</Link>,
        under Garment measurements, or use Fill from the size chart there.
      </p>
      <SizeChartsEditor
        value={document.value}
        version={document.info.version}
            history={historyRows(history)}
            uses={Object.fromEntries(Object.entries(uses).map(([key, use]) => [key, usedBy(use)]))}
        readOnly={canEdit ? null : 'You can view the size charts. Only managers and owners can edit them.'}
      />
    </>
  )
}
