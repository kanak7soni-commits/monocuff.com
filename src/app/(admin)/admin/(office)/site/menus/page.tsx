import type { Metadata } from 'next'
import { Suspense } from 'react'
import { historyRows } from '@/lib/site/versions'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { loadDocumentEditor } from '@/server/admin/site/editor'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { MenusEditor } from './MenusEditor'
import { searchesThatFind } from '@/server/listing'
import { getShopScope } from '@/server/site/sides'

export const metadata: Metadata = { title: 'Menus and footer' }

/**
 * /admin/site/menus: the Women and Men navigation, the services column, the phone menu's links,
 * popular searches and the footer. Everyone in the office can see it; managers and owners change it.
 * Saved, the header (its static placeholder included), the phone menu, search and the footer show
 * it on the next page load.
 */
export default function MenusPage() {
  return (
    <>
      <SiteScreenHeader section="site-menus" />
      <Suspense fallback={<Skeleton lines={20} />}>
        <Editor />
      </Suspense>
    </>
  )
}

async function Editor() {
  const staff = await requireStaff('content.view', '/admin/site/menus')
  const [{ document, history, context }, scope] = await Promise.all([loadDocumentEditor('settings.menus'), getShopScope()])
  const canEdit = can(staff.role, 'content.edit')
  // A popular search that finds nothing in the shop as it is is not offered (spec/SIDES.md §4.6): say so here.
  const found = await searchesThatFind(document.value.popularSearches, scope)
  const notOffered = document.value.popularSearches.filter((s) => !found.includes(s)).map((s) => s.query.trim())
  return (
    <MenusEditor
      value={document.value}
      version={document.info.version}
      state={canEdit ? 'What you see here is on the shop. Saving puts your changes there at once.' : 'What you see here is on the shop.'}
      facts={context.facts}
      paths={context.paths}
      history={historyRows(history, document.info.version)}
      readOnly={canEdit ? null : 'You can see the menus and footer but not change them. Managers and owners can.'}
      closedSide={scope.closed}
      notOffered={notOffered}
    />
  )
}
