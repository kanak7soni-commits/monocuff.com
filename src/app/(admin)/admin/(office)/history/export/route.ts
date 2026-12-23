import { historyCsv, historyFileName } from '@/lib/admin-history'
import { recordAction } from '@/server/admin/audit'
import { exportHistory } from '@/server/admin/history'
import { can } from '@/server/admin/permissions'
import { getStaff } from '@/server/admin/session'
import { db } from '@/server/db/client'
import { historyFilter } from '../filter'

const noStore = { 'Cache-Control': 'no-store' }

/** GET /admin/history/export (the page's filters): the entries as a CSV file, for owners (history.view). Recorded in the history itself. */
export async function GET(request: Request): Promise<Response> {
  const staff = await getStaff()
  if (!staff || staff.mustChangePassword) return new Response('Please sign in to the office.', { status: 401, headers: noStore })
  if (!can(staff.role, 'history.view')) return new Response('Only owners can download the history.', { status: 403, headers: noStore })
  const rows = await exportHistory(historyFilter(Object.fromEntries(new URL(request.url).searchParams)))
  await recordAction(db, staff, 'history.exported', 'history', 'list', { count: rows.length })
  return new Response(`\uFEFF${historyCsv(rows)}`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${historyFileName()}"`,
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  })
}
