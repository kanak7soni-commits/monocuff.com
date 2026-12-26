import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { istDay } from '@/lib/dates'
import { rowIdIn } from '@/lib/ids'
import { withFacts, type FactValues } from '@/lib/site/facts'
import { contentState, draftLine, historyRows } from '@/lib/site/versions'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { editorTitle, loadPageEditor } from '@/server/admin/site/written'
import { Chip } from '@/ui/admin/StatusChip'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../../_shell/SiteScreen'
import { PageEditor } from '../PageEditor'

/** The page's own title in the browser tab, so several open at once can be told apart. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  return { title: (await editorTitle('page', (await params).id)) ?? 'Page' }
}

/**
 * /admin/site/pages/<id>: one written page's editor. Everyone in the office can read it; managers
 * and owners change, publish, take off the shop and remove it. Read at request time inside
 * Suspense (the page, its versions, the facts and addresses, what links to it).
 */
export default function PageScreen({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton lines={16} />}>
      <Screen params={params} />
    </Suspense>
  )
}

async function Screen({ params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params
  const staff = await requireStaff('content.view', `/admin/site/pages/${encodeURIComponent(raw)}`)
  const id = rowIdIn(raw)
  if (id === null) notFound()
  const data = await loadPageEditor(id)
  if (!data) notFound()
  const { page, history, context, products, linkedFrom, addTo, credited } = data
  const canEdit = can(staff.role, 'content.edit')
  const title = withFacts(page.value.title, Object.fromEntries(context.facts.map((f) => [f.name, f.value])) as FactValues) || page.href
  const onShop = page.info.isPublished
  const standing = contentState(page.info)
  return (
    <>
      <SiteScreenHeader
        section="site-pages"
        title={title}
        trail={[{ label: 'Pages', href: '/admin/site/pages' }, { label: title }]}
        shopHref={onShop ? page.href : null}
        status={<Chip tone={standing.tone}>{standing.label}</Chip>}
        noLastChange
      />
      <PageEditor
        key={page.id}
        id={page.id}
        href={page.href}
        section={page.section}
        fixed={page.fixed}
        today={istDay()}
        credited={credited}
        value={page.value}
        version={page.info.version}
        state={draftLine(page.info)}
        hasDraft={page.info.hasDraft}
        scheduledAt={page.info.scheduledAt?.toISOString() ?? null}
        isPublished={page.info.isPublished}
        facts={context.facts}
        linkChoices={context.linkChoices}
        products={products}
        history={historyRows(history)}
        linkedFrom={linkedFrom}
        addTo={addTo}
        readOnly={canEdit ? null : 'You can view this page. Only managers and owners can edit it.'}
        staffId={staff.id}
        canUpload={canEdit}
      />
    </>
  )
}
