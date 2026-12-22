import { formatStamp } from '@/lib/admin-format'
import { recipientLabel, sendLabel, templateLabel } from '@/lib/admin-messages'
import type { MessageRow } from '@/server/admin/messages'
import type { ConfirmAction } from '@/ui/admin/ConfirmDialog'
import { StatusChip } from '@/ui/admin/StatusChip'
import styles from './MessageStatus.module.css'
import { SendMessage } from './SendMessage'

/**
 * Where one message stands: sent and when, waiting, failed and why, or not sent; and, for staff who may
 * send it, a button that sends it now or again (it asks first: a customer receives it).
 */
export function MessageStatus({ message, now, send }: { message: MessageRow; now: Date; /** The action that sends it; left out for a role that may not. */ send?: ConfirmAction }) {
  const { state, problem, problemDetail } = message
  const to = recipientLabel(message.recipient)
  const again = message.sentAt ? `This message was sent to ${to} ${sentOn(message.sentAt, now)}. A second copy will be sent.` : `This message will be sent to ${to} now.`
  return (
    <div className={styles.status}>
      <span className={styles.line}>
        <StatusChip kind="message" status={state} />
        {message.sentAt ? <span className={styles.muted}>{formatStamp(message.sentAt, now)}</span> : null}
      </span>
      {problem ? (
        <span className={styles.muted}>
          {problem}
          {state === 'waiting' ? ' The next attempt is automatic.' : null}
        </span>
      ) : null}
      {problem && problemDetail ? <span className={styles.muted}>The provider replied: “{problemDetail}”</span> : null}
      {send && message.canSend ? (
        <SendMessage id={message.id} label={sendLabel(state)} what={`${templateLabel(message.template)} to ${to}`} title={`${sendLabel(state)} to ${to}?`} action={send}>
          <p>{again}</p>
        </SendMessage>
      ) : null}
    </div>
  )
}

/** "today at 10:12 am", "on 21 October, 6 pm" in the middle of a sentence. */
function sentOn(date: Date, now: Date): string {
  const stamp = formatStamp(date, now)
  return /^(Today|Yesterday)/.test(stamp) ? stamp.charAt(0).toLowerCase() + stamp.slice(1) : `on ${stamp}`
}
