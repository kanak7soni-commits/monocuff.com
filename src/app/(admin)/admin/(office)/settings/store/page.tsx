import type { Metadata } from 'next'
import { Suspense } from 'react'
import { siteUrl } from '@/lib/metadata'
import { storeToForm } from '@/lib/site/settings-forms'
import { editorContext } from '@/server/admin/site/editor'
import { can } from '@/server/admin/permissions'
import { sampleData } from '@/server/admin/sample-data'
import { requireStaff } from '@/server/admin/session'
import { clearSampleDataAction } from '@/app/actions/admin/customers'
import { AdminSection } from '@/ui/admin/AdminSection'
import { ConfirmDialog } from '@/ui/admin/ConfirmDialog'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { loadSettingsScreen } from '../_form/load'
import { StoreEditor } from './StoreEditor'
import styles from './store.module.css'

export const metadata: Metadata = { title: 'Store details' }

/**
 * /admin/settings/store: the store's name, wordmark, logo and icon, the office's name, the home
 * page's title and description in search results, the picture for shared links, the codes for
 * Google and Meta and the season. Everyone in the office can see it; only owners change it. Saved, it is on every page of the shop at once.
 */
export default function StoreDetailsPage() {
  return (
    <>
      <SiteScreenHeader section="settings-store" />
      <Suspense fallback={<Skeleton lines={14} />}>
        <Editor />
      </Suspense>
      <Suspense fallback={null}>
        <SampleData />
      </Suspense>
    </>
  )
}

/** The orders and customers a new shop is loaded with, for owners to clear; gone once they are. */
async function SampleData() {
  const staff = await requireStaff('content.view', '/admin/settings/store')
  const samples = can(staff.role, 'settings.edit') ? await sampleData() : null
  if (!samples) return null
  return (
    <AdminSection id="sample-data" className={styles.samples} title="Sample data" description={`The shop was set up with sample data for trying the office: ${samples}. Clear it before real sales start.`}>
      <ConfirmDialog
        title="Clear the sample orders and customers?"
        confirmLabel="Clear sample data"
        pendingLabel="Clearing"
        action={clearSampleDataAction}
        trigger={{ label: 'Clear the sample orders and customers', variant: 'secondary' }}
      >
        {`This removes ${samples}, with their returns, refunds, reviews and messages. It cannot be undone. Products and all other orders are kept.`}
      </ConfirmDialog>
    </AdminSection>
  )
}

async function Editor() {
  const [screen, { facts }] = await Promise.all([loadSettingsScreen('store', '/admin/settings/store', ['name', 'season']), editorContext()])
  return (
    <StoreEditor
      fields={storeToForm(screen.document.value)}
      version={screen.document.info.version}
      state={screen.state}
      history={screen.history}
      readOnly={screen.readOnly}
      stated={screen.stated}
      canUpload={screen.canUpload}
      facts={facts}
      address={siteUrl().replace(/^https?:\/\//, '')}
    />
  )
}
