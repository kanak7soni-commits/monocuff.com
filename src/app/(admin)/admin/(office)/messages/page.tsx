import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { formatStamp } from '@/lib/admin-format'
import { CHANNEL_LABELS, MESSAGE_TEMPLATES, recipientLabel, templateLabel } from '@/lib/admin-messages'
import { oneOf, pageParam, param, type SearchParamsRecord } from '@/lib/admin-query'
import { MESSAGE_CHANNELS, MESSAGE_PAGE_SIZE, MESSAGE_STATES, listMessages, sentTemplates, type MessageRow } from '@/server/admin/messages'
import { requireStaff } from '@/server/admin/session'
import { DataTable } from '@/ui/admin/DataTable'
import { MessageBody } from '@/ui/admin/MessageBody'
import { FilterSearch, FilterSelect, FiltersBar } from '@/ui/admin/FiltersBar'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Pagination } from '@/ui/admin/Pagination'
import { Chip, StatusChip } from '@/ui/admin/StatusChip'
import { Notice } from '@/ui/Notice'
import { Skeleton } from '@/ui/Skeleton'
import styles from './messages.module.css'

export const metadata: Metadata = { title: 'Messages' }

const PATH = '/admin/messages'

/**
 * /admin/messages: the outbox, newest first. Every SMS, WhatsApp message and email written to
 * customers, with its text, so staff can see what a customer was told while no provider is
 * connected. One-time sign-in codes are never shown.
 */
export default function MessagesPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  return (
    <>
      <PageHeader title="Messages" description="Every message written to customers, newest first, with what it said." />
      <Suspense fallback={<Skeleton lines={10} />}>
        <MessagesList searchParams={searchParams} />
      </Suspense>
    </>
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
  await requireStaff('messages.view', PATH)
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
  const active = [q, channel, template, state].filter(Boolean).length
  const waiting = rows.some((m) => !m.sentAt)

  return (
    <>
      {waiting ? (
        <Notice tone="info" title="Not sent yet.">
          No SMS, WhatsApp or email provider is connected, so messages are kept here. Each is sent once a provider is set up.
        </Notice>
      ) : null}
      <FiltersBar action={PATH} label="Filter messages" active={active} className={styles.filters}>
        <FilterSearch name="q" label="Search" hint="Mobile number, email address, order or return number, or words in the message" defaultValue={q} />
        <FilterSelect name="channel" label="Channel" options={MESSAGE_CHANNELS.map((c) => ({ value: c, label: CHANNEL_LABELS[c] }))} defaultValue={channel} />
        <FilterSelect name="template" label="Message" options={known.map((t) => ({ value: t, label: templateLabel(t) }))} defaultValue={template} />
        <FilterSelect name="state" label="Status" options={[{ value: 'waiting', label: 'Not sent yet' }, { value: 'sent', label: 'Sent' }]} defaultValue={state} />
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
              </span>
            ),
          },
          { key: 'channel', header: 'Channel', cell: (m) => <Chip tone="neutral">{CHANNEL_LABELS[m.channel]}</Chip> },
          { key: 'to', header: 'To', cell: (m) => <Recipient value={m.recipient} /> },
          { key: 'written', header: 'Written', cell: (m) => formatStamp(m.createdAt, now) },
          { key: 'status', header: 'Status', cell: (m) => <StatusChip kind="message" status={m.sentAt ? 'sent' : 'waiting'} /> },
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
