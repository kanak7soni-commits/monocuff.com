import type { Metadata } from 'next'
import { Suspense } from 'react'
import { requireStaff } from '@/server/admin/session'
import { blankStory, loadNewStoryEditor } from '@/server/admin/site/written'
import { Skeleton } from '@/ui/Skeleton'
import { SiteScreenHeader } from '../../../_shell/SiteScreen'
import { StoryEditor } from '../StoryEditor'

export const metadata: Metadata = { title: 'Add a story' }

/**
 * /admin/site/journal/new: writes a new journal story in the same editor as every story; the first
 * Save draft (or Publish) adds it and moves to its own screen. Managers and owners only.
 */
export default function NewStoryScreen() {
  return (
    <>
      <SiteScreenHeader section="site-journal" title="Add a story" trail={[{ label: 'Journal', href: '/admin/site/journal' }, { label: 'Add a story' }]} shopHref={null} noLastChange />
      <Suspense fallback={<Skeleton lines={16} />}>
        <Screen />
      </Suspense>
    </>
  )
}

async function Screen() {
  await requireStaff('content.edit', '/admin/site/journal/new')
  const { context, stories, state } = await loadNewStoryEditor()
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  return (
    <StoryEditor
      id={null}
      slug={null}
      value={blankStory(today, stories[0]?.slug ?? '')}
      version={0}
      state="A new story: not on the journal until you publish it."
      hasDraft={false}
      isPublished={false}
      facts={context.facts}
      paths={context.paths}
      products={{}}
      stories={stories}
      history={[]}
      linkedFrom={[]}
      shopState={state}
      readOnly={null}
      canUpload
    />
  )
}
