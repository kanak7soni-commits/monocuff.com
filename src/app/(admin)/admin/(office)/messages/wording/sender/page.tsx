import type { Metadata } from 'next'
import { Suspense } from 'react'
import { EMAIL_SETTINGS_LABEL } from '@/lib/site/messages'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Skeleton } from '@/ui/Skeleton'
import { loadWording, WORDING_PATH } from '../load'
import { NotInUse } from '../NotInUse'
import { SenderEditor } from './SenderEditor'

export const metadata: Metadata = { title: EMAIL_SETTINGS_LABEL }

/**
 * /admin/messages/wording/sender: what every email shares: the name it comes from, where a reply goes, its
 * closing words and the line at its foot. Everyone in the office can read it; managers and owners change it.
 */
export default function SenderScreen() {
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Messages', href: '/admin/messages' }, { label: 'Wording', href: WORDING_PATH }, { label: EMAIL_SETTINGS_LABEL }]}
        title={EMAIL_SETTINGS_LABEL}
        description="Who every email comes from, where replies go and how every email ends."
      />
      <Suspense fallback={<Skeleton lines={14} />}>
        <Editor />
      </Suspense>
    </>
  )
}

async function Editor() {
  const { screen, published, samples } = await loadWording(`${WORDING_PATH}/sender`)
  return (
    <>
      <NotInUse published={published} part="emails" />
      <SenderEditor screen={screen} sample={samples['order-confirmed']} />
    </>
  )
}
