import { subscribersCsv, subscribersFileName, SUBSCRIBER_STATES, type SubscriberState } from '@/lib/admin-newsletter'
import { dateParam, oneOf, param, type SearchParamsRecord } from '@/lib/admin-query'
import { exportSubscribers } from '@/server/admin/newsletter'
import { can } from '@/server/admin/permissions'
import { getStaff } from '@/server/admin/session'

/**
 * GET /admin/newsletter/export (?q, from, to, state as on the list): the subscribers shown, as a
 * CSV file to open in a spreadsheet or a mailing service. Owners and managers only
 * (newsletter.manage), checked here as for any office page; cells a spreadsheet would read as a
 * formula are kept as text. Never cached.
 */
export async function GET(request: Request): Promise<Response> {
  const staff = await getStaff()
  if (!staff || staff.mustChangePassword) return new Response('Please sign in to the office.', { status: 401, headers: { 'Cache-Control': 'no-store' } })
  if (!can(staff.role, 'newsletter.manage')) return new Response('Only managers and owners can download the newsletter list.', { status: 403, headers: { 'Cache-Control': 'no-store' } })
  const url = new URL(request.url)
  const params: SearchParamsRecord = Object.fromEntries(url.searchParams)
  const rows = await exportSubscribers({
    q: param(params, 'q'),
    from: dateParam(params, 'from'),
    to: dateParam(params, 'to'),
    state: oneOf(params, 'state', SUBSCRIBER_STATES) as SubscriberState | undefined,
  })
  return new Response(`﻿${subscribersCsv(rows)}`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${subscribersFileName()}"`,
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  })
}
