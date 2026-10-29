import type { Metadata } from 'next'
import { SectionPlaceholder } from '../_shell/SectionPlaceholder'

export const metadata: Metadata = { title: 'Messages' }

/** /admin/messages: provisional until the messages section is built (it replaces this file). */
export default function MessagesPage() {
  return (
    <SectionPlaceholder
      title="Messages"
      permission="messages.view"
      path="/admin/messages"
      description="What customers were sent by email, SMS and WhatsApp."
    />
  )
}
