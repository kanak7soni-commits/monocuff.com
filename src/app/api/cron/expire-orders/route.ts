import { pruneStaffSessions } from '@/server/admin/session'
import { answerWaitingRequests } from '@/server/back-in-stock'
import { env } from '@/server/env'
import { clearOldReturns, deleteAnsweredRequests, deleteEndedSessions, deleteOldAccessEntries, deleteOldComplaints, deleteOldMessages, deleteOldSentForms, deleteOldSignInCodes } from '@/server/old-data'
import { expireStaleOrders } from '@/server/orders'
import { pruneRateLimits } from '@/server/rate-limit'
import { sendDueMessages } from '@/server/send-messages'
import { closeUnusedAccounts } from '@/server/unused-accounts'
import { authoriseCron, cronResponse } from '../authorise'

/**
 * POST (or GET) /api/cron/expire-orders
 *
 * Cancels orders whose payment window has closed and puts their stock back, answers the Notify me
 * requests still waiting for a size in stock (src/server/back-in-stock.ts), tells the customers of
 * accounts not used for years and then closes them (src/server/unused-accounts.ts), forgets rate-limit
 * counts older than a day (src/server/rate-limit.ts), deletes ended staff sessions
 * (src/server/admin/session.ts) and the personal data that is no longer needed, when the privacy policy
 * says (src/server/old-data.ts), and last, as it can take longest, tries the messages that are waiting
 * to be sent (src/server/send-messages.ts). Each is done whatever happens to the others. Run it every
 * few minutes from a scheduler:
 *
 *   curl -X POST -H "Authorization: Bearer $CRON_SECRET" "$SITE_URL/api/cron/expire-orders"
 *
 * GET is accepted too because some schedulers (Vercel Cron among them) can only send GET with
 * the bearer token. The job is idempotent, so a repeated call does no harm.
 *
 * Responds { ok: true, expired: <number of orders cancelled>, notified: <back-in-stock messages
 * written>, unusedAccounts: { noticed, closed }, pruned: <rate-limit counts deleted>, staffSessionsEnded:
 * <staff sessions deleted>, oldData: <how many of each were deleted: { signInCodes, sessions, messages,
 * complaints, returns (cleared of what identifies the customer), accessEntries (staff sign-ins and
 * downloads in History), notifyRequests, sentForms (the office's forms, kept in case one is sent
 * again) }>, messagesSent: <messages sent>, messagesWaiting: <messages still waiting> }, or 500 when one of them failed. Refuses every request when CRON_SECRET is not set
 * (503) and any request without the matching bearer token (401).
 */
export async function POST(request: Request) {
  const verdict = authoriseCron(request.headers.get('authorization'), env.CRON_SECRET)
  if (verdict === 'not-configured') {
    return cronResponse({ ok: false, message: 'Scheduled jobs are switched off: CRON_SECRET is not set.' }, 503)
  }
  if (verdict === 'denied') {
    return cronResponse({ ok: false, message: 'Unauthorised.' }, 401, { 'WWW-Authenticate': 'Bearer' })
  }
  const failed: string[] = []
  const done = async <T,>(what: string, work: () => Promise<T>): Promise<T | null> => {
    try {
      return await work()
    } catch (error) {
      console.error(`[cron] ${what} failed`, error)
      failed.push(what)
      return null
    }
  }
  const expired = await done('expiring orders', () => expireStaleOrders())
  const notified = await done('answering Notify me requests', () => answerWaitingRequests())
  const unusedAccounts = await done('closing unused accounts', () => closeUnusedAccounts())
  const pruned = await done('pruning rate limits', () => pruneRateLimits())
  const staffSessionsEnded = await done('ending staff sessions', () => pruneStaffSessions())
  const oldData = {
    signInCodes: await done('deleting old sign-in codes', deleteOldSignInCodes),
    sessions: await done('deleting ended sessions', deleteEndedSessions),
    messages: await done('deleting old messages', deleteOldMessages),
    complaints: await done('deleting old complaints', deleteOldComplaints),
    returns: await done('clearing old returns', clearOldReturns),
    accessEntries: await done('deleting old sign-ins and downloads from History', deleteOldAccessEntries),
    notifyRequests: await done('deleting answered Notify me requests', deleteAnsweredRequests),
    sentForms: await done('deleting the answers kept for forms', deleteOldSentForms),
  }
  // What waits for a later try is tried now: on a plan with one run a day, this may be its only one.
  const messages = await done('sending messages', () => sendDueMessages({ now: true, budgetMs: 200_000 }))
  const results = { expired, notified, unusedAccounts, pruned, staffSessionsEnded, oldData, messagesSent: messages?.sent ?? null, messagesWaiting: messages?.waiting ?? null }
  if (failed.length) return cronResponse({ ok: false, message: `The scheduled job did not finish: ${failed.join(', ')}. See the server log.`, ...results }, 500)
  return cronResponse({ ok: true, ...results })
}

export const GET = POST
