import Link from 'next/link'
import { isTestMessages, isTestPayments } from '@/server/env'
import { Notice } from '@/ui/Notice'
import styles from './TestModeNotice.module.css'

/**
 * Says plainly, on the Overview, Orders and Policies, that payments go through the test gateway or
 * that messages are only kept in the office. Nothing once both have a provider.
 */
export function TestModeNotice({ spaced = false }: { /** Between a screen's heading and its content, rather than in a list of notices. */ spaced?: boolean }) {
  if (!isTestPayments && !isTestMessages) return null
  const notice = (
    <Notice tone="info" title={isTestPayments ? 'Payments are in test mode. No money is taken.' : 'Messages are not being sent.'}>
      {isTestMessages ? (
        <>
          Messages to customers are queued, not sent, until a provider is connected. <Link href="/admin/messages">View messages</Link>
        </>
      ) : null}
    </Notice>
  )
  return spaced ? <div className={styles.spaced}>{notice}</div> : notice
}
