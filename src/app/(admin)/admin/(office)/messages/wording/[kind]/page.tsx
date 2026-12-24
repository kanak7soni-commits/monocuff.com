import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { isMessageKind, isMessageOn, isReworded, messageKind, messagesNotInUse } from '@/lib/site/messages'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Chip } from '@/ui/admin/StatusChip'
import { Skeleton } from '@/ui/Skeleton'
import { loadWording, WORDING_PATH } from '../load'
import { NotInUse } from '../NotInUse'
import { MessageEditor } from './MessageEditor'

/** Named in the browser tab, so several open at once can be told apart. */
export async function generateMetadata({ params }: { params: Promise<{ kind: string }> }): Promise<Metadata> {
  const { kind } = await params
  return { title: isMessageKind(kind) ? `${messageKind(kind).label}, wording` : 'Message wording' }
}

/**
 * /admin/messages/wording/order-confirmed: the words of one message with a preview of it, and whether it
 * is sent. Everyone in the office can read it; managers and owners change it.
 */
export default function MessageScreen({ params }: { params: Promise<{ kind: string }> }) {
  return (
    <Suspense fallback={<Skeleton lines={14} />}>
      <Screen params={params} />
    </Suspense>
  )
}

async function Screen({ params }: { params: Promise<{ kind: string }> }) {
  const { kind: key } = await params
  const { screen, published, samples } = await loadWording(`${WORDING_PATH}/${encodeURIComponent(key)}`)
  if (!isMessageKind(key)) notFound()
  const kind = messageKind(key)
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Messages', href: '/admin/messages' }, { label: 'Wording', href: WORDING_PATH }, { label: kind.label }]}
        title={kind.label}
        description={kind.when}
        status={
          <>
            {messagesNotInUse(published).includes(key) ? <Chip tone="attention">Original in use</Chip> : isReworded(published, key) ? <Chip tone="positive">Changed</Chip> : null}
            {isMessageOn(published, key) ? null : <Chip tone="neutral">Off</Chip>}
          </>
        }
      />
      <NotInUse published={published} part={key} />
      <MessageEditor kindKey={key} screen={screen} sample={samples[key]} />
    </>
  )
}
