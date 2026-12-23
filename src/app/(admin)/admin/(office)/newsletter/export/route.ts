import { subscribersCsv, subscribersFileName, SUBSCRIBER_STATES, type SubscriberState } from '@/lib/admin-newsletter'
import { dateParam, oneOf, param, type SearchParamsRecord } from '@/lib/admin-query'
import { recordAction } from '@/server/admin/audit'
import { exportSubscribers } from '@/server/admin/newsletter'
import { can } from '@/server/admin/permissions'
import { db } from '@/server/db/client'
import { unsubscribeUrl } from '@/server/newsletter'
import { getStaff } from '@/server/admin/session'

/**
 * GET /admin/newsletter/export (?q, from, to, state as on the list): the subscribers shown, as a
 * CSV file to open in a spreadsheet or a mailing service. Owners and managers only
 * (newsletter.manage), checked here as for any office page; cells a spreadsheet would read as a
 * formula are kept as text. Each download is in the audit log (who took how many addresses, with
 * which filters), as the list holds personal data. Never cached.
 */
export async function GET(request: Request): Promise<Response> {
  const staff = await getStaff()
  if (!staff || staff.mustChangePassword) return new Response('Please sign in to the office.', { status: 401, headers: { 'Cache-Control': 'no-store' } })
  if (!can(staff.role, 'newsletter.manage')) return new Response('Only managers and owners can download the newsletter list.', { status: 403, headers: { 'Cache-Control': 'no-store' } })
  const url = new URL(request.url)
  const params: SearchParamsRecord = Object.fromEntries(url.searchParams)
  const filter = {
    q: param(params, 'q'),
    from: dateParam(params, 'from'),
    to: dateParam(params, 'to'),
    state: oneOf(params, 'state', SUBSCRIBER_STATES) as SubscriberState | undefined,
  }
  const rows = await exportSubscribers(filter)
  await recordAction(db, staff, 'subscriber.exported', 'subscriber', 'list', { count: rows.length, ...Object.fromEntries(Object.entries(filter).filter(([, value]) => value)) })
  return new Response(`﻿${subscribersCsv(rows.map((row) => ({ ...row, unsubscribeUrl: unsubscribeUrl(row.email) })))}`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${subscribersFileName()}"`,
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  })
}
