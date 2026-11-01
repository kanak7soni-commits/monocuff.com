import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { withFacts, type FactValues } from '@/lib/site/facts'
import { draftLine, historyRows } from '@/lib/site/versions'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { loadStoryEditor } from '@/server/admin/site/written'
import { Chip } from '@/ui/admin/StatusChip'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../../_shell/SiteScreen'
import { StoryEditor } from '../StoryEditor'

export const metadata: Metadata = { title: 'Story' }

/**
 * /admin/site/journal/<id>: one journal story's editor. Everyone in the office can read it;
 * managers and owners change, publish, take off the journal and remove it.
 */
export default function StoryScreen({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton lines={16} />}>
      <Screen params={params} />
    </Suspense>
  )
}

async function Screen({ params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params
  const staff = await requireStaff('content.view', `/admin/site/journal/${encodeURIComponent(raw)}`)
  const id = Number(raw)
  if (!Number.isInteger(id) || id <= 0) notFound()
  const data = await loadStoryEditor(id)
  if (!data) notFound()
  const { story, history, context, products, stories, linkedFrom, state } = data
  const canEdit = can(staff.role, 'content.edit')
  const title = withFacts(story.value.title, Object.fromEntries(context.facts.map((f) => [f.name, f.value])) as FactValues) || story.slug
  const onShop = story.info.isPublished
  return (
    <>
      <SiteScreenHeader
        section="site-journal"
        title={title}
        trail={[{ label: 'Journal', href: '/admin/site/journal' }, { label: title }]}
        shopHref={onShop ? `/journal/${story.slug}` : null}
        status={<Chip tone={onShop ? (story.info.hasDraft ? 'attention' : 'positive') : 'neutral'}>{onShop ? (story.info.hasDraft ? 'On the journal, draft waiting' : 'On the journal') : 'Not on the journal'}</Chip>}
        noLastChange
      />
      <StoryEditor
        key={story.id}
        id={story.id}
        slug={story.slug}
        value={story.value}
        version={story.info.version}
        state={draftLine(story.info)}
        hasDraft={story.info.hasDraft}
        isPublished={story.info.isPublished}
        facts={context.facts}
        paths={context.paths}
        products={products}
        stories={stories}
        history={historyRows(history, story.info.version)}
        linkedFrom={linkedFrom}
        shopState={state}
        readOnly={canEdit ? null : 'You can read this story but not change it. Managers and owners can.'}
        canUpload={canEdit}
      />
    </>
  )
}
