import type { Metadata } from 'next'
import { Suspense } from 'react'
import { JournalIndexView } from '@/app/(shop)/journal/JournalIndexView'
import { factValues, resolveFacts } from '@/lib/site/facts'
import { requireStaff } from '@/server/admin/session'
import { readDocument } from '@/server/admin/site/documents'
import { listStories } from '@/server/site'
import { readStoredSettings } from '@/server/site/stored'
import { PreviewFrame } from '@/ui/admin/PreviewFrame'
import { Skeleton } from '@/ui/Skeleton'

export const metadata: Metadata = { title: 'Preview' }

/** /admin/preview/journal: the journal page with its words' draft (journal.index) and the stories on the journal now. */
export default function JournalPreview() {
  return (
    <Suspense fallback={<Skeleton lines={12} />}>
      <Preview />
    </Suspense>
  )
}

async function Preview() {
  await requireStaff('content.view', '/admin/preview/journal')
  const [document, settings, stories] = await Promise.all([readDocument('journal.index'), readStoredSettings(), listStories()])
  const index = resolveFacts(document.value, factValues(settings))
  const current = !document.info.hasDraft
  return (
    <PreviewFrame what={current ? 'the journal' : 'the draft of the journal’s page'} current={current} backHref="/admin/site/journal/intro" shopHref="/journal">
      <JournalIndexView index={index} stories={stories} />
    </PreviewFrame>
  )
}
