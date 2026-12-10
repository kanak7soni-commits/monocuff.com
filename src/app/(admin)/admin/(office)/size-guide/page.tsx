import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { historyRows } from '@/lib/site/versions'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { documentHistory, readDocument } from '@/server/admin/site/documents'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../_shell/SiteScreen'
import styles from '../_catalogue/catalogue.module.css'
import { SizeChartsEditor } from './SizeChartsEditor'

export const metadata: Metadata = { title: 'Size guide' }

/**
 * /admin/size-guide: the shirt size chart (the `size-charts` document). Everyone in the office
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
  const [document, history] = await Promise.all([readDocument('size-charts'), documentHistory('size-charts')])
  const canEdit = can(staff.role, 'content.edit')
  return (
    <>
      <p className={styles.note}>
        The chart on <a href="/help/size-guide" target="_blank" rel="noopener">the size guide page<span className="visually-hidden"> (opens in a new tab)</span></a> and in the size guide on every product page,
        with its size finder. The words around the chart are written in <Link href="/admin/site/pages">Site, Pages</Link> (Size guide). The chart keeps its own columns, because the size finder and the line
        under the size buttons read them; add measurements of your own, such as the collar, under it. A new product starts with the chart’s sizes, in its order, and the size filter on the shop lists sizes in that order.
      </p>
      <SizeChartsEditor
        value={document.value}
        version={document.info.version}
        history={historyRows(history, document.info.version)}
        readOnly={canEdit ? null : 'You can see the size charts but not change them. Managers and owners can.'}
      />
    </>
  )
}
