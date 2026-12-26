import type { SearchParamsRecord } from '@/lib/admin-query'
import { sheetAsRead } from '@/lib/admin-newsletter'
import { downloadName, RETURNS_SHEET } from '@/lib/office-downloads'
import { recordAction } from '@/server/admin/audit'
import { applied, staffDownload } from '@/server/admin/download'
import { exportReturns } from '@/server/admin/order-export'
import { returnFilterFrom } from '@/server/admin/returns'
import { db } from '@/server/db/client'

/**
 * GET /admin/returns/export: the returns the list's filters find, a row for each item, to open in a
 * spreadsheet. Managers and owners (orders.export); each download is in the audit log.
 */
export async function GET(request: Request): Promise<Response> {
  return staffDownload('orders.export', async (staff) => {
    const params: SearchParamsRecord = Object.fromEntries(new URL(request.url).searchParams)
    const filter = returnFilterFrom(params)
    const { count, entries } = await exportReturns(filter)
    await recordAction(db, staff, 'return.exported', 'return', 'list', { count, ...applied({ ...filter, sort: undefined }) })
    return { name: downloadName('returns'), csv: sheetAsRead(RETURNS_SHEET, entries) }
  })
}
