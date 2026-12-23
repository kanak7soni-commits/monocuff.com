import type { Metadata } from 'next'
import { Suspense } from 'react'
import { historyRows } from '@/lib/site/versions'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { loadDocumentEditor } from '@/server/admin/site/editor'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../_shell/SiteScreen'
import { FabricsIndexEditor } from './FabricsIndexEditor'

export const metadata: Metadata = { title: 'Fabrics page' }

/**
 * /admin/site/fabrics: the Fabrics page's own words (the fabrics.index document) and the switch for
 * the whole Fabrics section. The fabrics themselves are Catalogue, Fabrics.
 */
export default function FabricsPageScreen() {
  return (
    <Suspense fallback={<Skeleton lines={12} />}>
      <Screen />
    </Suspense>
  )
}

async function Screen() {
  const staff = await requireStaff('content.view', '/admin/site/fabrics')
  const { document, history, context } = await loadDocumentEditor('fabrics.index')
  const canEdit = can(staff.role, 'content.edit')
  return (
    <>
      <SiteScreenHeader section="site-fabrics" shopHref={document.published.shown ? undefined : null} />
      <FabricsIndexEditor
        value={document.value}
        version={document.info.version}
        facts={context.facts}
        linkChoices={context.linkChoices}
        history={historyRows(history)}
        readOnly={canEdit ? null : 'You can view the Fabrics page. Only managers and owners can edit it.'}
      />
    </>
  )
}
