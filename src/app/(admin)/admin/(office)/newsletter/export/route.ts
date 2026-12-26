import { subscribersCsv, subscribersFileName, SUBSCRIBER_STATES, type SubscriberState } from '@/lib/admin-newsletter'
import { dateParam, oneOf, param, type SearchParamsRecord } from '@/lib/admin-query'
import { recordAction } from '@/server/admin/audit'
import { staffDownload } from '@/server/admin/download'
import { exportSubscribers } from '@/server/admin/newsletter'
import { db } from '@/server/db/client'
import { unsubscribeUrl } from '@/server/newsletter'

/**
 * GET /admin/newsletter/export (?q, from, to, state as on the list): the subscribers shown, as a
 * CSV file to open in a spreadsheet or a mailing service. Owners and managers only
 * (newsletter.manage); cells a spreadsheet would read as a formula are kept as text. Each download is
 * in the audit log (who took how many addresses, with which filters), as the list holds personal data.
 */
export async function GET(request: Request): Promise<Response> {
  const params: SearchParamsRecord = Object.fromEntries(new URL(request.url).searchParams)
  return staffDownload(
    'newsletter.manage',
    async (staff) => {
      const filter = {
        q: param(params, 'q'),
        from: dateParam(params, 'from'),
        to: dateParam(params, 'to'),
        state: oneOf(params, 'state', SUBSCRIBER_STATES) as SubscriberState | undefined,
      }
      const rows = await exportSubscribers(filter)
      await recordAction(db, staff, 'subscriber.exported', 'subscriber', 'list', { count: rows.length, ...Object.fromEntries(Object.entries(filter).filter(([, value]) => value)) })
      return { name: subscribersFileName(), csv: subscribersCsv(rows.map((row) => ({ ...row, unsubscribeUrl: unsubscribeUrl(row.email) }))) }
    },
    'Only managers and owners can download the newsletter list.',
  )
}
