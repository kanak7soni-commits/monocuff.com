import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { rowIdIn } from '@/lib/ids'
import { withFacts, type FactValues } from '@/lib/site/facts'
import { contentState, draftLine, historyRows } from '@/lib/site/versions'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { editorTitle, loadStoryEditor } from '@/server/admin/site/written'
import { getStoryGroundsLeftOut } from '@/server/site/dye-book'
import { Chip } from '@/ui/admin/StatusChip'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../../_shell/SiteScreen'
import { StoryEditor } from '../StoryEditor'

/** The story's own title in the browser tab, so several open at once can be told apart. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  return { title: (await editorTitle('story', (await params).id)) ?? 'Story' }
}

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
  const id = rowIdIn(raw)
  if (id === null) notFound()
  const [data, groundsLeftOut] = await Promise.all([loadStoryEditor(id), getStoryGroundsLeftOut()])
  if (!data) notFound()
  const { story, history, context, products, stories, linkedFrom, state, kinds, journalShown } = data
  const canEdit = can(staff.role, 'content.edit')
  const title = withFacts(story.value.title, Object.fromEntries(context.facts.map((f) => [f.name, f.value])) as FactValues) || story.slug
  const onShop = story.info.isPublished && journalShown
  const standing = contentState(story.info)
  return (
    <>
      <SiteScreenHeader
        section="site-journal"
        title={title}
        trail={[{ label: 'Journal', href: '/admin/site/journal' }, { label: title }]}
        shopHref={onShop ? `/journal/${story.slug}` : null}
        status={<Chip tone={standing.tone}>{standing.label}</Chip>}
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
        scheduledAt={story.info.scheduledAt?.toISOString() ?? null}
        isPublished={story.info.isPublished}
        facts={context.facts}
        linkChoices={context.linkChoices}
        products={products}
        stories={stories}
        kinds={kinds}
        history={historyRows(history)}
        linkedFrom={linkedFrom}
        shopState={state}
        groundsLeftOut={groundsLeftOut}
        readOnly={canEdit ? null : 'You can view this story. Only managers and owners can edit it.'}
        staffId={staff.id}
        canUpload={canEdit}
      />
    </>
  )
}
