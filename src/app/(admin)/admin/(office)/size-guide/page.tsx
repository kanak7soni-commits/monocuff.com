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
        These charts appear on <a href="/help/size-guide" target="_blank" rel="noopener">the size guide page<span className="visually-hidden"> (opens in a new tab)</span></a> and in the size guide on every product page,
        where the size finder also uses them. Edit the text around the charts in <Link href="/admin/site/pages">Site, Pages</Link> (Size guide). The standard columns are fixed; you can add measurements, such as collar,
        below each chart. New products start with the chart’s sizes, and the shop’s size filter lists sizes in the same order.
      </p>
      <SizeChartsEditor
        value={document.value}
        version={document.info.version}
        history={historyRows(history, document.info.version)}
        readOnly={canEdit ? null : 'You can view the size charts. Only managers and owners can edit them.'}
      />
    </>
  )
}
