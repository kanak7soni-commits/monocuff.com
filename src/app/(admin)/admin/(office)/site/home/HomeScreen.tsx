import { Suspense } from 'react'
import { draftLine, historyRows } from '@/lib/site/versions'
import type { Side } from '@/lib/sides'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { loadBandsEditor, loadHomeEditor } from '@/server/admin/site/home-editors'
import { readStoredSettings } from '@/server/site/stored'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { BandsEditor } from './BandsEditor'
import { HomeEditor } from './HomeEditor'

/*
 * The editors of Site, Home pages: /admin/site/home/men (the home page: the shop sells men only)
 * and /bands. Each says what it
 * changes on the shop and links to it (SiteScreenHeader); the editor reads the document, its
 * versions, the facts, the site's addresses, the products and stories its picks name at request
 * time, inside Suspense. Everyone in the office can read them; managers and owners change them.
 */

const READ_ONLY = 'You can see the home pages but not change them. Managers and owners can.'

export const HOME_TITLES: Record<Side, string> = { women: 'Second home page', men: 'Home page' }

export function HomeScreen({ side }: { side: Side }) {
  return (
    <>
      <SiteScreenHeader section="site-home" title={HOME_TITLES[side]} trail={[{ label: 'Home pages', href: '/admin/site/home' }, { label: HOME_TITLES[side] }]} shopHref="/" />
      <Suspense fallback={<Skeleton lines={14} />}>
        <SideEditor side={side} />
      </Suspense>
    </>
  )
}

async function SideEditor({ side }: { side: Side }) {
  const staff = await requireStaff('content.view', `/admin/site/home/${side}`)
  const [data, settings] = await Promise.all([loadHomeEditor(side), readStoredSettings()])
  const canEdit = can(staff.role, 'content.edit')
  return (
    <HomeEditor
      side={side}
      value={data.document.value}
      version={data.document.info.version}
      state={draftLine(data.document.info)}
      hasDraft={data.document.info.hasDraft}
      facts={data.context.facts}
      paths={data.context.paths}
      products={data.products}
      shownProducts={data.shownProducts}
      stories={data.stories}
      season={settings.store.season}
      storeName={settings.store.name}
      bandsHasDraft={data.bandsHasDraft}
      history={historyRows(data.history, data.document.info.version)}
      readOnly={canEdit ? null : READ_ONLY}
      canUpload={canEdit}
    />
  )
}

export function BandsScreen() {
  return (
    <>
      <SiteScreenHeader section="site-home" title="Gifting and atelier bands" trail={[{ label: 'Home pages', href: '/admin/site/home' }, { label: 'Gifting and atelier bands' }]} shopHref="/#home-gifts" />
      <Suspense fallback={<Skeleton lines={14} />}>
        <Bands />
      </Suspense>
    </>
  )
}

async function Bands() {
  const staff = await requireStaff('content.view', '/admin/site/home/bands')
  const { document, history, context } = await loadBandsEditor()
  const canEdit = can(staff.role, 'content.edit')
  return (
    <BandsEditor
      value={document.value}
      version={document.info.version}
      state={draftLine(document.info)}
      hasDraft={document.info.hasDraft}
      facts={context.facts}
      paths={context.paths}
      history={historyRows(history, document.info.version)}
      readOnly={canEdit ? null : READ_ONLY}
      canUpload={canEdit}
    />
  )
}
