import type { Metadata } from 'next'
import { Suspense } from 'react'
import { draftLine, historyRows } from '@/lib/site/versions'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { loadHomeEditor } from '@/server/admin/site/home-editors'
import { readStoredSettings } from '@/server/site/stored'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { HomeEditor } from './HomeEditor'

export const metadata: Metadata = { title: 'Home page' }

const READ_ONLY = 'You can view the home page. Only managers and owners can edit it.'

/**
 * /admin/site/home: everything on the home page, on one screen with one draft and one history (the
 * shop sells men only, so its home page is the men's document, home.men). The editor reads the
 * document, its versions, the facts, the site's addresses, and the products, stories, fabrics and
 * categories it can name at request time, inside Suspense. Everyone in the office can read it;
 * managers and owners change it.
 */
export default function HomePageScreen() {
  return (
    <>
      <SiteScreenHeader section="site-home" />
      <Suspense fallback={<Skeleton lines={14} />}>
        <Editor />
      </Suspense>
    </>
  )
}

async function Editor() {
  const staff = await requireStaff('content.view', '/admin/site/home')
  const [data, settings] = await Promise.all([loadHomeEditor('men'), readStoredSettings()])
  const canEdit = can(staff.role, 'content.edit')
  return (
    <HomeEditor
      side="men"
      value={data.document.value}
      version={data.document.info.version}
      state={draftLine(data.document.info)}
      hasDraft={data.document.info.hasDraft}
      scheduledAt={data.document.info.scheduledAt?.toISOString() ?? null}
      facts={data.context.facts}
      linkChoices={data.context.linkChoices}
      products={data.products}
      stories={data.stories}
      season={settings.store.season}
      fabrics={data.fabrics}
      categories={data.categories}
      history={historyRows(data.history)}
      readOnly={canEdit ? null : READ_ONLY}
      staffId={staff.id}
      canUpload={canEdit}
    />
  )
}
