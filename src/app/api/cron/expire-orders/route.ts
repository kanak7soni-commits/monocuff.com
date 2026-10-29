import { pruneStaffSessions } from '@/server/admin/session'
import { env } from '@/server/env'
import { expireStaleOrders } from '@/server/orders'
import { pruneRateLimits } from '@/server/rate-limit'
import { authoriseCron, cronResponse } from '../authorise'

/**
 * POST (or GET) /api/cron/expire-orders
 *
 * Cancels orders whose payment window has closed and puts their stock back, forgets
 * rate-limit counts older than a day (src/server/rate-limit.ts), and deletes ended staff
 * sessions (src/server/admin/session.ts). Run it every few minutes from a
 * scheduler:
 *
 *   curl -X POST -H "Authorization: Bearer $CRON_SECRET" "$SITE_URL/api/cron/expire-orders"
 *
 * GET is accepted too because some schedulers (Vercel Cron among them) can only send GET with
 * the bearer token. The job is idempotent, so a repeated call does no harm.
 *
 * Responds { ok: true, expired: <number of orders cancelled>, pruned: <rate-limit counts deleted>,
 * staffSessionsEnded: <staff sessions deleted> }. Refuses every request when
 * CRON_SECRET is not set (503) and any request without the matching bearer token (401).
 */
export async function POST(request: Request) {
  const verdict = authoriseCron(request.headers.get('authorization'), env.CRON_SECRET)
  if (verdict === 'not-configured') {
    return cronResponse({ ok: false, message: 'Scheduled jobs are switched off: CRON_SECRET is not set.' }, 503)
  }
  if (verdict === 'denied') {
    return cronResponse({ ok: false, message: 'Unauthorised.' }, 401, { 'WWW-Authenticate': 'Bearer' })
  }
  try {
    const expired = await expireStaleOrders()
    const pruned = await pruneRateLimits()
    const staffSessionsEnded = await pruneStaffSessions()
    return cronResponse({ ok: true, expired, pruned, staffSessionsEnded })
  } catch (error) {
    console.error('[cron] expire-orders failed', error)
    return cronResponse({ ok: false, message: 'Expiring orders failed. See the server log.' }, 500)
  }
}

export const GET = POST
