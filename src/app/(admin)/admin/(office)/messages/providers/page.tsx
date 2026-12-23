import type { Metadata } from 'next'
import { Suspense } from 'react'
import { sendTestEmailAction } from '@/app/actions/admin/messages'
import { CHANNEL_LABELS, type MessageChannel } from '@/lib/admin-messages'
import { sendingStatus, type ChannelStatus } from '@/server/admin/messages'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { getSettings } from '@/server/site'
import { ActionButton } from '@/ui/admin/ActionButton'
import { AdminSection } from '@/ui/admin/AdminSection'
import { KeyValue } from '@/ui/admin/KeyValue'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Skeleton } from '@/ui/Skeleton'
import styles from '../messages.module.css'

export const metadata: Metadata = { title: 'Message providers' }

/**
 * /admin/messages/providers: the service that sends each channel's messages, or what customers miss
 * while it has none, a test of the email provider, and how one is connected. A provider's key is a
 * secret of the hosting, never a setting of the office.
 */
export default function ProvidersPage() {
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Messages', href: '/admin/messages' }, { label: 'Providers' }]}
        title="Providers"
        description="The services that deliver emails, SMS and WhatsApp messages to customers."
      />
      <Suspense fallback={<Skeleton lines={8} />}>
        <Providers />
      </Suspense>
    </>
  )
}

/** What a channel without a provider means for customers. */
const WITHOUT: Record<MessageChannel, string> = {
  email: 'Sign-in codes, order confirmations and other emails are saved in Messages and are not sent.',
  sms: 'Sign-in codes and order updates by SMS are saved in Messages and are not sent.',
  whatsapp: 'Order updates by WhatsApp are saved in Messages and are not sent.',
}
/** SMS without a provider while emails are sent: they take its place. */
const BY_EMAIL_INSTEAD = 'Until it is connected, customers sign in with a code sent to their email address, and order updates are sent by email only.'

function describe({ channel, provider, name, from, replyTo }: ChannelStatus, emailConnected: boolean): string {
  if (!provider) return channel === 'sms' && emailConnected ? BY_EMAIL_INSTEAD : WITHOUT[channel]
  return from ? `Sent by ${provider} from ${name}, ${from}. Replies go to ${replyTo}.` : `Sent by ${provider}.`
}

async function Providers() {
  const staff = await requireStaff('messages.view', '/admin/messages/providers')
  const [{ channels }, settings] = await Promise.all([sendingStatus(), getSettings()])
  const connected = (channel: MessageChannel) => channels.some((c) => c.channel === channel && c.provider)
  const domain = settings.contact.clientServices.email.split('@')[1]!
  return (
    <>
      <AdminSection title="Connections">
        <KeyValue items={channels.map((c) => ({ label: CHANNEL_LABELS[c.channel], value: c.provider ? 'Connected' : 'Not connected', hint: describe(c, connected('email')) }))} />
        {connected('email') && can(staff.role, 'messages.send') ? (
          <div className={styles.test}>
            <ActionButton label="Send a test email" pendingLabel="Sending" action={sendTestEmailAction} hidden={{}} variant="secondary" />
            <p>To {staff.email}</p>
          </div>
        ) : null}
      </AdminSection>
      {!connected('email') && can(staff.role, 'settings.edit') ? (
        <AdminSection title="How to connect email">
          <ol className={styles.steps}>
            <li>
              Create an account with Resend (resend.com) and add {domain} under Domains. Add the DNS records it lists at the company the domain was bought from.
            </li>
            <li>Under API keys, create a key with the permission “Sending access”.</li>
            <li>
              Ask a developer to set these environment variables in the shop’s hosting (on Vercel: Settings, Environment Variables), then deploy the shop again: <code>MESSAGE_PROVIDER</code> as{' '}
              <code>resend</code>, <code>RESEND_API_KEY</code> as the key, and <code>EMAIL_FROM</code> as the address emails should come from, such as orders@{domain}.
            </li>
            <li>Return to this page and send a test email.</li>
          </ol>
        </AdminSection>
      ) : null}
      {!connected('sms') && !connected('whatsapp') && can(staff.role, 'settings.edit') ? (
        <AdminSection title="SMS and WhatsApp">
          <p className={styles.about}>
            India’s mobile operators deliver an SMS only from a registered business, in wording they have approved (DLT registration). WhatsApp sends only message templates it has approved. Register the business with
            an SMS provider first; a developer then connects the provider to the shop.
          </p>
        </AdminSection>
      ) : null}
    </>
  )
}
