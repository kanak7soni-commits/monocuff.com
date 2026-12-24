import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { acknowledgeComplaintAction, addComplaintNoteAction } from '@/app/actions/admin/complaints'
import { formatStamp } from '@/lib/admin-format'
import { inSentence, istDateTimeValue } from '@/lib/admin-orders'
import { acknowledgeBy, answerBy, answerDue, channelLabel, complaintDue, complaintSeen, complaintState, isComplaintNumber } from '@/lib/complaints'
import { offersWhatsapp } from '@/lib/site/settings'
import { isReached } from '@/lib/updates'
import { formatMobile } from '@/server/auth'
import { getComplaint } from '@/server/admin/complaints'
import { messagesAbout } from '@/server/admin/messages'
import { can } from '@/server/admin/permissions'
import { requireStaff } from '@/server/admin/session'
import { complaintReach } from '@/server/customer-reach'
import { reaches } from '@/server/senders'
import { getSettings } from '@/server/site'
import { ActionButton } from '@/ui/admin/ActionButton'
import { AdminSection } from '@/ui/admin/AdminSection'
import { KeyValue } from '@/ui/admin/KeyValue'
import { NoteForm } from '@/ui/admin/NoteForm'
import { NoteList } from '@/ui/admin/NoteList'
import { PageHeader } from '@/ui/admin/PageHeader'
import { Stamp } from '@/ui/admin/Stamp'
import { Timeline } from '@/ui/admin/Timeline'
import { Notice } from '@/ui/Notice'
import { Skeleton } from '@/ui/Skeleton'
import { Typeset } from '@/ui/Typeset'
import { MessagesSection } from '../../orders/[number]/parts'
import { AnswerComplaint, ComplaintForm } from '../ComplaintDialogs'
import { ComplaintChip } from '../ComplaintChip'
import styles from '../complaints.module.css'

/** Named in the browser tab, so several open at once can be told apart. */
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { number } = await params
  return { title: isComplaintNumber(number) ? `Complaint ${number}` : 'Complaint' }
}

type Params = Promise<{ number: string }>
const CRUMB = { label: 'Complaints', href: '/admin/complaints' }

/**
 * /admin/complaints/<number>: one complaint in the customer's words, its two due dates, the next
 * step (acknowledge, then answer), the messages sent about it, notes and its history.
 */
export default function ComplaintPage({ params }: { params: Params }) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Complaint" breadcrumbs={[CRUMB, { label: 'Complaint' }]} />
          <Skeleton lines={10} />
        </>
      }
    >
      <Complaint params={params} />
    </Suspense>
  )
}

async function Complaint({ params }: { params: Params }) {
  const { number } = await params
  const staff = await requireStaff('complaints.view', `/admin/complaints/${encodeURIComponent(number)}`)
  const [c, settings] = await Promise.all([getComplaint(number), getSettings()])
  if (!c) notFound()
  const now = new Date()
  const state = complaintState(c)
  const due = complaintDue(c, now)
  const messages = await messagesAbout(c.number, [c.email, c.mobile].filter((to): to is string => Boolean(to)))
  const mayAnswer = can(staff.role, 'complaints.answer')
  const reached = isReached(complaintReach(c, settings))

  return (
    <>
      <PageHeader
        breadcrumbs={[CRUMB, { label: c.number }]}
        title={`Complaint ${c.number}`}
        status={<ComplaintChip complaint={c} now={now} />}
        description={due ? `${due.text}.` : `Answered ${inSentence(formatStamp(c.answeredAt!, now))}.`}
        actions={
          <>
            {state === 'acknowledge' ? <ActionButton label="Acknowledge" pendingLabel="Acknowledging" action={acknowledgeComplaintAction} hidden={{ number: c.number }} /> : null}
            {state === 'answer' && mayAnswer ? <AnswerComplaint number={c.number} reached={reached} /> : null}
            {state === 'answered' ? null : (
              <ComplaintForm
                texts={reaches('sms')}
                complaint={{
                  number: c.number,
                  seen: complaintSeen(c),
                  name: c.name,
                  mobile: c.mobile ? formatMobile(c.mobile).replace(/^\+91 /, '') : '',
                  email: c.email ?? '',
                  order: c.orderNumber ?? '',
                  channel: c.channel,
                  received: istDateTimeValue(c.receivedAt),
                  words: c.words,
                }}
              />
            )}
          </>
        }
      />
      {reached || state === 'answered' ? null : (
        <Notice tone="info" className={styles.notice}>
          This complaint has no email address, so messages do not reach the customer. Please give them the reference number{answerDue(c, now) ? ' and the date of the answer' : ''} by phone, and send the answer in writing. You can also add an email address in Edit details.
        </Notice>
      )}
      <div className={styles.grid}>
        <div>
          <AdminSection title="Complaint" description={`Received ${inSentence(formatStamp(c.receivedAt, now))}. Recorded by ${c.recordedBy}.`}>
            <p className={styles.words}>
              <Typeset text={c.words} />
            </p>
          </AdminSection>
          <AdminSection title="Answer">
            {c.answer ? (
              <p className={styles.words}>
                <Typeset text={c.answer} />
              </p>
            ) : (
              <p className={styles.muted}>{mayAnswer ? (state === 'acknowledge' ? 'Not yet answered. Acknowledge the complaint first.' : 'Not yet answered.') : 'Not yet answered. Managers and owners send the answer.'}</p>
            )}
          </AdminSection>
          <MessagesSection messages={messages} role={staff.role} now={now} about="complaint" reference={c.number} email={c.email} mobile={offersWhatsapp(settings) ? c.mobile : null} />
        </div>
        <div>
          <AdminSection title="Details">
            <KeyValue
              layout="stacked"
              items={[
                { label: 'Customer', value: c.name },
                {
                  label: 'Mobile',
                  value: c.mobile ? (
                    <a href={`tel:${c.mobile}`} className="num">
                      {formatMobile(c.mobile)}
                    </a>
                  ) : null,
                },
                { label: 'Email', value: c.email ? <a href={`mailto:${c.email}`}>{c.email}</a> : null },
                {
                  label: 'Order',
                  value: c.orderNumber ? (
                    <Link href={`/admin/orders/${c.orderNumber}`} className="num">
                      {c.orderNumber}
                    </Link>
                  ) : null,
                },
                { label: 'How it was received', value: channelLabel(c.channel) },
                { label: 'Acknowledge by', value: <Stamp at={acknowledgeBy(c.receivedAt)} now={now} />, hint: c.acknowledgedAt ? `Acknowledged ${inSentence(formatStamp(c.acknowledgedAt, now))}` : undefined },
                { label: 'Answer by', value: <Stamp at={answerBy(c.receivedAt)} now={now} />, hint: c.answeredAt ? `Answered ${inSentence(formatStamp(c.answeredAt, now))}` : undefined },
              ]}
            />
          </AdminSection>
          <AdminSection title="Notes">
            <NoteForm number={c.number} action={addComplaintNoteAction} />
            <NoteList notes={c.notes} now={now} />
          </AdminSection>
          <AdminSection title="History">
            <Timeline now={now} entries={c.history.map((e) => ({ id: e.id, at: e.createdAt, title: e.label, by: e.staff.name }))} />
          </AdminSection>
        </div>
      </div>
    </>
  )
}
