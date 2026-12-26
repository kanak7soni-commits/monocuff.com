import type { Metadata } from 'next'
import { Suspense } from 'react'
import { istDay } from '@/lib/dates'
import { requireStaff } from '@/server/admin/session'
import { blankStory, loadNewStoryEditor } from '@/server/admin/site/written'
import { getStoryGroundsLeftOut } from '@/server/site/dye-book'
import { Skeleton } from '@/ui/Skeleton'
import { FreshVisit } from '@/ui/useWhenHidden'
import { SiteScreenHeader } from '../../../_shell/SiteScreen'
import { StoryEditor } from '../StoryEditor'

export const metadata: Metadata = { title: 'Add story' }

/**
 * /admin/site/journal/new: writes a new journal story in the same editor as every story; the first
 * Save draft (or Publish) adds it and moves to its own screen. Managers and owners only.
 */
export default function NewStoryScreen() {
  return (
    <>
      <SiteScreenHeader section="site-journal" title="Add story" trail={[{ label: 'Journal', href: '/admin/site/journal' }, { label: 'Add story' }]} shopHref={null} noLastChange />
      <Suspense fallback={<Skeleton lines={16} />}>
        <Screen />
      </Suspense>
    </>
  )
}

async function Screen() {
  const staff = await requireStaff('content.edit', '/admin/site/journal/new')
  const [{ context, stories, state, kinds }, groundsLeftOut] = await Promise.all([loadNewStoryEditor(), getStoryGroundsLeftOut()])
  const today = istDay()
  return (
    <FreshVisit>
      <StoryEditor
        id={null}
        slug={null}
        value={blankStory(today, kinds[0]!)}
        version={0}
        state="New story. Not visible to customers until it is published."
        hasDraft={false}
        scheduledAt={null}
        isPublished={false}
        facts={context.facts}
        linkChoices={context.linkChoices}
        products={{}}
        stories={stories}
        kinds={kinds}
        history={[]}
        linkedFrom={[]}
        shopState={state}
        groundsLeftOut={groundsLeftOut}
        readOnly={null}
        staffId={staff.id}
        canUpload
      />
    </FreshVisit>
  )
}
