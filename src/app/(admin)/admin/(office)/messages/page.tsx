import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { sendMessageAction, sendWaitingAction } from '@/app/actions/admin/messages'
import { SECRET_TEMPLATES, countLabel, formatStamp } from '@/lib/admin-format'
import { CHANNEL_LABELS, MESSAGE_STATES, MESSAGE_STATE_LABELS, MESSAGE_TEMPLATES, messageName, recipientLabel, templateLabel } from '@/lib/admin-messages'
import { oneOf, pageParam, param, type SearchParamsRecord } from '@/lib/admin-query'
import { keptFor } from '@/lib/retention'
import { offersWhatsapp } from '@/lib/site/settings'
import { MESSAGE_CHANNELS, MESSAGE_PAGE_SIZE, listMessages, mobilesOf, sendingStatus, sentTemplates, type MessageRow } from '@/server/admin/messages'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { getSettings } from '@/server/site'
import { ActionButton } from '@/ui/admin/ActionButton'
import { MessageTools } from '@/ui/admin/CustomerMessage'
import { DataTable } from '@/ui/admin/DataTable'
import { MessageBody } from '@/ui/admin/MessageBody'
import { MessageStatus } from '@/ui/admin/MessageStatus'
import { FilterSearch, FilterSelect, FiltersBar } from '@/ui/admin/FiltersBar'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Pagination } from '@/ui/admin/Pagination'
import { Chip } from '@/ui/admin/StatusChip'
import { Button } from '@/ui/Button'
import { Notice } from '@/ui/Notice'
import { Skeleton } from '@/ui/Skeleton'
import styles from './messages.module.css'

export const metadata: Metadata = { title: 'Messages' }

const PATH = '/admin/messages'
const PROVIDERS = '/admin/messages/providers'

/**
 * /admin/messages: every SMS, WhatsApp message and email written to customers and still kept
 * (src/lib/retention.ts), newest first, with its text, where it stands and a button to send it again.
 * One-time sign-in codes are never shown.
 */
export default function MessagesPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      <PageHeader
        title="Messages"
        description={`Messages to customers, newest first. They are kept for ${keptFor('messages')}.`}
        actions={
          <>
            <Button href="/admin/messages/wording" variant="secondary">
              Wording
            </Button>
            <Button href={PROVIDERS} variant="secondary">
              Providers
            </Button>
          </>
        }
      />
      <Suspense>
        <SendingNotice />
      </Suspense>
      <Suspense fallback={<Skeleton lines={10} />}>
        <MessagesList searchParams={searchParams} />
      </Suspense>
    </>
  )
}

/** What staff should know before reading the list: nothing is being sent, or some messages are held up at the provider. */
async function SendingNotice() {
  const staff = await requireStaff('messages.view', PATH)
  const { channels, held } = await sendingStatus()
  if (channels.every((c) => !c.provider)) {
    return (
      <Notice tone="info" title="Messages are not being sent." className={styles.notice}>
        No email, SMS or WhatsApp provider is connected. Messages are saved here. Once a provider is connected, new messages are sent, and you can send earlier ones from this page.{' '}
        <Link href={PROVIDERS}>{can(staff.role, 'settings.edit') ? 'How to connect email' : 'View providers'}</Link>
      </Notice>
    )
  }
  if (!held) return null
  return (
    <Notice tone="info" title={`${countLabel(held.messages, 'message')} ${held.messages === 1 ? 'has' : 'have'} not been sent yet.`} className={styles.notice}>
      {held.problem} The next attempt is automatic.
      {can(staff.role, 'messages.send') ? (
        <div className={styles.noticeAction}>
          <ActionButton label="Send now" pendingLabel="Sending" action={sendWaitingAction} hidden={{}} variant="secondary" />
        </div>
      ) : null}
    </Notice>
  )
}

/** A mobile number, or an email address that breaks after its @ rather than in the middle of a word. */
function Recipient({ value }: { value: string }) {
  const label = recipientLabel(value)
  const at = label.indexOf('@')
  return (
    <span className={styles.recipient}>
      {at > 0 ? (
        <>
          {label.slice(0, at + 1)}
          <wbr />
          {label.slice(at + 1)}
        </>
      ) : (
        label
      )}
    </span>
  )
}

async function MessagesList({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  const staff = await requireStaff('messages.view', PATH)
  const params = await searchParams
  const q = param(params, 'q')
  const channel = oneOf(params, 'channel', MESSAGE_CHANNELS)
  const used = await sentTemplates()
  const known = [...new Set([...MESSAGE_TEMPLATES.map((t) => t.value as string), ...used])]
  const template = oneOf(params, 'template', known)
  const state = oneOf(params, 'state', MESSAGE_STATES)
  const page = pageParam(params)
  const { rows, total } = await listMessages({ q, channel, template, state, page })
  const now = new Date()
  const whatsapp = offersWhatsapp(await getSettings())
  // An email opens in WhatsApp to the number of the customer with that address.
  const mobiles = whatsapp ? await mobilesOf(rows.filter((m) => m.channel === 'email').map((m) => m.recipient)) : new Map<string, string>()
  const mobileOf = (m: MessageRow) => (m.channel === 'email' ? (mobiles.get(m.recipient.toLowerCase()) ?? null) : m.recipient)
  const active = [q, channel, template, state].filter(Boolean).length
  const send = can(staff.role, 'messages.send') ? sendMessageAction : undefined

  return (
    <>
      <FiltersBar action={PATH} label="Filter messages" active={active} className={styles.filters}>
        <FilterSearch name="q" label="Search" hint="Mobile number, email address, order or return number, or message text" defaultValue={q} />
        <FilterSelect name="channel" label="Channel" options={MESSAGE_CHANNELS.map((c) => ({ value: c, label: CHANNEL_LABELS[c] }))} defaultValue={channel} />
        <FilterSelect name="template" label="Message" options={known.map((t) => ({ value: t, label: templateLabel(t) }))} defaultValue={template} />
        <FilterSelect name="state" label="Status" options={MESSAGE_STATES.map((s) => ({ value: s, label: MESSAGE_STATE_LABELS[s] }))} defaultValue={state} />
      </FiltersBar>
      <DataTable<MessageRow>
        caption={active ? 'Messages matching the filters' : 'Messages'}
        rows={rows}
        rowKey={(m) => m.id}
        columns={[
          {
            key: 'message',
            header: 'Message',
            phone: 'title',
            cell: (m) => (
              <span className={styles.message}>
                <span className={styles.title}>{templateLabel(m.template)}</span>
                {m.subject ? <span className={styles.subject}>{m.subject}</span> : null}
                <MessageBody body={m.body} />
                {SECRET_TEMPLATES.has(m.template) ? null : <MessageTools text={m.body} name={messageName(m)} mobile={whatsapp ? mobileOf(m) : null} />}
              </span>
            ),
          },
          { key: 'channel', header: 'Channel', cell: (m) => <Chip tone="neutral">{CHANNEL_LABELS[m.channel]}</Chip> },
          { key: 'to', header: 'To', cell: (m) => <Recipient value={m.recipient} /> },
          { key: 'written', header: 'Created', cell: (m) => formatStamp(m.createdAt, now) },
          { key: 'status', header: 'Status', width: '15rem', cell: (m) => <MessageStatus message={m} now={now} send={send} /> },
        ]}
        empty={
          active ? (
            <>
              No messages match these filters. <Link href={PATH}>Show all messages</Link>
            </>
          ) : (
            'No messages yet.'
          )
        }
      />
      <Pagination page={page} pageSize={MESSAGE_PAGE_SIZE} total={total} path={PATH} params={params} noun={['message', 'messages']} />
    </>
  )
}
