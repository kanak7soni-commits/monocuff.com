import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { CHANNEL_LABELS } from '@/lib/admin-messages'
import { CHOSEN, compose, EMAIL_SETTINGS_LABEL, isMessageOn, isReworded, MESSAGE_GROUPS, MESSAGE_KINDS, messageEnds, messagePartLabel, messagesNotInUse, messageSender, type MessageKind } from '@/lib/site/messages'
import { getSettings } from '@/server/site'
import { AdminSection } from '@/ui/admin/AdminSection'
import { DataTable } from '@/ui/admin/DataTable'
import { KeyValue } from '@/ui/admin/KeyValue'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Chip } from '@/ui/admin/StatusChip'
import { Notice } from '@/ui/Notice'
import { Skeleton } from '@/ui/Skeleton'
import { loadWording, WORDING_PATH } from './load'
import styles from './wording.module.css'

export const metadata: Metadata = { title: 'Message wording' }

/**
 * /admin/messages/wording: every message the shop sends to customers, by group, with when it is sent, its
 * channels, whether its words are the owner's and whether it is sent, each opening its editor; and what
 * every email shares (its sender, closing words and foot line). One document holds them all, so one
 * draft: the list says what it changes. Everyone in the office can read it.
 */
export default function MessageWordingPage() {
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Messages', href: '/admin/messages' }, { label: 'Wording' }]}
        title="Message wording"
        description="The wording of the emails, SMS and WhatsApp messages sent to customers, and which of them are sent."
      />
      <Suspense fallback={<Skeleton lines={14} />}>
        <Wording />
      </Suspense>
    </>
  )
}

const groupId = (group: string) => group.toLowerCase().replace(/ /g, '-')

async function Wording() {
  const [{ screen, published, samples }, settings] = await Promise.all([loadWording(), getSettings()])
  const { waiting, readOnly, state, hasDraft, scheduledAt, shop, whatsapp } = screen
  const { name, replyTo } = messageSender(published, settings)
  const ends = messageEnds(published)
  const store = samples['account-closed'].email
  const channels = (kind: MessageKind) => kind.channels.filter((channel) => channel !== 'whatsapp' || whatsapp).map((channel) => CHANNEL_LABELS[channel])
  const notInUse = messagesNotInUse(published)
  const waitingChip = <Chip tone="attention">{scheduledAt ? 'Scheduled' : 'Unpublished changes'}</Chip>
  return (
    <>
      <div className={styles.lead}>
        <p className={styles.note}>
          {readOnly ?? 'Open a message to edit its wording or to switch it off. Publishing one message also publishes the changes saved for the others.'}
        </p>
        {notInUse.length ? (
          <Notice tone="error" title="Some of your wording is not in use.">
            The original wording is sent instead for {notInUse.map(messagePartLabel).join(', ')}. Correct your text there and publish it again.
          </Notice>
        ) : null}
        {hasDraft ? (
          <Notice tone="info" title={scheduledAt ? 'Scheduled changes.' : 'Unpublished changes.'}>
            {state} {waiting.length ? `Changed: ${waiting.map(messagePartLabel).join(', ')}.` : 'The draft matches the published version.'}
            {readOnly ? null : ' To publish or discard the draft, open any message.'}
          </Notice>
        ) : null}
        <nav aria-label="On this screen">
          <ul className={styles.parts}>
            {MESSAGE_GROUPS.map((group) => (
              <li key={group}>
                <a href={`#${groupId(group)}`}>{group}</a>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <AdminSection
        title={EMAIL_SETTINGS_LABEL}
        description="Used in every email."
        actions={
          <Link href={`${WORDING_PATH}/sender`}>
            {readOnly ? 'View' : 'Edit'}
            <span className="visually-hidden"> {EMAIL_SETTINGS_LABEL.toLowerCase()}</span>
          </Link>
        }
      >
        <KeyValue
          items={[
            { label: 'From', value: `${name}, ${shop.from}` },
            { label: 'Reply address', value: replyTo },
            { label: 'Closing words', value: <span className={styles.lines}>{compose(ends.signOff, store)}</span> },
            { label: 'Line at the foot', value: compose(ends.footer, store) },
          ]}
        />
        {waiting.includes('emails') ? <p className={styles.waiting}>{waitingChip}</p> : null}
      </AdminSection>

      {MESSAGE_GROUPS.map((group) => (
        <AdminSection key={group} title={group} id={groupId(group)} className={styles.group}>
          <DataTable<MessageKind>
            caption={`${group}: messages`}
            rows={MESSAGE_KINDS.filter((kind) => kind.group === group)}
            rowKey={(kind) => kind.key}
            isMuted={(kind) => !isMessageOn(published, kind.key)}
            columns={[
              {
                key: 'message',
                header: 'Message',
                width: '50%',
                phone: 'title',
                cell: (kind) => (
                  <span className={styles.kind}>
                    <Link href={`${WORDING_PATH}/${kind.key}`} className={styles.name}>
                      {kind.label}
                    </Link>
                    <span className={styles.when}>{kind.when}</span>
                  </span>
                ),
              },
              { key: 'channels', header: 'Channels', width: '19%', cell: (kind) => channels(kind).join(', ') },
              {
                key: 'wording',
                header: 'Wording',
                width: '17%',
                cell: (kind) =>
                  notInUse.includes(kind.key) ? <Chip tone="attention">Original in use</Chip> : waiting.includes(kind.key) ? waitingChip : isReworded(published, kind.key) ? <Chip tone="positive">Changed</Chip> : <span className={styles.muted}>Original</span>,
              },
              {
                key: 'sent',
                header: 'Sent',
                cell: (kind) => (kind.always !== null ? <span className={styles.muted}>{kind.always === CHOSEN ? 'When you choose' : 'Always'}</span> : isMessageOn(published, kind.key) ? 'On' : <Chip tone="neutral">Off</Chip>),
              },
            ]}
          />
        </AdminSection>
      ))}

      <p className={styles.note}>
        The notices sent to the office about new orders, returns, refunds and sizes that sell out are chosen in <Link href="/admin/settings/notices">Settings, Office notices</Link>.
      </p>
    </>
  )
}
